"""Recognise a hollow rectangular tube and read the features on each of its four walls."""
from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np
import shapely
from OCP.TopoDS import TopoDS_Shape
from shapely.geometry import Polygon
from shapely.geometry.polygon import orient

from .errors import AnalysisError
from .features import LEVEL_TOL, build_features, real_polys
from .loops import Geo, loop_model, ring_to_segments  # noqa: F401
from .measure import inside_corners
from .occ import MM, FaceInfo, bbox_mm, face_info, faces_of, frame_trsf, section_rings, transform
from .report import Blocker, Features, Tube, TubeFace
from .shapes import Sliced, reframe, ring_polys, webs_for

# Cross-section stations (fractions of the length), best first. The last ten are deliberately not on any round number: a
# tube drilled on a 1/2 in grid (every FRC pre-drilled tube, and the generator's grid holes over the whole face since the
# clamp gaps went away in phase 7) has holes at every round x, and a plane through a hole is not a clean 2-ring section.
STATIONS = (0.5, 0.35, 0.65, 0.2, 0.8, 0.1, 0.9, 0.03, 0.97, 0.4137, 0.5863, 0.3141, 0.6859, 0.2318, 0.7682, 0.1523, 0.8477, 0.0711, 0.9289)
WALL_TOL = 0.004  # inches
# Shallow blind pockets on the OUTSIDE of a wall (engraved text, phase 8). Depth from the outer skin, inches.
ENGRAVE_MIN = 0.01
ENGRAVE_MAX = 0.03
ENGRAVE_KEEP = 0.03  # at least this much wall stays under the floor, so a pocket never breaks through
ENGRAVE_TOL = 0.001
VOID_NEST_TOL = 2e-4  # in^2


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


