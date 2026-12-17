"""Build the lightened part: exact prisms cut from the original plate, or a box tube made from scratch.

Runs only inside the build child (it imports the CAD kernel). OCC works in mm; the request is in inches. Only OCP is
used (the production image has no CadQuery).

Plate cuts are cut from the ORIGINAL solid in the STEP's own coordinates: the plate frame is re-derived with the
analyzer's own code (analyze_plate), the cutters are made in that frame and mapped back with the inverse of the
analyzer's frame transform. So the output sits exactly on top of the original in Onshape.

Tube faces use exactly the frames tube.py reports (x along the tube from the start end at X = 0, y across the face from
its front edge, seen from outside); see FACE_FRAMES.
"""
from __future__ import annotations

import math
import re
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from OCP.BRepAlgoAPI import BRepAlgoAPI_Cut
from OCP.BRepBuilderAPI import BRepBuilderAPI_MakeEdge, BRepBuilderAPI_MakeFace, BRepBuilderAPI_MakeWire, BRepBuilderAPI_Transform
from OCP.BRepCheck import BRepCheck_Analyzer
from OCP.BRepPrimAPI import BRepPrimAPI_MakeCylinder, BRepPrimAPI_MakePrism
from OCP.GC import GC_MakeArcOfCircle
from OCP.Interface import Interface_Static
from OCP.STEPControl import STEPControl_AsIs, STEPControl_Writer
from OCP.TopTools import TopTools_ListOfShape
from OCP.TopoDS import TopoDS_Shape
from OCP.gp import gp_Ax2, gp_Dir, gp_Pnt, gp_Trsf, gp_Vec

from .build_request import BLoop, PlateCutRequest, TubeFaceCuts, TubeRequest
from .errors import AnalysisError
from .occ import MM, bbox_mm, frame_trsf, solids_of, transform, volume_in3

OVERSHOOT_IN = 0.05  # cutters start this far above the top face and end this far below the bottom (through)


class BuildError(Exception):
    """A problem we can explain to a student in plain words (the message is shown as is)."""


# ---------------------------------------------------------------------------------------------------- 2D -> solids
def _signed_area(loop: BLoop) -> float:
    """Shoelace over the segment ends plus the arc bulges (enough to know the direction of travel)."""
    area = 0.0
    for s in loop.segments:
        (ax, ay), (bx, by) = s.a, s.b
        area += ax * by - bx * ay
        if s.kind == "arc":
            cx, cy = s.center
            a0 = math.atan2(ay - cy, ax - cx)
            a1 = math.atan2(by - cy, bx - cx)
            sweep = (a1 - a0) % (2 * math.pi) if s.ccw else -((a0 - a1) % (2 * math.pi))
            r = (math.dist(s.center, s.a) + math.dist(s.center, s.b)) / 2
            # signed area between chord and arc (circular segment), x2 for the shoelace convention
            area += r * r * (sweep - math.sin(sweep))
    return area / 2


def _edges(loop: BLoop, z: float) -> list:
    """Exact edges in the plane z (mm). Lines are lines; an arc is a circular arc through its two ends and the point
    half way round the circle around its center (so the ends stay exactly where the neighbours expect them)."""
    segs = list(loop.segments)
    if _signed_area(loop) < 0:  # make it counter-clockwise: the prism then has a +z face and positive volume
        segs = [
            type(s)(**{**s.model_dump(), "a": s.b, "b": s.a, **({"ccw": not s.ccw} if s.kind == "arc" else {})}) for s in reversed(segs)
        ]
    out = []
    for s in segs:
        a = gp_Pnt(s.a[0] * MM, s.a[1] * MM, z)
        b = gp_Pnt(s.b[0] * MM, s.b[1] * MM, z)
        if s.kind == "line":
            mk = BRepBuilderAPI_MakeEdge(a, b)
        else:
            cx, cy = s.center
            r = (math.dist(s.center, s.a) + math.dist(s.center, s.b)) / 2
            a0 = math.atan2(s.a[1] - cy, s.a[0] - cx)
            a1 = math.atan2(s.b[1] - cy, s.b[0] - cx)
            sweep = (a1 - a0) % (2 * math.pi) if s.ccw else -((a0 - a1) % (2 * math.pi))
            mid = a0 + sweep / 2
            m = gp_Pnt((cx + r * math.cos(mid)) * MM, (cy + r * math.sin(mid)) * MM, z)
            arc = GC_MakeArcOfCircle(a, m, b)
            if not arc.IsDone():
                raise BuildError("One of the cut shapes has an arc that could not be built.")
            mk = BRepBuilderAPI_MakeEdge(arc.Value())
        if not mk.IsDone():
            raise BuildError("One of the cut shapes has an edge that could not be built.")
        out.append(mk.Edge())
    return out


