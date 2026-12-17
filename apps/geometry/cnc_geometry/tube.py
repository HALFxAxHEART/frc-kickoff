"""Recognise a hollow rectangular tube and read the features on each of its four walls."""
from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np
from OCP.TopoDS import TopoDS_Shape
from shapely.geometry import Polygon
from shapely.geometry.polygon import orient

from .errors import AnalysisError
from .features import build_features, real_polys
from .loops import Geo, loop_model, ring_to_segments  # noqa: F401
from .measure import inside_corners
from .occ import MM, FaceInfo, bbox_mm, face_info, faces_of, frame_trsf, section_rings, transform
from .report import Blocker, Features, Tube, TubeFace
from .shapes import Sliced, reframe, ring_polys, webs_for

STATIONS = (0.5, 0.35, 0.65, 0.2, 0.8, 0.1, 0.9, 0.03, 0.97)
WALL_TOL = 0.004  # inches


@dataclass
class TubeResult:
    tube: Tube
    shape: TopoDS_Shape  # mm, tube frame (X along the tube, min corner at 0)
    size: tuple[float, float, float]


def _axes(infos: list[FaceInfo]) -> tuple[np.ndarray, np.ndarray] | None:
    planar = sorted([f for f in infos if f.kind == "plane" and f.normal is not None], key=lambda f: -f.area)
    if not planar:
        return None
    n1 = planar[0].normal
    assert n1 is not None
    n2 = next((f.normal for f in planar if f.normal is not None and abs(float(np.dot(f.normal, n1))) < 1e-4), None)
    if n2 is None:
        return None
    return n1, n2


