"""Thin OCP helpers: read STEP, face classification, transforms, section loops. Units: OCC is mm; every
function here that returns data for the report converts to inches (MM = 25.4)."""
from __future__ import annotations

import math
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from OCP.BRep import BRep_Tool
from OCP.BRepAdaptor import BRepAdaptor_Curve, BRepAdaptor_Surface
from OCP.BRepAlgoAPI import BRepAlgoAPI_Section
from OCP.BRepBndLib import BRepBndLib
from OCP.BRepBuilderAPI import BRepBuilderAPI_Transform
from OCP.BRepGProp import BRepGProp, BRepGProp_Face
from OCP.BRepMesh import BRepMesh_IncrementalMesh
from OCP.Bnd import Bnd_Box
from OCP.GCPnts import GCPnts_QuasiUniformDeflection
from OCP.GProp import GProp_GProps
from OCP.GeomAbs import GeomAbs_Circle, GeomAbs_Cone, GeomAbs_Cylinder, GeomAbs_Line, GeomAbs_Plane
from OCP.IFSelect import IFSelect_RetDone
from OCP.IntCurvesFace import IntCurvesFace_ShapeIntersector
from OCP.STEPControl import STEPControl_Reader
from OCP.TopAbs import TopAbs_EDGE, TopAbs_FACE, TopAbs_REVERSED, TopAbs_SHELL, TopAbs_SOLID, TopAbs_WIRE
from OCP.TopExp import TopExp_Explorer
from OCP.TopLoc import TopLoc_Location
from OCP.TopoDS import TopoDS, TopoDS_Face, TopoDS_Shape
from OCP.gp import gp_Ax1, gp_Dir, gp_Lin, gp_Pln, gp_Pnt, gp_Trsf, gp_Vec
from scipy.spatial import cKDTree

from .errors import AnalysisError
from .loops import ARC_DEFLECTION, SPLINE_DEFLECTION, Geo, Pt, rp  # noqa: F401

MM = 25.4


def read_step(path: Path) -> TopoDS_Shape:
    reader = STEPControl_Reader()
    try:
        status = reader.ReadFile(str(path))
    except Exception as e:  # OCC raises Standard_Failure subclasses for broken files
        raise AnalysisError("This file isn't a STEP file we can read (it looks damaged or isn't STEP).") from e
    if status != IFSelect_RetDone:
        raise AnalysisError("This file isn't a STEP file we can read (it looks damaged or isn't STEP).")
    try:
        if reader.TransferRoots() == 0:
            raise AnalysisError("The STEP file has no shapes in it.")
        shape = reader.OneShape()
    except AnalysisError:
        raise
    except Exception as e:
        raise AnalysisError("The STEP file could not be converted to a 3D shape.") from e
    if shape is None or shape.IsNull():
        raise AnalysisError("The STEP file has no shapes in it.")
    return shape


def explore(shape: TopoDS_Shape, kind: int) -> list[TopoDS_Shape]:
    out: list[TopoDS_Shape] = []
    ex = TopExp_Explorer(shape, kind)
    while ex.More():
        out.append(ex.Current())
        ex.Next()
    return out


def solids_of(shape: TopoDS_Shape) -> list[TopoDS_Shape]:
    return explore(shape, TopAbs_SOLID)


def faces_of(shape: TopoDS_Shape) -> list[TopoDS_Face]:
    return [TopoDS.Face_s(f) for f in explore(shape, TopAbs_FACE)]


def bbox_mm(shape: TopoDS_Shape) -> tuple[float, float, float, float, float, float]:
    b = Bnd_Box()
    BRepBndLib.AddOptimal_s(shape, b, False, False)
    x0, y0, z0, x1, y1, z1 = b.Get()
    return x0, y0, z0, x1, y1, z1


def volume_in3(shape: TopoDS_Shape) -> float:
    p = GProp_GProps()
    BRepGProp.VolumeProperties_s(shape, p)
    return abs(p.Mass()) / MM**3


def transform(shape: TopoDS_Shape, trsf: gp_Trsf) -> TopoDS_Shape:
    return BRepBuilderAPI_Transform(shape, trsf, True).Shape()


def frame_trsf(x: np.ndarray, y: np.ndarray, z: np.ndarray, origin: np.ndarray) -> gp_Trsf:
    """Transformation taking world points P to frame coordinates (x.(P-o), y.(P-o), z.(P-o))."""
    t = gp_Trsf()
    t.SetValues(
        x[0], x[1], x[2], -float(np.dot(x, origin)),
        y[0], y[1], y[2], -float(np.dot(y, origin)),
        z[0], z[1], z[2], -float(np.dot(z, origin)),
    )
    return t


