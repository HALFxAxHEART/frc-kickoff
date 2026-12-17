"""Turn material slices into holes, cutouts and pockets (plate or one tube wall)."""
from __future__ import annotations

import math
from dataclasses import dataclass, field

import numpy as np
import shapely
from shapely.geometry import MultiPolygon, Point, Polygon
from shapely.geometry.polygon import orient

from .loops import Geo, Pt, full_circle, loop_model, ring_to_segments, tagged_circle
from .measure import cutout_hint, inside_corners
from .report import ArcSegment, Cutout, Features, Hole, InsideCorner, LineSegment, Loop, Pocket, Web
from .measure import webs_in

MIN_AREA = 1e-5  # in^2: smaller pieces are slivers from float noise
LEVEL_TOL = 0.0005  # inches: horizontal faces closer than this are one level


def polys(g: shapely.Geometry) -> list[Polygon]:
    if g is None or g.is_empty:
        return []
    if isinstance(g, Polygon):
        return [g]
    return [p for geom in getattr(g, "geoms", []) for p in polys(geom)]


def clean(poly: Polygon) -> Polygon:
    keep = [r for r in poly.interiors if Polygon(r).area >= MIN_AREA]
    return Polygon(poly.exterior, keep)


def real_polys(g: shapely.Geometry) -> list[Polygon]:
    return [clean(p) for p in polys(g) if p.area >= MIN_AREA]


def ring_of(coords) -> list[Pt]:
    pts = [(float(x), float(y)) for x, y in coords]
    return pts[:-1] if pts[0] == pts[-1] else pts


def faceted_circle(ring: list[Pt]) -> tuple[Pt, float] | None:
    if len(ring) < 12:
        return None
    a = np.array(ring)
    from .measure import _circle_fit

    c, r = _circle_fit(a)
    if r <= 0:
        return None
    dev = np.abs(np.hypot(a[:, 0] - c[0], a[:, 1] - c[1]) - r).max()
    # chords must be short compared to the radius for this to be a round hole and not, say, a polygon
    if dev > 0.0015:
        return None
    # a regular polygon has all its vertices on the circle: the edges must not sag inside it either
    mids = (a + np.roll(a, -1, axis=0)) / 2
    sag = float((r - np.hypot(mids[:, 0] - c[0], mids[:, 1] - c[1])).max())
    if sag > 0.0015:
        return None
    return c, r


@dataclass
class Built:
    holes: list[Hole] = field(default_factory=list)
    cutouts: list[Cutout] = field(default_factory=list)
    pockets: list[Pocket] = field(default_factory=list)
    corners: list[InsideCorner] = field(default_factory=list)
    owner_of_vertex: dict[Pt, set[str]] = field(default_factory=dict)
    floors: list[shapely.Geometry] = field(default_factory=list)


def _own(b: Built, owner: str, ring: list[Pt]) -> None:
    for p in ring:
        b.owner_of_vertex.setdefault(p, set()).add(owner)


def _loop(geo: Geo, ring: list[Pt], ccw: bool) -> tuple[Loop, list]:
    pts = ring if (_signed_area(ring) > 0) == ccw else ring[::-1]
    segs = ring_to_segments(geo, pts)
    return loop_model(segs, pts), segs


def _signed_area(r: list[Pt]) -> float:
    return sum(r[i][0] * r[(i + 1) % len(r)][1] - r[(i + 1) % len(r)][0] * r[i][1] for i in range(len(r))) / 2