def try_tube(shape: TopoDS_Shape, infos: list[FaceInfo], axes: tuple[np.ndarray, np.ndarray] | None = None) -> tuple[TubeResult | None, list[Blocker]]:
    """(tube, []) if the solid is a rectangular tube that passes the 2.5D checks, (None, blockers) if it is a
    tube but not machinable, (None, []) if it is not a tube.

    `axes` pins the two first frame axes (e1, e2) instead of deriving them from the largest flat faces. Only the
    build child passes it, for tubes it generated itself in the tube frame: the derived frame depends on which walls
    carry the most features (it can flip top/bottom or the start end), but a generated tube must be read back in
    the frame it was designed in. Uploads never pass it, so their behaviour is unchanged."""
    ax = axes if axes is not None else _axes(infos)
    if ax is None:
        return None, []
    e1, e2 = ax
    e3 = np.cross(e1, e2)
    s0 = transform(shape, frame_trsf(e1, e2, e3, np.zeros(3)))
    x0, y0, z0, x1, y1, z1 = bbox_mm(s0)
    dims = np.array([x1 - x0, y1 - y0, z1 - z0])
    es = [e1, e2, e3]
    geo = Geo()
    found = None
    for long_i in (int(i) for i in np.argsort(-dims)):
        others = [dims[i] for i in range(3) if i != long_i]
        if dims[long_i] < 1.2 * max(others):  # shorter than 1.2 x its width: a block, not a tube
            continue
        a = es[long_i]
        u, v = es[(long_i + 1) % 3], es[(long_i + 2) % 3]
        shape_a, _ = reframe(shape, u, v, a)
        section = _section(shape_a, geo)
        if section is not None:
            found = (shape_a, section)
            break
    if found is None:
        return None, []
    shape_a, (outer, inner) = found
    ox0, oy0, ox1, oy1 = outer.bounds
    ix0, iy0, ix1, iy1 = inner.bounds
    W1, W2 = ox1 - ox0, oy1 - oy0
    wall_x = ((ix0 - ox0) + (ox1 - ix1)) / 2
    wall_y = ((iy0 - oy0) + (oy1 - iy1)) / 2
    if abs(ix0 - ox0 - (ox1 - ix1)) > WALL_TOL or abs(iy0 - oy0 - (oy1 - iy1)) > WALL_TOL or abs(wall_x - wall_y) > WALL_TOL:
        return None, []
    if outer.area < 0.93 * W1 * W2 or inner.area < 0.88 * (ix1 - ix0) * (iy1 - iy0):
        return None, []
    wall = (wall_x + wall_y) / 2
    if wall <= 0 or wall * 2 >= min(W1, W2):
        return None, []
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
    tube_infos = [face_info(f) for f in faces_of(tube_shape)]
    blockers = classify_tube_faces(tube_infos, (bx1 - bx0), wall * MM, (by1 - by0), (bz1 - bz0))
    if blockers:
        return None, blockers
    tx = (bx1 - bx0) / MM
    ty = (by1 - by0) / MM
    tz = (bz1 - bz0) / MM
    faces: list[TubeFace] = []
    for name, normal in (("top", (0, 0, 1.0)), ("bottom", (0, 0, -1.0)), ("front", (0, -1.0, 0)), ("back", (0, 1.0, 0))):
        n = np.array(normal)
        up = np.cross(n, np.array([1.0, 0, 0]))
        wall_shape, _ = reframe(tube_shape, np.array([1.0, 0, 0]), up, n)
        face_width = ty if name in ("top", "bottom") else tz
        levels = _wall_levels(tube_infos, n, (tz if name in ("top", "bottom") else ty) * MM, wall * MM, name)
        mats = []
        for i in range(len(levels) - 1):
            mid = (levels[i] + levels[i + 1]) / 2
            mats.append(ring_polys(section_rings(wall_shape, -mid * MM, geo)))
        if any(m.is_empty for m in mats):
            continue
        bad = _blind_problem(wall_shape, wall, geo, levels, mats, name)
        if bad is not None:
            return None, [Blocker(code="non_planar_face", detail=bad, at=None)]  # type: ignore[arg-type]
        ps = real_polys(shapely.union_all(mats))
        if not ps:
            continue
        outline = orient(Polygon(max(ps, key=lambda p: p.area).exterior), 1.0)
        if len(levels) > 2:
            # Near the outer skin the rounded tube corners make a slab's outline a little smaller than the deepest slab's: that
            # strip is not an opening. Fill it, but only if each slab's own outline is still convex (a pocket that breaks out
            # at the edge of the face would be filled too, and silently lost).
            filled = _fill_corner_strips(mats, outline)
            if filled is None:
                return None, [Blocker(code="non_planar_face", detail=f"a blind pocket in the {name} wall reaches the edge of the face", at=None)]  # type: ignore[arg-type]
            mats = filled
        sl = Sliced(levels, mats, outline)
        b = build_features(geo, outline, levels, mats, prefix=f"{name}/")
        # engraved pockets (and blind round holes) must be shallow, on the outside, and leave wall under the floor
        deep = _depth_problem(b, wall, name)
        if deep is not None:
            return None, [Blocker(code="non_planar_face", detail=deep, at=None)]  # type: ignore[arg-type]
        if not (b.holes or b.cutouts or b.pockets):
            continue
        outline_ring = [(float(p), float(q)) for p, q in outline.exterior.coords][:-1]
        corners = b.corners
        webs = webs_for(sl, b, outline_ring)
        faces.append(TubeFace(face=name, faceWidth=round(face_width, 4), features=Features(holes=b.holes, cutouts=b.cutouts, pockets=b.pockets, insideCorners=corners, webs=webs)))  # type: ignore[arg-type]
    ends, end_features = _ends(tube_infos, tx * MM)
    tube = Tube(width=round(ty, 4), height=round(tz, 4), wall=round(wall, 4), length=round(tx, 4), faces=faces, ends=ends, endFeatures=end_features)  # type: ignore[arg-type]
    return TubeResult(tube, tube_shape, (tx, ty, tz)), []


