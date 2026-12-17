/**
 * 2D helpers for the lightening generators (pure, no DOM, no Node APIs: they run in the browser on every drag frame and
 * on the server). Polygons are arrays of [x, y]; outer rings CCW, holes CW (Clipper's convention).
 *
 * Clipper settings used everywhere here: precision 6 (1e-6 in grid, 12 in x 1e6 is far inside double range) and a round
 * join arc tolerance of 1e-4 in (chord error of every offset arc, so the arc fit in arcs.ts is judged against a
 * polyline that is already within 1e-4 of the true circle).
 */
import { differenceD, EndType, FillRule, inflatePathsD, intersectD, JoinType, unionD } from "clipper2-ts";
import type { PathsD } from "clipper2-ts";
import type { Loop, Point2 } from "../report";
import { tessellateLoop } from "../cam/geom";
import type { Poly, Pt } from "../cam/geom";

export type { Poly, Pt };

export const CLIP_PRECISION = 6;
/** chord error of every circle / offset arc we tessellate, inches */
export const ARC_TOL = 1e-4;

const toPaths = (polys: readonly Poly[]): PathsD => polys.map((p) => p.map(([x, y]) => ({ x, y })));
const fromPaths = (paths: PathsD): Poly[] => paths.map((p) => p.map((q) => [q.x, q.y] as Pt));

export function signedArea(p: Poly): number {
  let s = 0;
  for (let i = 0, n = p.length; i < n; i++) {
    const a = p[i] as Pt;
    const b = p[(i + 1) % n] as Pt;
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}

/** Net area of a ring set (outers positive, holes negative). */
export function netArea(polys: readonly Poly[]): number {
  return polys.reduce((s, p) => s + signedArea(p), 0);
}

export function offset(polys: readonly Poly[], delta: number): Poly[] {
  if (polys.length === 0) return [];
  return fromPaths(inflatePathsD(toPaths(polys), delta, JoinType.Round, EndType.Polygon, 2, CLIP_PRECISION, ARC_TOL));
}

export function difference(subject: readonly Poly[], clip: readonly Poly[]): Poly[] {
  if (subject.length === 0) return [];
  if (clip.length === 0) return subject.map((p) => p);
  return fromPaths(differenceD(toPaths(subject), toPaths(clip), FillRule.NonZero, CLIP_PRECISION));
}

export function union(a: readonly Poly[], b: readonly Poly[] = []): Poly[] {
  if (a.length === 0 && b.length === 0) return [];
  return fromPaths(unionD(toPaths(a), toPaths(b), FillRule.NonZero, CLIP_PRECISION));
}

export function intersect(a: readonly Poly[], b: readonly Poly[]): Poly[] {
  if (a.length === 0 || b.length === 0) return [];
  return fromPaths(intersectD(toPaths(a), toPaths(b), FillRule.NonZero, CLIP_PRECISION));
}

/** Union of round-ended strokes of total width 2 x halfWidth along open polylines. */
export function strokes(paths: readonly Pt[][], halfWidth: number): Poly[] {
  const usable = paths.filter((p) => p.length >= 2);
  if (usable.length === 0) return [];
  const res = inflatePathsD(
    usable.map((p) => p.map(([x, y]) => ({ x, y }))),
    halfWidth,
    JoinType.Round,
    EndType.Round,
    2,
    CLIP_PRECISION,
    ARC_TOL,
  );
  return fromPaths(unionD(res, FillRule.NonZero, CLIP_PRECISION));
}

/**
 * A CCW polygon for a disc whose vertices sit slightly OUTSIDE the true circle on average (radius raised by half the
 * sagitta), so the polygon's error against the true circle is +-tol/2 either way instead of one-sided.
 */
export function disc(c: Point2, r: number, tol: number = ARC_TOL): Poly {
  const n = Math.max(16, Math.ceil(Math.PI / Math.acos(Math.max(0, 1 - tol / r))));
  const rv = r * (1 + (1 / Math.cos(Math.PI / n) - 1) / 2);
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const t = (2 * Math.PI * i) / n;
    out.push([c[0] + rv * Math.cos(t), c[1] + rv * Math.sin(t)]);
  }
  return out;
}

export function rectPoly(x0: number, y0: number, x1: number, y1: number): Poly {
  return [[Math.min(x0, x1), Math.min(y0, y1)], [Math.max(x0, x1), Math.min(y0, y1)], [Math.max(x0, x1), Math.max(y0, y1)], [Math.min(x0, x1), Math.max(y0, y1)]];
}

/** Closed polyline of a loop (arcs tessellated to `tol`). */
export function loopPoly(loop: Loop, tol: number = ARC_TOL): Poly {
  return tessellateLoop(loop, tol);
}