def loop_face(loop: BLoop, z_mm: float):
    mw = BRepBuilderAPI_MakeWire()
    for e in _edges(loop, z_mm):
        mw.Add(e)
    if not mw.IsDone():
        raise BuildError("One of the cut shapes does not close up.")
    mf = BRepBuilderAPI_MakeFace(mw.Wire(), True)
    if not mf.IsDone():
        raise BuildError("One of the cut shapes could not be turned into a flat face.")
    return mf.Face()


def prism(loop: BLoop, z_top_mm: float, z_bottom_mm: float) -> TopoDS_Shape:
    """The loop pushed from z_top down to z_bottom (mm, plate frame)."""
    face = loop_face(loop, z_top_mm)
    mk = BRepPrimAPI_MakePrism(face, gp_Vec(0, 0, z_bottom_mm - z_top_mm))
    mk.Build()
    if not mk.IsDone():
        raise BuildError("One of the cut shapes could not be extruded.")
    return mk.Shape()


def is_valid(shape: TopoDS_Shape) -> bool:
    return BRepCheck_Analyzer(shape).IsValid()


def cut_all(base: TopoDS_Shape, tools: list[TopoDS_Shape]) -> TopoDS_Shape:
    args = TopTools_ListOfShape()
    args.Append(base)
    tl = TopTools_ListOfShape()
    for t in tools:
        tl.Append(t)
    op = BRepAlgoAPI_Cut()
    op.SetArguments(args)
    op.SetTools(tl)
    op.SetRunParallel(False)
    op.SetNonDestructive(True)
    op.Build()
    if not op.IsDone():
        raise BuildError("The cuts could not be made in this part (the geometry operation failed).")
    return op.Shape()


def one_valid_solid(shape: TopoDS_Shape, what: str) -> TopoDS_Shape:
    sols = solids_of(shape)
    if len(sols) == 0:
        raise BuildError(f"{what} left no solid material.")
    if len(sols) > 1:
        raise BuildError(f"{what} would split the part into {len(sols)} separate pieces. Keep a solid web connecting everything.")
    if not is_valid(sols[0]):
        raise BuildError(f"{what} produced an invalid solid (the CAD kernel's own check failed).")
    return sols[0]


# ---------------------------------------------------------------------------------------------------- STEP in / out
_UNIT_INCH = re.compile(rb"CONVERSION_BASED_UNIT\s*\(\s*'(?:INCH|inch)'", re.I)


def detect_step_unit(path: Path) -> str:
    """'INCH' when the file declares inches as its length unit, else 'MM' (anything else is written in mm)."""
    with open(path, "rb") as f:
        data = f.read()
    return "INCH" if _UNIT_INCH.search(data) else "MM"


def write_step(shape: TopoDS_Shape, path: Path, unit: str = "MM") -> None:
    w = STEPControl_Writer()
    Interface_Static.SetCVal_s("write.step.unit", unit)
    try:
        w.Transfer(shape, STEPControl_AsIs)
        status = w.Write(str(path))
    finally:
        Interface_Static.SetCVal_s("write.step.unit", "MM")
    if int(status) != 1:  # IFSelect_RetDone
        raise BuildError("The STEP file could not be written.")


# ---------------------------------------------------------------------------------------------------- plate_cut
@dataclass
class PlateBuild:
    shape: TopoDS_Shape  # mm, the STEP's own coordinates
    unit: str  # unit written to output.step
    thickness: float  # inches
    cut_volume: float  # cubic inches removed


def _frame_to_world(frame) -> gp_Trsf:
    """Plate frame (mm, top face z = 0) -> the STEP's own coordinates. frame = (x, y, z, origin) as in PlateResult."""
    x, y, z, o = frame
    return frame_trsf(np.asarray(x), np.asarray(y), np.asarray(z), np.asarray(o)).Inverted()


def _with_islands(tool: TopoDS_Shape, islands: list[BLoop], top: float, bottom: float) -> TopoDS_Shape:
    """The cut tool minus the uncut islands inside it (the islands reach a little past the tool at both ends)."""
    if not islands:
        return tool
    margin = 0.05 * MM
    cutters = [prism(il, top + margin, bottom - margin) for il in islands]
    for c in cutters:
        if not is_valid(c):
            raise BuildError("One of the island shapes is not a valid solid (it may cross itself).")
    return cut_all(tool, cutters)