@dataclass
class FaceInfo:
    face: TopoDS_Face
    kind: str  # plane | cylinder | cone | other
    area: float  # mm^2
    center: np.ndarray  # a point on the face (mm)
    normal: np.ndarray | None  # outward unit normal for planes
    axis: np.ndarray | None  # unit axis for cylinders / cones
    axis_point: np.ndarray | None
    radius: float  # cylinder radius, mm
    concave: bool  # cylinder: surface normal points at the axis (a hole), else away (a round)
    com: np.ndarray  # centre of mass of the face (mm)
    bbox: tuple[float, float, float, float, float, float]


def _vec(v: gp_Dir | gp_Vec) -> np.ndarray:
    return np.array([v.X(), v.Y(), v.Z()], dtype=float)


def face_info(face: TopoDS_Face) -> FaceInfo:
    ad = BRepAdaptor_Surface(face, True)
    props = GProp_GProps()
    BRepGProp.SurfaceProperties_s(face, props)
    area = abs(props.Mass())
    com = props.CentreOfMass()
    center = np.array([com.X(), com.Y(), com.Z()])
    com_pt = center.copy()
    t = ad.GetType()
    reversed_ = face.Orientation() == TopAbs_REVERSED
    normal = axis = axis_point = None
    radius = 0.0
    concave = False
    kind = "other"
    if t == GeomAbs_Plane:
        kind = "plane"
        pl = ad.Plane()
        normal = _vec(pl.Axis().Direction())
        if reversed_:
            normal = -normal
        loc = pl.Location()
        center = _vec(gp_Vec(loc.X(), loc.Y(), loc.Z()))  # a point on the plane (not the centroid)
    elif t == GeomAbs_Cylinder:
        kind = "cylinder"
        cyl = ad.Cylinder()
        axis = _vec(cyl.Axis().Direction())
        loc = cyl.Axis().Location()
        axis_point = np.array([loc.X(), loc.Y(), loc.Z()])
        radius = cyl.Radius()
        # outward normal at the middle of the face vs the direction from the axis
        u0, u1, v0, v1 = ad.FirstUParameter(), ad.LastUParameter(), ad.FirstVParameter(), ad.LastVParameter()
        gp = BRepGProp_Face(face)
        p = gp_Pnt()
        nrm = gp_Vec()
        gp.Normal((u0 + u1) / 2, (v0 + v1) / 2, p, nrm)
        pp = np.array([p.X(), p.Y(), p.Z()])
        radial = pp - axis_point
        radial -= axis * np.dot(radial, axis)
        nn = _vec(nrm)
        concave = bool(np.dot(radial, nn) < 0)
    elif t == GeomAbs_Cone:
        kind = "cone"
    return FaceInfo(face, kind, area, center, normal, axis, axis_point, radius, concave, com_pt, bbox_mm(face))


def plane_origin_offset(fi: FaceInfo, axis: np.ndarray) -> float:
    """Coordinate of a planar face along `axis` (only meaningful for planes ⟂ axis)."""
    return float(np.dot(fi.center, axis))


def interior_point(face: TopoDS_Face) -> np.ndarray | None:
    """A point strictly inside a face (centroid of its biggest triangle)."""
    BRepMesh_IncrementalMesh(face, 0.05, False, 0.5, False)
    loc = TopLoc_Location()
    tri = BRep_Tool.Triangulation_s(face, loc)
    if tri is None:
        return None
    best = None
    best_a = -1.0
    trsf = loc.Transformation()
    for i in range(1, tri.NbTriangles() + 1):
        i1, i2, i3 = tri.Triangle(i).Get()
        pts = [tri.Node(k).Transformed(trsf) for k in (i1, i2, i3)]
        a = np.array([[p.X(), p.Y(), p.Z()] for p in pts])
        area = np.linalg.norm(np.cross(a[1] - a[0], a[2] - a[0]))
        if area > best_a:
            best_a = area
            best = a.mean(axis=0)
    return best


def count_hits(shape: TopoDS_Shape, point: np.ndarray, direction: np.ndarray, max_dist: float) -> int:
    """How many surface hits there are from `point` along `direction` within max_dist (mm)."""
    inter = IntCurvesFace_ShapeIntersector()
    inter.Load(shape, 1e-6)
    lin = gp_Lin(gp_Pnt(*point), gp_Dir(*direction))
    inter.Perform(lin, 0.0, max_dist)
    return inter.NbPnt()


# ---------------------------------------------------------------- sections

@dataclass
class SectionLoop:
    """A closed loop from a horizontal section, as a ring of rounded inch points (first not repeated)."""

    ring: list[Pt]


