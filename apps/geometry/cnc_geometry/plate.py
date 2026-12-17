"""Classify a single solid as a plate (or list why not) and extract its features."""
from __future__ import annotations

import math
from dataclasses import dataclass, field

import numpy as np
import shapely
from OCP.BRepGProp import BRepGProp_Face
from OCP.TopoDS import TopoDS_Shape
from OCP.gp import gp_Pnt, gp_Vec

from .errors import AnalysisError
from .features import Built, build_features
from .loops import Geo, Pt, loop_model, ring_to_segments
from .measure import inside_corners
from .occ import MM, FaceInfo, bbox_mm, count_hits, face_info, faces_of, frame_trsf, interior_point, transform
from .report import Blocker, Features, Plate
from .shapes import Sliced, horizontal_levels, reframe, slice_shape, webs_for

HORIZ = 0.99999  # |n.z| above this = horizontal face
VERT = 0.0017  # |n.z| below this = vertical wall (0.1 degrees)


def world_basis(n: np.ndarray, n2: np.ndarray | None) -> tuple[np.ndarray, np.ndarray]:
    """x, y so that x cross y = n. Axis-aligned n uses world axes (identity for +Z)."""
    aligned = np.abs(n).max() > 1 - 1e-6
    if aligned or n2 is None:
        axes = np.eye(3)
        k = int(np.argmin(np.abs(n)))  # world axis least aligned with n (first on ties)
        # ties: prefer X, then Y
        cands = [i for i in range(3) if abs(abs(n[i]) - abs(n[k])) < 1e-9]
        k = cands[0] if cands else k
        x = axes[k] - n * float(np.dot(axes[k], n))
    else:
        x = n2 - n * float(np.dot(n2, n))
    x = x / np.linalg.norm(x)
    y = np.cross(n, x)
    return x, y


def _at_step(basis: tuple[np.ndarray, np.ndarray, np.ndarray], p: np.ndarray) -> tuple[float, float, float]:
    x, y, z = basis
    w = (x * p[0] + y * p[1] + z * p[2]) / MM
    return (round(float(w[0]), 4), round(float(w[1]), 4), round(float(w[2]), 4))


def classify_faces(infos: list[FaceInfo], basis) -> list[Blocker]:
    """Face-by-face check against 'every face is horizontal or a vertical wall' (frame: +Z = plate normal)."""
    found: dict[str, list[tuple[str, tuple[float, float, float]]]] = {}

    def add(code: str, detail: str, fi: FaceInfo) -> None:
        found.setdefault(code, []).append((detail, _at_step(basis, fi.com)))

    for fi in infos:
        if fi.kind == "plane" and fi.normal is not None:
            d = abs(fi.normal[2])
            if d > HORIZ or d < VERT:
                continue
            ang = math.degrees(math.acos(min(1.0, d)))
            add("angled_face", f"a flat face tilted {90 - ang if ang > 45 else ang:.0f} degrees from square (chamfer or draft)", fi)
        elif fi.kind == "cylinder" and fi.axis is not None:
            a = abs(fi.axis[2])
            if a > HORIZ:
                continue
            if a < VERT:
                if fi.concave:
                    add("side_feature", f"hole {2 * fi.radius / MM:.3f} in diameter going in from the side", fi)
                else:
                    add("non_planar_face", f"a rounded edge (radius {fi.radius / MM:.3f} in) instead of a flat or vertical face", fi)
            else:
                add("angled_face", "a hole or round at an angle", fi)
        elif fi.kind == "cone":
            add("non_planar_face", "a conical surface (countersink or chamfer on a hole)", fi)
        else:
            if not _all_normals_vertical(fi):
                add("non_planar_face", "a curved 3D surface (fillet, dome or similar)", fi)
    out: list[Blocker] = []
    for code, items in found.items():
        detail, at = items[0]
        extra = f" (and {len(items) - 1} more like it)" if len(items) > 1 else ""
        out.append(Blocker(code=code, detail=detail + extra, at=at))  # type: ignore[arg-type]
    return out


def _all_normals_vertical(fi: FaceInfo) -> bool:
    from OCP.BRepAdaptor import BRepAdaptor_Surface

    ad = BRepAdaptor_Surface(fi.face, True)
    g = BRepGProp_Face(fi.face)
    u0, u1, v0, v1 = ad.FirstUParameter(), ad.LastUParameter(), ad.FirstVParameter(), ad.LastVParameter()
    if not all(math.isfinite(t) and abs(t) < 1e7 for t in (u0, u1, v0, v1)):
        return False
    p = gp_Pnt()
    v = gp_Vec()
    for i in range(1, 6):
        for j in range(1, 6):
            g.Normal(u0 + (u1 - u0) * i / 6, v0 + (v1 - v0) * j / 6, p, v)
            if v.Magnitude() < 1e-12 or abs(v.Z() / v.Magnitude()) > VERT:
                return False
    return True


