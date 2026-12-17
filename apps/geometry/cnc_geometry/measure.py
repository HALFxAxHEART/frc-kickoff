"""Measurements on loops: inside corners (what the bit can't reach) and webs (thin material), and the
shape hint for cutouts."""
from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np
import shapely
from shapely.geometry import LineString, LinearRing, Point, Polygon
from shapely.ops import nearest_points
from shapely import STRtree

from .report import ArcSegment, InsideCorner, LineSegment, Web

Pt = tuple[float, float]
LIST_BELOW = 0.5  # inches: corners with radius < this and webs thinner than this are listed
FACET_MAX_LEN = 0.1  # inches: a run of lines shorter than this with a steady turn is a faceted arc
FACET_MAX_TURN = 32.0  # degrees per vertex
SHARP_MIN_TURN = 20.0  # degrees: a single vertex turning at least this much is a sharp corner

Seg = LineSegment | ArcSegment


def _ang(v: tuple[float, float]) -> float:
    return math.atan2(v[1], v[0])


def _wrap(a: float) -> float:
    return (a + math.pi) % (2 * math.pi) - math.pi


def _seg_dirs(s: Seg) -> tuple[float, float]:
    """(entry tangent angle, exit tangent angle) in radians."""
    if isinstance(s, LineSegment):
        d = _ang((s.b[0] - s.a[0], s.b[1] - s.a[1]))
        return d, d
    ca = _ang((s.a[0] - s.center[0], s.a[1] - s.center[1]))
    cb = _ang((s.b[0] - s.center[0], s.b[1] - s.center[1]))
    off = math.pi / 2 if s.ccw else -math.pi / 2
    return ca + off, cb + off


def arc_sweep(s: ArcSegment) -> float:
    ca = _ang((s.a[0] - s.center[0], s.a[1] - s.center[1]))
    cb = _ang((s.b[0] - s.center[0], s.b[1] - s.center[1]))
    d = (cb - ca) % (2 * math.pi) if s.ccw else (ca - cb) % (2 * math.pi)
    return d if d > 1e-9 else 2 * math.pi


def arc_mid(s: ArcSegment) -> Pt:
    ca = _ang((s.a[0] - s.center[0], s.a[1] - s.center[1]))
    r = math.hypot(s.a[0] - s.center[0], s.a[1] - s.center[1])
    half = arc_sweep(s) / 2 * (1 if s.ccw else -1)
    return (s.center[0] + r * math.cos(ca + half), s.center[1] + r * math.sin(ca + half))


def _circle_fit(pts: np.ndarray) -> tuple[Pt, float]:
    x, y = pts[:, 0], pts[:, 1]
    a = np.c_[2 * x, 2 * y, np.ones(len(x))]
    b = x * x + y * y
    sol, *_ = np.linalg.lstsq(a, b, rcond=None)
    cx, cy = sol[0], sol[1]
    r = math.sqrt(max(sol[2] + cx * cx + cy * cy, 0.0))
    return (float(cx), float(cy)), r