def _section(shape_a: TopoDS_Shape, geo: Geo):
    ax0, ay0, az0, ax1, ay1, az1 = bbox_mm(shape_a)
    length = az1 - az0
    clean: list[tuple[float, Polygon, Polygon]] = []
    for f in STATIONS:
        try:
            rings = section_rings(shape_a, -(f * length), geo)
        except AnalysisError:
            continue  # the plane grazed a face (a station exactly on a wall): try another station
        if len(rings) != 2:
            continue
        outer, inner = sorted((Polygon(r) for r in rings), key=lambda p: -p.area)
        if not outer.contains(inner):
            continue
        clean.append((outer.area - inner.area, outer, inner))
    if not clean:
        return None
    best = max(clean, key=lambda c: c[0])

    def agrees(c: tuple[float, Polygon, Polygon]) -> bool:
        return all(abs(p - q) <= WALL_TOL for p, q in zip(c[1].bounds + c[2].bounds, best[1].bounds + best[2].bounds))

    # one clean station is not proof: a taper or a tilted cut can look right at a single place
    if sum(1 for c in clean if agrees(c)) < 2:
        return None
    return best[1], best[2]


def _wall_levels(infos: list[FaceInfo], n: np.ndarray, size_mm: float, wall_mm: float, name: str) -> list[float]:
    """Depths (inches from the outer skin, 0 .. wall) of the flat floors inside this wall: [0, ..., wall]. Only horizontal
    planes between the skins count, so a plain tube gives [0, wall] (one slab)."""
    s_outer = size_mm if float(n[1]) + float(n[2]) > 0 else 0.0  # outward coordinate of the outer skin along n
    ds = [0.0, wall_mm / MM]
    for fi in infos:
        if fi.kind != "plane" or fi.normal is None or abs(abs(float(np.dot(fi.normal, n))) - 1) > 1e-4:
            continue
        d = (s_outer - float(np.dot(fi.center, n))) / MM
        if LEVEL_TOL < d < wall_mm / MM - LEVEL_TOL:
            ds.append(d)
    ds.sort()
    out: list[float] = []
    for d in ds:
        if not out or d - out[-1] > LEVEL_TOL:
            out.append(d)
    out[-1] = wall_mm / MM
    return out


def _fill_corner_strips(mats: list, outline: Polygon) -> list | None:
    """Each slab's material plus the strip between its own outer boundary and the face outline. None if a slab's own
    outer boundary is not convex (something breaks out at the edge)."""
    out = []
    for m in mats:
        ps = real_polys(m)
        if not ps:
            return None
        hull = Polygon(max(ps, key=lambda p: p.area).exterior)
        if hull.convex_hull.area - hull.area > 1e-4:
            return None
        out.append(shapely.union_all([m, outline.difference(hull)]))
    return out


def _void(mat) -> shapely.Geometry:
    """The openings of a slab section: its holes (closed rings inside the material)."""
    return shapely.union_all([Polygon(r) for p in real_polys(mat) for r in p.interiors] or [Polygon()])


def _blind_problem(wall_shape: TopoDS_Shape, wall: float, geo: Geo, levels: list[float], mats: list, name: str) -> str | None:
    """None if every opening is straight-sided inside its slab and the openings only SHRINK going in from the outside
    (a through hole, or a pocket that opens on the outer skin). A tapered or tilted feature, or a blind feature that opens
    on the INSIDE of the wall (an undercut), is refused."""
    for i, m in enumerate(mats):
        ref = _void(m).area
        for frac in (0.2, 0.8):
            at = levels[i] + frac * (levels[i + 1] - levels[i])
            a = _void(ring_polys(section_rings(wall_shape, -at * MM, geo))).area
            if abs(a - ref) > 0.01 * max(ref, 1e-6) + 2e-4:
                return f"a blind or tapered feature in the {name} wall (it is not the same near the outside and the inside)"
    for i in range(len(mats) - 1):
        grown = _void(mats[i + 1]).difference(_void(mats[i]))
        if grown.area > VOID_NEST_TOL:
            return f"a blind or tapered feature in the {name} wall that opens on the inside of the wall (only a pocket open on the outside can be cut)"
    return None