def decide_top(shape: TopoDS_Shape, infos: list[FaceInfo], basis) -> tuple[int, list[Blocker]]:
    """Which side the bit comes from (+1 = +Z of the frame, -1 = flip) and any undercut / two-sided blockers.
    An intermediate horizontal face is a floor open to the side its normal points to, if the ray from it
    along that normal leaves the part without hitting anything."""
    x0, y0, z0, x1, y1, z1 = bbox_mm(shape)
    tol = 0.0127  # mm
    up = down = 0
    blockers: list[Blocker] = []
    first_undercut: tuple[str, tuple[float, float, float]] | None = None
    n_under = 0
    for fi in infos:
        if fi.kind != "plane" or fi.normal is None or abs(abs(fi.normal[2]) - 1) > 1e-4:
            continue
        z = float(fi.center[2])
        if z > z1 - tol or z < z0 + tol:
            continue  # the top and bottom faces
        p = interior_point(fi.face)
        if p is None:
            continue
        s = 1.0 if fi.normal[2] > 0 else -1.0
        start = p + np.array([0, 0, s * 1e-3])
        dist = (z1 - start[2]) if s > 0 else (start[2] - z0)
        hits = count_hits(shape, start, np.array([0.0, 0.0, s]), dist + 1.0)
        if hits > 0:
            n_under += 1
            if first_undercut is None:
                first_undercut = ("a floor or ceiling that has material over it (undercut)", _at_step(basis, fi.com))
        elif s > 0:
            up += 1
        else:
            down += 1
    if first_undercut is not None:
        extra = f" (and {n_under - 1} more)" if n_under > 1 else ""
        blockers.append(Blocker(code="undercut", detail=first_undercut[0] + extra, at=first_undercut[1]))  # type: ignore[arg-type]
    if up and down:
        blockers.append(Blocker(code="two_sided", detail=f"{up} feature floor(s) open to one face and {down} to the other: the part would need flipping", at=None))  # type: ignore[arg-type]
    return (-1 if down and not up else 1), blockers


@dataclass
class PlateResult:
    plate: Plate
    final_shape: TopoDS_Shape  # mm, plate frame
    sliced: Sliced
    built: Built
    size: tuple[float, float, float]
    geo: Geo
    frame: tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]  # x, y, z axes and origin (STEP mm): P = o + x*px + y*py + z*pz


@dataclass
class _Candidate:
    n: np.ndarray
    x0: np.ndarray
    y0: np.ndarray
    flip: int
    thickness: float  # mm along n
    blockers: list[Blocker]


def _candidate_normals(planar: list[FaceInfo], limit: int = 3) -> list[tuple[np.ndarray, np.ndarray | None]]:
    """Distinct flat-face directions (up to sign), largest total area first, with a perpendicular normal."""
    groups: list[tuple[np.ndarray, float]] = []
    for f in planar:
        assert f.normal is not None
        for i, (g, area) in enumerate(groups):
            if abs(abs(float(np.dot(g, f.normal))) - 1) < 1e-5:
                groups[i] = (g, area + f.area)
                break
        else:
            groups.append((f.normal, f.area))
    groups.sort(key=lambda t: -t[1])
    out = []
    for n, _ in groups[:limit]:
        n2 = next((f.normal for f in planar if f.normal is not None and abs(float(np.dot(f.normal, n))) < 1e-4), None)
        out.append((n, n2))
    return out


def _examine(shape: TopoDS_Shape, n: np.ndarray, n2: np.ndarray | None) -> _Candidate:
    x0, y0 = world_basis(n, n2)
    basis = (x0, y0, n)
    shape0 = transform(shape, frame_trsf(x0, y0, n, np.zeros(3)))
    infos0 = [face_info(f) for f in faces_of(shape0)]
    blockers = classify_faces(infos0, basis)
    flip = 1
    if not blockers:
        flip, blockers = decide_top(shape0, infos0, basis)
    bb = bbox_mm(shape0)
    thick = bb[5] - bb[2]
    if not blockers and thick > min(bb[3] - bb[0], bb[4] - bb[1]) + 1e-6:
        # a 'plate' thicker than it is wide is the part lying on its side, not a plate
        blockers = [Blocker(code="not_plate_or_tube", detail="thicker than it is wide in this orientation", at=None)]  # type: ignore[arg-type]
    return _Candidate(n, x0, y0, flip, thick, blockers)