def build_plate_cut(req: PlateCutRequest, input_step: Path) -> PlateBuild:
    from .analyze import analyze_file

    out = analyze_file(input_step, "input.step", render=False)
    rep = out.response.report
    if rep.status != "ok" or out.plate is None or out.shape is None or rep.kind != "plate":
        raise BuildError("The original part could not be read again as a flat plate, so it can't be lightened.")
    plate = out.plate
    outline = plate.plate.outline
    ox0, oy0, ox1, oy1 = outline.bbox
    tol = 0.002
    for i, c in enumerate(req.cuts):
        cx0 = min(min(s.a[0], s.b[0]) for s in c.loop.segments)
        cy0 = min(min(s.a[1], s.b[1]) for s in c.loop.segments)
        cx1 = max(max(s.a[0], s.b[0]) for s in c.loop.segments)
        cy1 = max(max(s.a[1], s.b[1]) for s in c.loop.segments)
        if cx0 < ox0 - tol or cy0 < oy0 - tol or cx1 > ox1 + tol or cy1 > oy1 + tol:
            raise BuildError(
                "The cuts do not fit the plate as the analyzer sees it now (cut "
                f"{i + 1} sticks out of its outline box). The plate may have been read in a different position."
            )
    solids = solids_of(out.shape)
    if len(solids) != 1:
        raise BuildError("The original part is not a single solid body.")
    thickness_mm = plate.plate.thickness * MM
    over = OVERSHOOT_IN * MM
    to_world = _frame_to_world(plate.frame)
    tools: list[TopoDS_Shape] = []
    for c in req.cuts:
        if c.depth is None:
            bottom = -thickness_mm - over
        else:
            if c.depth >= plate.plate.thickness - 1e-6:
                raise BuildError(f"A pocket {c.depth:.3f} in deep would cut all the way through a {plate.plate.thickness:.3f} in plate.")
            bottom = -c.depth * MM
        top = over
        tools.append(transform(_with_islands(prism(c.loop, top, bottom), c.islands, top, bottom), to_world))
    for t in tools:
        if not is_valid(t):
            raise BuildError("One of the cut shapes is not a valid solid (it may cross itself).")
    before = volume_in3(solids[0])
    result = cut_all(solids[0], tools)
    final = one_valid_solid(result, "These cuts")
    after = volume_in3(final)
    if not after < before - 1e-9:
        raise BuildError("The cuts did not remove any material from the plate.")
    return PlateBuild(final, detect_step_unit(input_step), plate.plate.thickness, before - after)


# ---------------------------------------------------------------------------------------------------- tube
# Face frames, exactly as tube.py reads them (tube frame: X along the tube from 0, Y across the width, Z across the
# height, min corner at 0; each face's own frame is reframe(tube, X, n x X, n): x = X, y = (n x X) - its minimum,
# z = n, seen from outside). Rows: the world axis each face-frame axis (x, y, z=outward) maps to, as
# (sign, world axis index) and the world offset of the face-frame origin as a function of (W, H).
#   top    n=+Z  y = Y          origin (0, 0, H)
#   bottom n=-Z  y = W - Y      origin (0, W, 0)
#   front  n=-Y  y = Z          origin (0, 0, 0)
#   back   n=+Y  y = H - Z      origin (0, W, H)
FACE_FRAMES: dict[str, tuple[tuple[float, ...], tuple[float, ...], tuple[float, ...]]] = {
    # face-frame x, y, z(outward) as world unit vectors
    "top": ((1, 0, 0), (0, 1, 0), (0, 0, 1)),
    "bottom": ((1, 0, 0), (0, -1, 0), (0, 0, -1)),
    "front": ((1, 0, 0), (0, 0, 1), (0, -1, 0)),
    "back": ((1, 0, 0), (0, 0, -1), (0, 1, 0)),
}


def face_origin(face: str, W: float, H: float) -> tuple[float, float, float]:
    return {"top": (0.0, 0.0, H), "bottom": (0.0, W, 0.0), "front": (0.0, 0.0, 0.0), "back": (0.0, W, H)}[face]


def face_to_world(face: str, W: float, H: float) -> gp_Trsf:
    fx, fy, fz = (np.array(v, dtype=float) for v in FACE_FRAMES[face])
    o = np.array(face_origin(face, W, H))
    t = gp_Trsf()
    # world = o + fx * x + fy * y + fz * z : the columns of the matrix are the face axes
    t.SetValues(
        fx[0], fy[0], fz[0], o[0],
        fx[1], fy[1], fz[1], o[1],
        fx[2], fy[2], fz[2], o[2],
    )
    return t


