"""Whole-solid helpers shared by the plate and tube analysers: frames, material slices, outlines."""
from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np
import shapely
from OCP.TopoDS import TopoDS_Shape
from shapely.geometry import Polygon
from shapely import STRtree
from shapely.geometry.polygon import orient

from .errors import AnalysisError
from .features import LEVEL_TOL, MIN_AREA, Built, build_features, polys, real_polys
from .loops import Geo, Pt, ring_to_segments
from .measure import webs_in
from .occ import MM, FaceInfo, bbox_mm, face_info, faces_of, frame_trsf, section_rings, transform
from .report import Features


def reframe(shape: TopoDS_Shape, x: np.ndarray, y: np.ndarray, z: np.ndarray, zero: str = "bbox_min") -> tuple[TopoDS_Shape, np.ndarray]:
    """Rotate into the frame (x, y, z) and shift so xy-min = 0 and the TOP (z max) = 0.
    Returns (shape, origin in the old coordinates)."""
    rot = transform(shape, frame_trsf(x, y, z, np.zeros(3)))
    x0, y0, z0, x1, y1, z1 = bbox_mm(rot)
    # origin in old coordinates of the new (x0, y0, z1) corner
    origin = x * x0 + y * y0 + z * z1
    return transform(shape, frame_trsf(x, y, z, origin)), origin


def ring_polys(rings: list[list[Pt]]) -> shapely.Geometry:
    """Even-odd nesting of closed rings into polygons with holes (material on the left)."""
    if not rings:
        return Polygon()
    cand = [Polygon(r) for r in rings]
    order = sorted(range(len(cand)), key=lambda i: -cand[i].area)
    tree = STRtree(cand)
    depth = [0] * len(cand)
    parent = [-1] * len(cand)
    for i in order:
        pt = cand[i].representative_point()
        containers = [j for j in tree.query(pt, predicate="within") if j != i and cand[j].area > cand[i].area]
        containers = [j for j in containers if cand[j].contains(pt)]
        if containers:
            j = min(containers, key=lambda j: cand[j].area)
            parent[i] = j
            depth[i] = depth[j] + 1
    out: list[Polygon] = []
    for i in order:
        if depth[i] % 2 == 0:
            holes = [list(cand[j].exterior.coords) for j in range(len(cand)) if parent[j] == i]
            p = Polygon(cand[i].exterior.coords, holes)
            if not p.is_valid:
                p = p.buffer(0)
            out.append(orient(p, 1.0) if isinstance(p, Polygon) else p)
    return shapely.union_all(out) if len(out) > 1 else out[0]


def horizontal_levels(infos: list[FaceInfo], top_z: float, bottom_z: float) -> list[float]:
    """Distinct depths (inches, positive down) of horizontal planar faces, top (0) and bottom included."""
    ds = [0.0, (top_z - bottom_z) / MM]
    for fi in infos:
        if fi.kind == "plane" and fi.normal is not None and abs(abs(fi.normal[2]) - 1) < 1e-4:
            ds.append((top_z - float(fi.center[2])) / MM)
    ds.sort()
    out: list[float] = []
    for d in ds:
        if not out or d - out[-1] > LEVEL_TOL:
            out.append(d)
    out[-1] = (top_z - bottom_z) / MM  # exact thickness
    return out


@dataclass
class Sliced:
    levels: list[float]
    materials: list[shapely.Geometry]
    outline: Polygon


def slice_shape(shape: TopoDS_Shape, levels: list[float], geo: Geo) -> Sliced:
    mats: list[shapely.Geometry] = []
    for i in range(len(levels) - 1):
        mid = (levels[i] + levels[i + 1]) / 2
        rings = section_rings(shape, -mid * MM, geo)
        mats.append(ring_polys(rings))
    allm = shapely.union_all(mats)
    pieces = [p for p in polys(allm) if p.area >= MIN_AREA]
    if not pieces:
        raise AnalysisError("The part has no material cross-section.")
    if len(pieces) > 1:
        raise AnalysisError("The part is in several separate pieces.")
    outline = orient(Polygon(pieces[0].exterior), 1.0)
    return Sliced(levels, mats, outline)


def webs_for(sl: Sliced, b: Built, outline_ring: list[Pt]) -> list:
    owners = {k: set(v) for k, v in b.owner_of_vertex.items()}
    for p in outline_ring:
        owners.setdefault(p, set()).add("outline")
    regions = [m for m in sl.materials] + [f for f in b.floors]
    found = webs_in(regions, owners)
    return sorted(found.values(), key=lambda w: (w.width, w.between))