def build_features(
    geo: Geo,
    outline: Polygon,
    levels: list[float],
    materials: list[shapely.Geometry],
    prefix: str = "",
    floor_extra: bool = True,
) -> Built:
    """`levels` are depths in inches (levels[0] = 0, levels[-1] = thickness); materials[i] is the material
    cross-section between levels[i] and levels[i+1]."""
    b = Built()
    k = len(materials)
    voids = [outline.difference(m) for m in materials]
    comps = [real_polys(v) for v in voids]
    # ---- through openings: void in every slice
    through = voids[-1]
    for v in voids[:-1]:
        through = through.intersection(v)
    n_hole = n_cut = n_pocket = 0

    def comp_containing(i: int, p: Polygon) -> Polygon | None:
        pt = p.representative_point()
        for c in comps[i]:
            if c.contains(pt):
                return c
        return None

    for u in sorted(real_polys(through), key=lambda p: (round(p.centroid.x, 3), round(p.centroid.y, 3))):
        top = 0.0
        for i in range(k):
            c = comp_containing(i, u)
            if c is not None and c.area - u.area < max(MIN_AREA, 2e-3 * u.area):
                top = levels[i]
                break
        ring = ring_of(orient(Polygon(u.exterior), 1.0).exterior.coords)
        ring = ring[::-1]  # CW: material is on the left of a void's boundary
        loop, segs = _loop(geo, ring, ccw=False)
        circ = full_circle(segs) or tagged_circle(geo, ring) or faceted_circle(ring)
        if circ is not None:
            n_hole += 1
            hid = f"{prefix}h{n_hole}"
            b.holes.append(
                Hole(id=hid, center=(round(circ[0][0], 4), round(circ[0][1], 4)), diameter=round(2 * circ[1], 4), topDepth=round(top, 4), bottomDepth=round(levels[-1], 4), through=True)
            )
            _own(b, hid, ring)
        else:
            n_cut += 1
            cid = f"{prefix}c{n_cut}"
            hint, size = cutout_hint(segs, Polygon(ring))
            b.cutouts.append(Cutout(id=cid, loop=loop, topDepth=round(top, 4), hint=hint, size=size))  # type: ignore[arg-type]
            b.corners += inside_corners(cid, segs)
            _own(b, cid, ring)
    # ---- blind regions: a void slice component with a floor under part of it
    tops: dict[tuple[int, int], float] = {}
    for i in range(k):
        for ci, c in enumerate(comps[i]):
            if i == 0:
                tops[(i, ci)] = 0.0
                continue
            parent = comp_containing(i - 1, c)
            if parent is None:
                tops[(i, ci)] = levels[i]
                continue
            pidx = comps[i - 1].index(parent)
            tops[(i, ci)] = levels[i] if parent.area - c.area >= MIN_AREA else tops[(i - 1, pidx)]
    for i in range(k - 1):
        for ci, c in enumerate(comps[i]):
            floor = c.difference(voids[i + 1])
            if floor.area < MIN_AREA:
                continue
            outer = orient(c, 1.0)
            ext = ring_of(outer.exterior.coords)[::-1]  # CW
            top = tops[(i, ci)]
            depth = levels[i + 1]
            if not outer.interiors:
                circ_loop, segs = _loop(geo, ext, ccw=False)
                circ = full_circle(segs)
                if circ is not None:
                    n_hole += 1
                    hid = f"{prefix}h{n_hole}"
                    b.holes.append(Hole(id=hid, center=(round(circ[0][0], 4), round(circ[0][1], 4)), diameter=round(2 * circ[1], 4), topDepth=round(top, 4), bottomDepth=round(depth, 4), through=False))
                    _own(b, hid, ext)
                    b.floors.append(floor)
                    continue
            n_pocket += 1
            pid = f"{prefix}p{n_pocket}"
            bloop, bsegs = _loop(geo, ext, ccw=False)
            islands: list[Loop] = []
            b.corners += [c for c in inside_corners(pid, bsegs) if outline.exterior.distance(Point(c.at)) > 2e-4]
            _own(b, pid, ext)
            for j, inner in enumerate(outer.interiors, start=1):
                iring = ring_of(inner.coords)[::-1]  # coords are CW; reverse -> CCW (island material, left of travel)
                iloop, isegs = _loop(geo, iring, ccw=True)
                islands.append(iloop)
                iid = f"{pid}/island{j}"
                b.corners += inside_corners(iid, isegs)
                _own(b, iid, iring)
            b.pockets.append(Pocket(id=pid, boundary=bloop, islands=islands, depth=round(depth, 4), topDepth=round(top, 4)))
            b.floors.append(floor)
    b.holes.sort(key=lambda h: (h.center[0], h.center[1]))
    return b