def try_tube(shape: TopoDS_Shape, infos: list[FaceInfo]) -> TubeResult | None:
    ax = _axes(infos)
    if ax is None:
        return None
    e1, e2 = ax
    e3 = np.cross(e1, e2)
    s0 = transform(shape, frame_trsf(e1, e2, e3, np.zeros(3)))
    x0, y0, z0, x1, y1, z1 = bbox_mm(s0)
    dims = np.array([x1 - x0, y1 - y0, z1 - z0])
    order = np.argsort(-dims)
    if dims[order[0]] < 2.0 * dims[order[1]]:
        return None
    long_i = int(order[0])
    # right-handed (u, v, a) with a = the long axis
    es = [e1, e2, e3]
    a = es[long_i]
    u, v = es[(long_i + 1) % 3], es[(long_i + 2) % 3]
    shape_a, _ = reframe(shape, u, v, a)
    ax0, ay0, az0, ax1, ay1, az1 = bbox_mm(shape_a)
    length = az1 - az0
    geo = Geo()
    best = None
    for f in STATIONS:
        rings = section_rings(shape_a, -(f * length), geo)
        if len(rings) != 2:
            continue
        polys = sorted((Polygon(r) for r in rings), key=lambda p: -p.area)
        outer, inner = polys
        if not outer.contains(inner):
            continue
        area = outer.area - inner.area
        if best is None or area > best[0] + 1e-9:
            best = (area, outer, inner)
    if best is None:
        return None
    _, outer, inner = best
    ox0, oy0, ox1, oy1 = outer.bounds
    ix0, iy0, ix1, iy1 = inner.bounds
    W1, W2 = ox1 - ox0, oy1 - oy0
    wall_x = ((ix0 - ox0) + (ox1 - ix1)) / 2
    wall_y = ((iy0 - oy0) + (oy1 - iy1)) / 2
    if abs(ix0 - ox0 - (ox1 - ix1)) > WALL_TOL or abs(iy0 - oy0 - (oy1 - iy1)) > WALL_TOL or abs(wall_x - wall_y) > WALL_TOL:
        return None
    if outer.area < 0.93 * W1 * W2 or inner.area < 0.88 * (ix1 - ix0) * (iy1 - iy0):
        return None
    wall = (wall_x + wall_y) / 2
    if wall <= 0 or wall * 2 >= min(W1, W2):
        return None
    # tube frame: X along the tube, Y across the wider side
    width_is_u = W1 >= W2
    if width_is_u:
        X, Y, Z = np.array([0, 0, 1.0]), np.array([1.0, 0, 0]), np.array([0, 1.0, 0])
    else:
        X, Y, Z = np.array([0, 0, 1.0]), np.array([0, 1.0, 0]), np.array([-1.0, 0, 0])
    # orient in the (u, v, a) frame, then shift the min corner to 0
    t = transform(shape_a, frame_trsf(X, Y, Z, np.zeros(3)))
    bx0, by0, bz0, bx1, by1, bz1 = bbox_mm(t)
    tube_shape = transform(t, _translate(-bx0, -by0, -bz0))
    tx = (bx1 - bx0) / MM
    ty = (by1 - by0) / MM
    tz = (bz1 - bz0) / MM
    faces: list[TubeFace] = []
    for name, normal in (("top", (0, 0, 1.0)), ("bottom", (0, 0, -1.0)), ("front", (0, -1.0, 0)), ("back", (0, 1.0, 0))):
        n = np.array(normal)
        up = np.cross(n, np.array([1.0, 0, 0]))
        wall_shape, _ = reframe(tube_shape, np.array([1.0, 0, 0]), up, n)
        face_width = ty if name in ("top", "bottom") else tz
        rings = section_rings(wall_shape, -wall * MM / 2, geo)
        if not rings:
            continue
        mat = ring_polys(rings)
        ps = real_polys(mat)
        if not ps:
            continue
        outline = orient(Polygon(max(ps, key=lambda p: p.area).exterior), 1.0)
        sl = Sliced([0.0, wall], [mat], outline)
        b = build_features(geo, outline, [0.0, wall], [mat], prefix=f"{name}/")
        if not (b.holes or b.cutouts):
            continue
        outline_ring = [(float(p), float(q)) for p, q in outline.exterior.coords][:-1]
        corners = b.corners
        webs = webs_for(sl, b, outline_ring)
        faces.append(TubeFace(face=name, faceWidth=round(face_width, 4), features=Features(holes=b.holes, cutouts=b.cutouts, pockets=[], insideCorners=corners, webs=webs)))  # type: ignore[arg-type]
    final_infos = [face_info(f) for f in faces_of(tube_shape)]
    ends, end_features = _ends(final_infos, tx * MM)
    tube = Tube(width=round(ty, 4), height=round(tz, 4), wall=round(wall, 4), length=round(tx, 4), faces=faces, ends=ends, endFeatures=end_features)  # type: ignore[arg-type]
    return TubeResult(tube, tube_shape, (tx, ty, tz))


def _translate(dx: float, dy: float, dz: float):
    from OCP.gp import gp_Trsf, gp_Vec

    t = gp_Trsf()
    t.SetTranslation(gp_Vec(dx, dy, dz))
    return t


def _ends(infos: list[FaceInfo], length_mm: float) -> tuple[str, int]:
    tol = 0.05  # mm
    status = []
    for at_min in (True, False):
        sq = ang = False
        for fi in infos:
            if fi.kind != "plane" or fi.normal is None:
                continue
            bx0, _, _, bx1, _, _ = fi.bbox
            touches = (bx0 < tol) if at_min else (bx1 > length_mm - tol)
            if not touches:
                continue
            d = abs(float(fi.normal[0]))
            if d > 0.99999:
                sq = True
            elif 0.05 < d < 0.99999:
                ang = True
        status.append("square" if sq else ("angled" if ang else "other"))
    ends = "square" if all(s == "square" for s in status) else ("other" if "other" in status else "angled")
    holes = 0
    for fi in infos:
        if fi.kind == "cylinder" and fi.axis is not None and abs(float(fi.axis[0])) > 0.99999:
            span = fi.bbox[3] - fi.bbox[0]
            if span < 0.9 * length_mm:
                holes += 1
    return ends, holes