def analyze_plate(shape: TopoDS_Shape, infos_world: list[FaceInfo]) -> tuple[PlateResult | None, list[Blocker]]:
    planar = sorted([f for f in infos_world if f.kind == "plane"], key=lambda f: -f.area)
    if not planar:
        return None, [Blocker(code="not_plate_or_tube", detail="no flat faces at all, so no flat plate or tube", at=None)]  # type: ignore[arg-type]
    # The largest flat face is usually the top, but a thick block with a big bore has bigger side faces:
    # try each flat-face direction and keep the one that passes (thinnest wins a tie).
    cands: list[_Candidate] = []
    first_blockers: list[Blocker] | None = None
    for n, n2 in _candidate_normals(planar):
        c = _examine(shape, n, n2)
        if first_blockers is None:
            first_blockers = c.blockers
        if not c.blockers:
            cands.append(c)
    if not cands:
        return None, first_blockers or []
    best = min(cands, key=lambda c: c.thickness)
    n1, x0, y0, flip = best.n, best.x0, best.y0, best.flip
    if flip < 0:
        n_top = -n1
        # rotate 180 degrees about x: (x, y, z) -> (x, -y, -z)
        bx, by, bz = x0, -y0, n_top
    else:
        n_top = n1
        bx, by, bz = x0, y0, n1
    # alignment: rotate about the plate normal to the minimum-area bounding rectangle when it's clearly smaller
    shape1, _ = reframe(shape, bx, by, bz)
    pts = _vertex_points(shape1)
    bx, by = _aligned_axes(pts, bx, by, bz)
    final, origin = reframe(shape, bx, by, bz)
    infos = [face_info(f) for f in faces_of(final)]
    X0, Y0, Z0, X1, Y1, Z1 = bbox_mm(final)
    thickness = (Z1 - Z0) / MM
    levels = horizontal_levels(infos, Z1, Z0)
    geo = Geo()
    sl = slice_shape(final, levels, geo)
    built = build_features(geo, sl.outline, levels, sl.materials)

    outline_ring = [(float(a), float(b)) for a, b in sl.outline.exterior.coords][:-1]
    out_segs = ring_to_segments(geo, outline_ring)
    out_loop = loop_model(out_segs, outline_ring)
    corners = inside_corners("outline", out_segs) + built.corners
    webs = webs_for(sl, built, outline_ring)
    feats = Features(holes=built.holes, cutouts=built.cutouts, pockets=built.pockets, insideCorners=corners, webs=webs)
    plate = Plate(
        thickness=round(thickness, 4),
        topNormal=(round(float(n_top[0]), 6) + 0.0, round(float(n_top[1]), 6) + 0.0, round(float(n_top[2]), 6) + 0.0),
        outline=out_loop,
        features=feats,
    )
    size = ((X1 - X0) / MM, (Y1 - Y0) / MM, thickness)
    return PlateResult(plate, final, sl, built, size, geo, (bx, by, bz, origin)), []


def _vertex_points(shape: TopoDS_Shape) -> np.ndarray:
    from OCP.BRep import BRep_Tool
    from OCP.TopAbs import TopAbs_VERTEX
    from OCP.TopoDS import TopoDS
    from .occ import explore

    out = []
    for v in explore(shape, TopAbs_VERTEX):
        p = BRep_Tool.Pnt_s(TopoDS.Vertex_s(v))
        out.append((p.X(), p.Y()))
    return np.array(out)


def _aligned_axes(pts: np.ndarray, x: np.ndarray, y: np.ndarray, z: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Keep the given axes unless a rotation about z shrinks the bounding rectangle by more than 0.5 %."""
    if len(pts) < 3:
        return x, y
    hull = shapely.MultiPoint(pts.tolist()).convex_hull
    if hull.geom_type != "Polygon":
        return x, y
    minx, miny, maxx, maxy = hull.bounds
    aligned_area = (maxx - minx) * (maxy - miny)
    rect = hull.minimum_rotated_rectangle
    if rect.area > 0.995 * aligned_area:
        return x, y
    c = list(rect.exterior.coords)
    e = max(((c[i + 1][0] - c[i][0], c[i + 1][1] - c[i][1]) for i in range(2)), key=lambda v: math.hypot(*v))
    ang = math.atan2(e[1], e[0])
    # the long side of the rectangle becomes +X
    cx, sx = math.cos(ang), math.sin(ang)
    nx = x * cx + y * sx
    ny = z_cross(z, nx)
    return nx, ny


def z_cross(z: np.ndarray, x: np.ndarray) -> np.ndarray:
    return np.cross(z, x)