def rounded_box_section(w: float, h: float, r: float, y0: float, z0: float) -> BLoop:
    """A rounded rectangle (w x h, corner radius r, min corner y0, z0) in the (u, v) plane, counter-clockwise."""
    from .build_request import ArcSeg, LineSeg

    x0, x1, yy0, yy1 = y0, y0 + w, z0, z0 + h
    if r <= 1e-9:
        pts = [(x0, yy0), (x1, yy0), (x1, yy1), (x0, yy1)]
        segs = [LineSeg(kind="line", a=pts[i], b=pts[(i + 1) % 4]) for i in range(4)]
    else:
        segs = [
            LineSeg(kind="line", a=(x0 + r, yy0), b=(x1 - r, yy0)),
            ArcSeg(kind="arc", a=(x1 - r, yy0), b=(x1, yy0 + r), center=(x1 - r, yy0 + r), ccw=True),
            LineSeg(kind="line", a=(x1, yy0 + r), b=(x1, yy1 - r)),
            ArcSeg(kind="arc", a=(x1, yy1 - r), b=(x1 - r, yy1), center=(x1 - r, yy1 - r), ccw=True),
            LineSeg(kind="line", a=(x1 - r, yy1), b=(x0 + r, yy1)),
            ArcSeg(kind="arc", a=(x0 + r, yy1), b=(x0, yy1 - r), center=(x0 + r, yy1 - r), ccw=True),
            LineSeg(kind="line", a=(x0, yy1 - r), b=(x0, yy0 + r)),
            ArcSeg(kind="arc", a=(x0, yy0 + r), b=(x0 + r, yy0), center=(x0 + r, yy0 + r), ccw=True),
        ]
    return BLoop(segments=segs, area=w * h, bbox=(x0, yy0, x1, yy1))


def _shift_z(dz: float) -> gp_Trsf:
    t = gp_Trsf()
    t.SetTranslation(gp_Vec(0, 0, dz))
    return t


def build_tube_body(req: TubeRequest) -> TopoDS_Shape:
    """The empty box tube in the tube frame: X from 0 to length, Y 0..width, Z 0..height (mm)."""
    outer = loop_face(rounded_box_section(req.width, req.height, req.outerRadius, 0.0, 0.0), 0.0)
    ri = max(req.outerRadius - req.wall, 0.0)
    inner = loop_face(rounded_box_section(req.width - 2 * req.wall, req.height - 2 * req.wall, ri, req.wall, req.wall), 0.0)
    # profile coordinates are (Y, Z) in the xy plane, extruded along +z; then (u, v, w) -> (Y, Z, X)
    length = req.length * MM
    solid_out = BRepPrimAPI_MakePrism(outer, gp_Vec(0, 0, length)).Shape()
    solid_in = transform(BRepPrimAPI_MakePrism(inner, gp_Vec(0, 0, length + 2 * MM)).Shape(), _shift_z(-MM))  # sticks out of both ends
    body = cut_all(solid_out, [solid_in])
    t = gp_Trsf()
    t.SetValues(0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 0)  # X = w, Y = u, Z = v
    return transform(body, t)


def _face_cutters(req: TubeRequest, fc: TubeFaceCuts) -> list[TopoDS_Shape]:
    W, H = req.width * MM, req.height * MM
    wall = req.wall * MM
    cavity = min(req.width, req.height) * MM - 2 * wall
    over_out = OVERSHOOT_IN * MM
    over_in = min(OVERSHOOT_IN * MM, cavity / 2)  # never reach the opposite wall
    top, bottom = over_out, -(wall + over_in)  # in the face frame, z = outward distance from the outer surface
    to_world = face_to_world(fc.face, W, H)
    out: list[TopoDS_Shape] = []
    for h in fc.holes:
        ax = gp_Ax2(gp_Pnt(h.center[0] * MM, h.center[1] * MM, bottom), gp_Dir(0, 0, 1))
        cyl = BRepPrimAPI_MakeCylinder(ax, h.diameter * MM / 2, top - bottom).Shape()
        out.append(transform(cyl, to_world))
    for lp in fc.loops:
        out.append(transform(prism(lp, top, bottom), to_world))
    for tx in fc.texts:
        if tx.depth is None:
            lo = bottom
        else:
            if tx.depth >= req.wall - 0.01:
                raise BuildError(f"Text engraved {tx.depth:.3f} in deep would go through a {req.wall:.3f} in wall.")
            lo = -tx.depth * MM
        out.append(transform(_with_islands(prism(tx.loop, top, lo), tx.islands, top, lo), to_world))
    return out


def build_tube(req: TubeRequest) -> PlateBuild:
    body = build_tube_body(req)
    tools: list[TopoDS_Shape] = []
    for fc in req.faces:
        tools.extend(_face_cutters(req, fc))
    for t in tools:
        if not is_valid(t):
            raise BuildError("One of the cut shapes is not a valid solid (it may cross itself).")
    shape = cut_all(body, tools) if tools else body
    final = one_valid_solid(shape, "These features")
    x0, y0, z0, x1, y1, z1 = bbox_mm(final)
    if abs((x1 - x0) / MM - req.length) > 1e-4:
        raise BuildError("The tube came out the wrong length.")
    return PlateBuild(final, "INCH", req.wall, volume_in3(body) - volume_in3(final))