def _edge_desc(edge: TopoDS_Shape) -> dict | None:
    ad = BRepAdaptor_Curve(TopoDS.Edge_s(edge))
    t0, t1 = ad.FirstParameter(), ad.LastParameter()
    ct = ad.GetType()

    def pt(u: float) -> np.ndarray:
        p = ad.Value(u)
        return np.array([p.X(), p.Y()]) / MM

    if ct == GeomAbs_Line:
        return {"type": "line", "a": pt(t0), "b": pt(t1)}
    if ct == GeomAbs_Circle:
        circ = ad.Circle()
        c = circ.Location()
        ccw_param = circ.Axis().Direction().Z() > 0
        return {
            "type": "arc",
            "a": pt(t0),
            "b": pt(t1),
            "center": np.array([c.X(), c.Y()]) / MM,
            "r": circ.Radius() / MM,
            "ccw": ccw_param,
            "closed": abs((t1 - t0) - 2 * math.pi) < 1e-7,
        }
    sampler = GCPnts_QuasiUniformDeflection(ad, SPLINE_DEFLECTION * MM, t0, t1)
    if not sampler.IsDone():
        raise AnalysisError("A curved edge could not be measured.")
    pts = [sampler.Value(i + 1) for i in range(sampler.NbPoints())]
    arr = np.array([[p.X(), p.Y()] for p in pts]) / MM
    return {"type": "poly", "pts": arr, "a": arr[0], "b": arr[-1]}


def section_rings(shape: TopoDS_Shape, z_mm: float, geo: Geo) -> list[list[Pt]]:
    """Closed loops where the horizontal plane z = z_mm cuts `shape`, as rings of inch points.
    Arcs are registered in `geo` so exact arcs can be recovered later."""
    sec = BRepAlgoAPI_Section(shape, gp_Pln(gp_Pnt(0, 0, z_mm), gp_Dir(0, 0, 1)))
    sec.Build()
    if not sec.IsDone():
        raise AnalysisError("Slicing the part failed.")
    descs = []
    for e in explore(sec.Shape(), TopAbs_EDGE):
        d = _edge_desc(e)
        if d is not None:
            descs.append(d)
    if not descs:
        return []
    # cluster edge endpoints (1e-4 mm) so the loops close even with float noise
    ends = np.array([[d["a"], d["b"]] for d in descs]).reshape(-1, 2) * MM
    tree = cKDTree(ends)
    parent = list(range(len(ends)))

    def find(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for i, j in tree.query_pairs(2e-4):
        parent[find(i)] = find(j)
    cluster_of = [find(i) for i in range(len(ends))]
    rep: dict[int, Pt] = {}
    for i, c in enumerate(cluster_of):
        rep.setdefault(c, rp(*(ends[i] / MM)))
    at_cluster: dict[int, list[tuple[int, int]]] = {}
    for i, c in enumerate(cluster_of):
        at_cluster.setdefault(c, []).append((i // 2, i % 2))
    used = [False] * len(descs)
    rings: list[list[Pt]] = []

    def emit(idx: int, forward: bool, a: Pt) -> list[Pt]:
        """Vertices of edge idx walked forward (curve direction) or backward; first point included,
        last excluded."""
        d = descs[idx]
        ra, rb = rep[cluster_of[2 * idx]], rep[cluster_of[2 * idx + 1]]
        if d["type"] == "line":
            return [a]
        if d["type"] == "poly":
            pts = [rp(*p) for p in d["pts"]]
            pts[0], pts[-1] = ra, rb
            if not forward:
                pts = pts[::-1]
            return [a] + pts[1:-1]
        c = rp(*d["center"])
        r = round(d["r"], 5)
        pa, pb = ra, rb
        if d["closed"]:
            rec = geo.arc_points(c, r, pa, pa, True)
            pts = list(rec.pts) if d["ccw"] == forward else list(rec.pts[::-1])
            return pts
        # canonical = counter-clockwise from ccw_start to ccw_end
        if d["ccw"]:
            s, e = pa, pb
        else:
            s, e = pb, pa
        rec = geo.arc_points(c, r, s, e, False)
        pts = list(rec.pts)
        travelling_ccw = (d["ccw"] == forward)
        if not travelling_ccw:
            pts = pts[::-1]
        return pts[:-1]

    for start in range(len(descs)):
        if used[start]:
            continue
        ring: list[Pt] = []
        cur = start
        entering = 0  # which end of the edge we enter through
        first_cluster = cluster_of[2 * start]
        while True:
            used[cur] = True
            d = descs[cur]
            a_cl, b_cl = cluster_of[2 * cur], cluster_of[2 * cur + 1]
            forward = entering == 0
            a_pt = rep[a_cl] if forward else rep[b_cl]
            ring.extend(emit(cur, forward, a_pt))
            exit_cl = b_cl if forward else a_cl
            if exit_cl == first_cluster:
                break
            nxt = [x for x in at_cluster[exit_cl] if x[0] != cur and not used[x[0]]]
            if not nxt:
                raise AnalysisError("The part's cross-section does not close up (open or broken geometry).")
            cur, entering = nxt[0]
        # remove consecutive duplicates (zero-length steps)
        clean = [p for i, p in enumerate(ring) if p != ring[i - 1]]
        if len(clean) >= 3:
            rings.append(clean)
    return rings