/** Exact area of a loop of lines and arcs (Green's theorem; arc term is the circular-segment area). Positive for CCW. */
export function loopAreaSigned(loop: Loop): number {
  let a = 0;
  for (const s of loop.segments) {
    a += (s.a[0] * s.b[1] - s.b[0] * s.a[1]) / 2;
    if (s.kind === "arc") {
      const r = Math.hypot(s.a[0] - s.center[0], s.a[1] - s.center[1]);
      const a0 = Math.atan2(s.a[1] - s.center[1], s.a[0] - s.center[0]);
      const a1 = Math.atan2(s.b[1] - s.center[1], s.b[0] - s.center[0]);
      let sweep = s.ccw ? a1 - a0 : a0 - a1;
      while (sweep < 0) sweep += 2 * Math.PI;
      if (sweep > 2 * Math.PI) sweep -= 2 * Math.PI;
      // signed segment area between chord and arc: CCW arcs bulge to the right of the chord direction... (r^2/2)(sweep - sin sweep), sign by direction
      const seg = (r * r * (sweep - Math.sin(sweep))) / 2;
      a += s.ccw ? seg : -seg;
    }
  }
  return a;
}

export function pointInRing(pt: Pt, ring: Poly): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i] as Pt;
    const b = ring[j] as Pt;
    if (a[1] > pt[1] !== b[1] > pt[1] && pt[0] < ((b[0] - a[0]) * (pt[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/** Even-odd containment against a ring set. */
export function pointInPolys(pt: Pt, polys: readonly Poly[]): boolean {
  let inside = false;
  for (const ring of polys) if (pointInRing(pt, ring)) inside = !inside;
  return inside;
}

export function distPointSeg(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 < 1e-24 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

export function bbox(ring: Poly): [number, number, number, number] {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of ring) {
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  }
  return [x0, y0, x1, y1];
}

/**
 * Smallest distance between the boundaries of two rings (0 if they cross). Vertex-to-segment both ways; exact for
 * polylines whose vertices are dense enough that the closest approach is vertex-to-segment (true for tessellated arcs
 * and for straight edges: two crossing segments are caught by the crossing test).
 */
export function ringDistance(a: Poly, b: Poly, stopBelow = 0): number {
  let best = Infinity;
  for (let i = 0; i < a.length; i++) {
    const p = a[i] as Pt;
    for (let j = 0; j < b.length; j++) {
      const d = distPointSeg(p, b[j] as Pt, b[(j + 1) % b.length] as Pt);
      if (d < best) {
        best = d;
        if (best <= stopBelow) return best;
      }
    }
  }
  for (let j = 0; j < b.length; j++) {
    const p = b[j] as Pt;
    for (let i = 0; i < a.length; i++) {
      const d = distPointSeg(p, a[i] as Pt, a[(i + 1) % a.length] as Pt);
      if (d < best) {
        best = d;
        if (best <= stopBelow) return best;
      }
    }
  }
  return best;
}

/** Perimeter of a ring. */
export function ringLength(p: Poly): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i] as Pt;
    const b = p[(i + 1) % p.length] as Pt;
    s += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return s;
}

/** Parameters t in (0,1) where segment p->q crosses any edge of the ring set, sorted. */
export function segmentCrossings(p: Pt, q: Pt, rings: readonly Poly[]): number[] {
  const ts: number[] = [];
  const rx = q[0] - p[0];
  const ry = q[1] - p[1];
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i] as Pt;
      const b = ring[(i + 1) % ring.length] as Pt;
      const sx = b[0] - a[0];
      const sy = b[1] - a[1];
      const den = rx * sy - ry * sx;
      if (Math.abs(den) < 1e-14) continue;
      const t = ((a[0] - p[0]) * sy - (a[1] - p[1]) * sx) / den;
      const u = ((a[0] - p[0]) * ry - (a[1] - p[1]) * rx) / den;
      if (t > 0 && t < 1 && u >= 0 && u < 1) ts.push(t);
    }
  }
  return ts.sort((x, y) => x - y);
}

/** The parts of segment p->q that lie inside the region (even-odd), as [t0, t1] intervals. */
export function clipSegmentToRegion(p: Pt, q: Pt, region: readonly Poly[]): [number, number][] {
  const ts = [0, ...segmentCrossings(p, q, region), 1];
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < ts.length; i++) {
    const t0 = ts[i] as number;
    const t1 = ts[i + 1] as number;
    if (t1 - t0 < 1e-9) continue;
    const m = (t0 + t1) / 2;
    if (pointInPolys([p[0] + (q[0] - p[0]) * m, p[1] + (q[1] - p[1]) * m], region)) {
      const last = out[out.length - 1];
      if (last && Math.abs(last[1] - t0) < 1e-9) last[1] = t1;
      else out.push([t0, t1]);
    }
  }
  return out;
}