def inside_corners(owner: str, segs: list[Seg]) -> list[InsideCorner]:
    """Inside corners of one loop. Material is on the left of travel, so a right turn is a corner the
    bit cannot reach into (void angle < 180)."""
    out: list[InsideCorner] = []
    n = len(segs)
    # 1. exact arcs that turn right (travelling clockwise)
    for s in segs:
        if isinstance(s, ArcSegment) and not s.ccw:
            r = math.hypot(s.a[0] - s.center[0], s.a[1] - s.center[1])
            if r < LIST_BELOW:
                sweep = math.degrees(arc_sweep(s))
                out.append(InsideCorner(featureId=owner, at=_r4(arc_mid(s)), radius=round(r, 4), angleDeg=round(max(180 - sweep, 0.1), 2)))
    # 2. vertices between segments, with faceted arcs (runs of short lines) merged into one corner
    turns: list[float] = []  # signed turn at the vertex *before* segment i, degrees (left positive)
    for i in range(n):
        prev_exit = _seg_dirs(segs[i - 1])[1]
        cur_entry = _seg_dirs(segs[i])[0]
        turns.append(math.degrees(_wrap(cur_entry - prev_exit)))

    def seg_len(i: int) -> float:
        s = segs[i]
        if isinstance(s, LineSegment):
            return math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1])
        return math.inf  # arcs are handled exactly above; never part of a facet run

    i = 0
    visited = [False] * n
    while i < n:
        if visited[i] or turns[i] >= -0.5 or not isinstance(segs[i], LineSegment) and not isinstance(segs[i - 1], LineSegment):
            i += 1
            continue
        # grow a run of right turns joined by short line segments
        run = [i]
        j = i
        while len(run) < n:
            nxt = (j + 1) % n
            if (
                turns[nxt] < -0.5
                and abs(turns[j]) <= FACET_MAX_TURN
                and abs(turns[nxt]) <= FACET_MAX_TURN
                and seg_len(j) <= FACET_MAX_LEN
                and isinstance(segs[j], LineSegment)
                and nxt not in run
            ):
                run.append(nxt)
                j = nxt
            else:
                break
        for k in run:
            visited[k] = True
        total = sum(-turns[k] for k in run)
        pts = np.array([segs[k].a for k in run], dtype=float)
        if len(run) == 1:
            if total >= SHARP_MIN_TURN:
                out.append(InsideCorner(featureId=owner, at=_r4(segs[run[0]].a), radius=0.0, angleDeg=round(180 - min(total, 179.9), 2)))
        elif total >= SHARP_MIN_TURN:
            if len(run) >= 3:
                _, r = _circle_fit(pts)
            else:
                r = 0.0
            if r < LIST_BELOW:
                mid = pts[len(pts) // 2]
                out.append(InsideCorner(featureId=owner, at=_r4((float(mid[0]), float(mid[1]))), radius=round(r, 4), angleDeg=round(max(180 - total, 0.1), 2)))
        i += 1
    # a turn between a line and an arc that isn't tangent is a sharp corner too (handled above when both
    # are lines; arc/line junctions use the tangent difference, same code path).
    return out


def _r4(p: Pt) -> Pt:
    return (round(p[0], 4) + 0.0, round(p[1], 4) + 0.0)


# ------------------------------------------------------------------ webs

@dataclass
class OwnedRing:
    owner: str
    coords: list[Pt]


def webs_in(regions: list[shapely.Geometry], owner_of_vertex: dict[Pt, set[str]], outline_id: str = "outline") -> dict[tuple[str, str], Web]:
    """Thinnest material between every pair of boundaries, over a list of material regions (polygons with
    holes). Returns the minimum per pair for pairs closer than LIST_BELOW."""
    best: dict[tuple[str, str], Web] = {}
    for region in regions:
        polys = [region] if isinstance(region, Polygon) else [g for g in getattr(region, "geoms", []) if isinstance(g, Polygon)]
        for poly in polys:
            rings: list[tuple[str, LinearRing]] = []
            for ring in [poly.exterior, *poly.interiors]:
                owner = _owner(ring, owner_of_vertex, outline_id)
                if owner is not None:
                    rings.append((owner, ring))
            if len(rings) < 2:
                continue
            geoms = [r for _, r in rings]
            tree = STRtree(geoms)
            pairs = tree.query(geoms, predicate="dwithin", distance=LIST_BELOW)
            for ia, ib in zip(pairs[0], pairs[1]):
                if ia >= ib:
                    continue
                oa, ob = rings[ia][0], rings[ib][0]
                if oa == ob:
                    continue
                d = geoms[ia].distance(geoms[ib])
                if d >= LIST_BELOW:
                    continue
                key = (oa, ob) if oa <= ob else (ob, oa)
                cur = best.get(key)
                if cur is None or d < cur.width:
                    pa, pb = nearest_points(geoms[ia], geoms[ib])
                    a, b = ((pa, pb) if (oa, ob) == key else (pb, pa))
                    best[key] = Web(between=key, width=round(d, 4), a=_r4((a.x, a.y)), b=_r4((b.x, b.y)))
    return best


def _owner(ring: LinearRing, owner_of_vertex: dict[Pt, set[str]], outline_id: str) -> str | None:
    counts: dict[str, int] = {}
    for p in ring.coords:
        for o in owner_of_vertex.get((p[0], p[1]), ()):
            counts[o] = counts.get(o, 0) + 1
    if not counts:
        return None
    # prefer the owner with the most shared vertices; ties go to the outline
    return max(counts.items(), key=lambda kv: (kv[1], kv[0] == outline_id))[0]


# ------------------------------------------------------------------ cutout shape hint

def cutout_hint(segs: list[Seg], poly: Polygon) -> tuple[str, float | None]:
    lines = [s for s in segs if isinstance(s, LineSegment)]
    arcs = [s for s in segs if isinstance(s, ArcSegment)]
    nl, na = len(lines), len(arcs)

    def line_angle(s: LineSegment) -> float:
        return math.degrees(math.atan2(s.b[1] - s.a[1], s.b[0] - s.a[0])) % 180

    def length(s: LineSegment) -> float:
        return math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1])

    def across_flats() -> float | None:
        # distance between opposite parallel flats, averaged over the three pairs
        ds: list[float] = []
        for s in lines:
            for t in lines:
                if s is t:
                    continue
                da = abs(((line_angle(s) - line_angle(t)) + 90) % 180 - 90)
                if da < 1.0:
                    # parallel; distance from t's midpoint to the line through s
                    dx, dy = s.b[0] - s.a[0], s.b[1] - s.a[1]
                    L = math.hypot(dx, dy)
                    mx, my = (t.a[0] + t.b[0]) / 2, (t.a[1] + t.b[1]) / 2
                    ds.append(abs((mx - s.a[0]) * dy - (my - s.a[1]) * dx) / L)
        return float(np.mean(ds)) if ds else None

    def steps60(ls: list[LineSegment]) -> bool:
        raw = sorted(line_angle(s) for s in ls)
        angs: list[float] = []
        for a in raw:  # opposite flats share an angle: keep one per direction
            if not angs or a - angs[-1] > 2:
                angs.append(a)
        if len(angs) > 1 and angs[-1] - angs[0] > 178:
            angs.pop()
        return len(angs) == 3 and all(abs(x - 60) < 2 for x in np.diff(angs + [angs[0] + 180]))

    if nl == 6 and na == 0 and steps60(lines):
        lens = [length(s) for s in lines]
        if max(lens) - min(lens) < 0.03 * max(lens):
            return "hex", _round(across_flats())
    if nl == 6 and na == 6 and steps60(lines):
        return "rounded_hex", _round(across_flats())
    if nl == 2 and na == 2 and all(abs(math.degrees(arc_sweep(a)) - 180) < 2 for a in arcs):
        r = math.hypot(arcs[0].a[0] - arcs[0].center[0], arcs[0].a[1] - arcs[0].center[1])
        return "slot", _round(2 * r)
    if nl == 4 and na in (0, 4):
        a0 = line_angle(lines[0])
        if all(min((line_angle(s) - a0) % 90, 90 - (line_angle(s) - a0) % 90) < 1.0 for s in lines):
            return "rect", None
    if len(segs) >= 24 and _rotational_order(poly) >= 8:
        return "spline", None
    return "other", None


def _round(x: float | None) -> float | None:
    return None if x is None else round(x, 4)


def _rotational_order(poly: Polygon) -> int:
    c = poly.centroid
    best = 1
    for n in (24, 20, 18, 16, 15, 14, 12, 10, 9, 8):
        rot = shapely.affinity.rotate(poly, 360 / n, origin=c)
        sym = poly.symmetric_difference(rot).area
        if sym < 0.03 * poly.area:
            best = n
            break
    return best