def _depth_problem(b, wall: float, name: str) -> str | None:
    """Blind pockets and blind round holes: 0.01 to 0.03 in deep, and at most wall - 0.03 so they never break through."""
    limit = min(ENGRAVE_MAX, wall - ENGRAVE_KEEP)
    blind = [(p.id, p.depth) for p in b.pockets] + [(h.id, h.bottomDepth) for h in b.holes if not h.through]
    for fid, depth in blind:
        if depth < ENGRAVE_MIN - ENGRAVE_TOL or depth > limit + ENGRAVE_TOL:
            return (
                f"a blind pocket in the {name} wall ({fid}) is {depth:.3f} in deep: the router can only engrave "
                f"{ENGRAVE_MIN:.2f} to {limit:.3f} in deep on the outside of a {wall:.4f} in wall, leaving {ENGRAVE_KEEP:.2f} in of wall"
            )
    return None


def classify_tube_faces(infos: list[FaceInfo], length_mm: float, wall_mm: float = 0.0, width_mm: float = 0.0, height_mm: float = 0.0) -> list[Blocker]:
    """2.5D rules for a tube in its own frame (X along the tube, Y across the width, Z across the height): flat faces
    square to the axes (end faces may be angled), cylinders along the tube (corner rounds, end holes) or straight
    through a wall (concave). A flat face at ANY angle is fine when it is the side of a cut straight through a wall: its
    normal lies in the wall's plane (top/bottom wall: no Z part; front/back wall: no Y part) and it sits inside the wall
    (a triangle or diagonal rib pattern, text). A chamfer or a cut tilted through the wall still fails."""
    found: dict[str, list[str]] = {}
    tol = 0.05

    def add(code: str, detail: str) -> None:
        found.setdefault(code, []).append(detail)

    def aligned(v) -> bool:
        return max(abs(float(v[0])), abs(float(v[1])), abs(float(v[2]))) > 0.99999

    for fi in infos:
        if fi.kind == "plane" and fi.normal is not None:
            if aligned(fi.normal):
                continue
            at_end = fi.bbox[0] < tol or fi.bbox[3] > length_mm - tol
            if not at_end and wall_mm > 0 and _wall_cut_side(fi, wall_mm, width_mm, height_mm, tol):
                continue
            if not at_end:
                add("angled_face", "a flat face at an angle in the tube wall (chamfer or cut)")
        elif fi.kind == "cylinder" and fi.axis is not None:
            if not aligned(fi.axis):
                add("angled_face", "a hole drilled at an angle through the tube wall")
            elif abs(float(fi.axis[0])) < 0.5 and not fi.concave:
                if wall_mm > 0 and _wall_round_side(fi, wall_mm, width_mm, height_mm, tol):
                    continue  # the rounded corner of a rib / island inside a cut straight through a wall
                add("non_planar_face", "a rounded edge across the tube wall")
        elif fi.kind == "cone":
            add("non_planar_face", "a countersink or conical surface in the tube wall")
        else:
            add("non_planar_face", "a curved 3D surface on the tube")
    out: list[Blocker] = []
    for code, details in found.items():
        extra = f" (and {len(details) - 1} more like it)" if len(details) > 1 else ""
        out.append(Blocker(code=code, detail=details[0] + extra, at=None))  # type: ignore[arg-type]
    return out


def _wall_cut_side(fi: FaceInfo, wall_mm: float, width_mm: float, height_mm: float, tol: float) -> bool:
    """A flat face standing straight through a wall (see classify_tube_faces)."""
    n = fi.normal
    x0, y0, z0, x1, y1, z1 = fi.bbox
    if abs(float(n[2])) < 1e-5 and (z1 <= wall_mm + tol or z0 >= height_mm - wall_mm - tol):
        return True  # top or bottom wall
    if abs(float(n[1])) < 1e-5 and (y1 <= wall_mm + tol or y0 >= width_mm - wall_mm - tol):
        return True  # front or back wall
    return False


def _wall_round_side(fi: FaceInfo, wall_mm: float, width_mm: float, height_mm: float, tol: float) -> bool:
    """A convex cylinder standing straight through a wall: its axis is across the wall and it lies inside the wall."""
    a = fi.axis
    x0, y0, z0, x1, y1, z1 = fi.bbox
    if abs(float(a[2])) > 0.99999 and (z1 <= wall_mm + tol or z0 >= height_mm - wall_mm - tol):
        return True
    if abs(float(a[1])) > 0.99999 and (y1 <= wall_mm + tol or y0 >= width_mm - wall_mm - tol):
        return True
    return False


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
