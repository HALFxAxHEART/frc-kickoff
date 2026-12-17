"""2D loop machinery: tagged polygon vertices so exact arcs survive shapely boolean operations.

Section edges are discretised to polygon vertices for set algebra (shapely). Vertices that came from
a circular arc are tagged with (arc id, index), so a ring coming out of shapely can be turned back into
exact line / arc segments: two consecutive ring vertices with consecutive indexes of one arc are a
piece of that arc. All coordinates are inches, rounded to 1e-5 so equal points from different
slices are bit-identical.
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field

from shapely.geometry import Polygon

from .report import ArcSegment, LineSegment, Loop

Pt = tuple[float, float]
GRID = 5  # decimals
ARC_DEFLECTION = 0.0002  # inches, chord error of discretised arcs
SPLINE_DEFLECTION = 0.001  # inches, chord error of tessellated splines (contract: <= 0.001)


def rp(x: float, y: float) -> Pt:
    # "+ 0.0" turns -0.0 into 0.0 so equal points are equal keys
    return (round(x, GRID) + 0.0, round(y, GRID) + 0.0)


@dataclass
class ArcRec:
    id: int
    center: Pt
    r: float
    pts: list[Pt]  # counter-clockwise order; closed arcs do not repeat the first point
    closed: bool


@dataclass
class Geo:
    """Arc registry + vertex tags shared by every slice of one analysis."""

    arcs: dict[tuple[float, ...], ArcRec] = field(default_factory=dict)
    by_id: list[ArcRec] = field(default_factory=list)
    tags: dict[Pt, dict[int, int]] = field(default_factory=dict)

    def _tag(self, p: Pt, arc: int, idx: int) -> None:
        self.tags.setdefault(p, {})[arc] = idx

    def arc_points(self, center: Pt, r: float, ccw_start: Pt, ccw_end: Pt, closed: bool) -> ArcRec:
        key = (center[0], center[1], r, ccw_start[0], ccw_start[1], ccw_end[0], ccw_end[1], float(closed))
        rec = self.arcs.get(key)
        if rec is not None:
            return rec
        a0 = math.atan2(ccw_start[1] - center[1], ccw_start[0] - center[0])
        if closed:
            sweep = 2 * math.pi
        else:
            a1 = math.atan2(ccw_end[1] - center[1], ccw_end[0] - center[0])
            sweep = (a1 - a0) % (2 * math.pi)
            if sweep < 1e-9:
                sweep = 2 * math.pi
        step = 2 * math.acos(max(-1.0, 1 - ARC_DEFLECTION / r)) if r > ARC_DEFLECTION else math.pi / 2
        n = max(2 if closed is False else 8, min(2000, math.ceil(sweep / step)))
        pts: list[Pt] = []
        count = n if closed else n + 1
        for i in range(count):
            if not closed and i == 0:
                pts.append(ccw_start)
            elif not closed and i == n:
                pts.append(ccw_end)
            else:
                t = a0 + sweep * i / n
                pts.append(rp(center[0] + r * math.cos(t), center[1] + r * math.sin(t)))
        rec = ArcRec(len(self.by_id), center, r, pts, closed)
        self.arcs[key] = rec
        self.by_id.append(rec)
        for i, p in enumerate(pts):
            self._tag(p, rec.id, i)
        return rec




def _dir(rec: ArcRec, i: int, j: int) -> int:
    """+1 if vertex index j follows i going counter-clockwise on the arc, -1 if clockwise, 0 if neither."""
    n = len(rec.pts)
    if rec.closed:
        d = (j - i) % n
        if d == 1:
            return 1
        if d == n - 1:
            return -1
        return 0
    if j - i == 1:
        return 1
    if j - i == -1:
        return -1
    return 0


def ring_to_segments(geo: Geo, ring: list[Pt]) -> list[LineSegment | ArcSegment]:
    """Exact line/arc segments for a closed ring (first point not repeated)."""
    m = len(ring)
    steps: list[tuple[Pt, Pt, int, int]] = []  # (p, q, arc id or -1, direction)
    for i in range(m):
        p, q = ring[i], ring[(i + 1) % m]
        tp, tq = geo.tags.get(p), geo.tags.get(q)
        found = (-1, 0)
        if tp and tq:
            for aid, ip in tp.items():
                if aid in tq:
                    d = _dir(geo.by_id[aid], ip, tq[aid])
                    if d != 0:
                        found = (aid, d)
                        break
        steps.append((p, q, found[0], found[1]))
    # rotate so the first step does not continue the previous arc run
    start = 0
    for i in range(m):
        prev = steps[i - 1]
        cur = steps[i]
        if cur[2] == -1 or prev[2] != cur[2] or prev[3] != cur[3]:
            start = i
            break
    else:
        start = 0  # whole ring is one arc run (a full circle)
    out: list[LineSegment | ArcSegment] = []
    i = 0
    while i < m:
        p, q, aid, d = steps[(start + i) % m]
        if aid == -1:
            out.append(LineSegment(kind="line", a=p, b=q))
            i += 1
            continue
        j = i
        while j + 1 < m and steps[(start + j + 1) % m][2] == aid and steps[(start + j + 1) % m][3] == d:
            j += 1
        b = steps[(start + j) % m][1]
        rec = geo.by_id[aid]
        out.append(_arc(a=p, b=b, center=rec.center, ccw=(d == 1)))
        i = j + 1
    return _split_full_arcs(_merge_seam_arcs(out))


def _arc(a: Pt, b: Pt, center: Pt, ccw: bool) -> ArcSegment:
    """Built without validation: the intermediate full-circle arc (a == b) is split before it leaves this module."""
    return ArcSegment.model_construct(kind="arc", a=a, b=b, center=center, ccw=ccw)


def _same_circle(s: ArcSegment, t: ArcSegment) -> bool:
    return (
        s.ccw == t.ccw
        and abs(s.center[0] - t.center[0]) < 1e-4
        and abs(s.center[1] - t.center[1]) < 1e-4
        and abs(math.hypot(s.a[0] - s.center[0], s.a[1] - s.center[1]) - math.hypot(t.a[0] - t.center[0], t.a[1] - t.center[1])) < 1e-4
    )


def _merge_seam_arcs(segs: list[LineSegment | ArcSegment]) -> list[LineSegment | ArcSegment]:
    """Neighbouring arcs of one circle in one direction (an arc split at a seam, including across the start of
    the loop) become one arc, unless that would close the circle (a full circle stays two arcs)."""
    out = list(segs)
    changed = True
    while changed and len(out) > 2:
        changed = False
        for i in range(len(out)):
            j = (i + 1) % len(out)
            s, t = out[i], out[j]
            if isinstance(s, ArcSegment) and isinstance(t, ArcSegment) and _same_circle(s, t) and s.a != t.b:
                out[i] = _arc(a=s.a, b=t.b, center=s.center, ccw=s.ccw)
                del out[j]
                changed = True
                break
    return out


def tagged_circle(geo: Geo, ring: list[Pt]) -> tuple[Pt, float] | None:
    """(center, radius) if the ring is a full circle of a registered arc circle even though a boolean operation
    left it as pieces of several arcs plus extra vertices (a hole that straddles a pocket wall)."""
    votes: dict[tuple[float, float, float], int] = {}
    for p in ring:
        for aid in geo.tags.get(p, ()):
            rec = geo.by_id[aid]
            key = (float(rec.center[0]), float(rec.center[1]), float(rec.r))
            votes[key] = votes.get(key, 0) + 1
    if not votes:
        return None
    cx, cy, r = max(votes, key=lambda k: votes[k])
    if votes[(cx, cy, r)] < 8:
        return None
    if any(abs(math.hypot(p[0] - cx, p[1] - cy) - r) > 0.0004 for p in ring):
        return None
    angles = sorted(math.atan2(p[1] - cy, p[0] - cx) for p in ring)
    gaps = [b - a for a, b in zip(angles, angles[1:])] + [angles[0] + 2 * math.pi - angles[-1]]
    if max(gaps) > math.radians(30):
        return None
    return (cx, cy), r


def _split_full_arcs(segs: list[LineSegment | ArcSegment]) -> list[LineSegment | ArcSegment]:
    """report.ts: a full circle is never one arc (a == b); make it two half arcs."""
    out: list[LineSegment | ArcSegment] = []
    for s in segs:
        if isinstance(s, ArcSegment) and s.a == s.b:
            opp = rp(2 * s.center[0] - s.a[0], 2 * s.center[1] - s.a[1])
            out.append(_arc(a=s.a, b=opp, center=s.center, ccw=s.ccw))
            out.append(_arc(a=opp, b=s.b, center=s.center, ccw=s.ccw))
        else:
            out.append(s)
    return out




def full_circle(segs: list[LineSegment | ArcSegment]) -> tuple[Pt, float] | None:
    """(center, radius) if the loop is nothing but arcs of one circle."""
    if not segs or any(s.kind != "arc" for s in segs):
        return None
    arcs = [s for s in segs if isinstance(s, ArcSegment)]
    c = arcs[0].center
    r = math.hypot(arcs[0].a[0] - c[0], arcs[0].a[1] - c[1])
    for s in arcs:
        if math.hypot(s.center[0] - c[0], s.center[1] - c[1]) > 1e-4:
            return None
        if abs(math.hypot(s.a[0] - c[0], s.a[1] - c[1]) - r) > 1e-4:
            return None
    return c, r


def loop_model(segs: list[LineSegment | ArcSegment], poly_ring: list[Pt]) -> Loop:
    area = abs(Polygon(poly_ring).area)
    xs = [p[0] for p in poly_ring]
    ys = [p[1] for p in poly_ring]
    return Loop(
        segments=[_round_seg(s) for s in segs],
        area=round(area, 4),
        bbox=(round(min(xs), 4), round(min(ys), 4), round(max(xs), 4), round(max(ys), 4)),
    )


def _r4(p: Pt) -> Pt:
    return (round(p[0], 4) + 0.0, round(p[1], 4) + 0.0)


def _round_seg(s: LineSegment | ArcSegment) -> LineSegment | ArcSegment:
    if isinstance(s, LineSegment):
        return LineSegment(kind="line", a=_r4(s.a), b=_r4(s.b))
    return ArcSegment(kind="arc", a=_r4(s.a), b=_r4(s.b), center=_r4(s.center), ccw=s.ccw)


