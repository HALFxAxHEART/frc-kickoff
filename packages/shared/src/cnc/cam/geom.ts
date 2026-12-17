/**
 * 2D geometry helpers for the CAM: loop tessellation and polygon offset/boolean through Clipper2
 * (clipper2-ts 3.0.0, pure TypeScript port, BSL-1.0).
 */
import { differenceD, EndType, FillRule, inflatePathsD, intersectD, JoinType, unionD } from "clipper2-ts";
import type { PathD, PathsD } from "clipper2-ts";
import type { Loop, Point2, Segment } from "../report";
import { CAM_TOL } from "../machine";

export type Pt = Point2;
/** A polygon set: outer rings CCW, holes CW (as Clipper returns them). */
export type Poly = Pt[];

export function dist(a: Pt, b: Pt): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

export function toPathsD(polys: Poly[]): PathsD {
  return polys.map((p) => p.map(([x, y]) => ({ x, y })));
}

export function fromPathsD(paths: PathsD): Poly[] {
  return paths.map((p: PathD) => p.map((q) => [q.x, q.y] as Pt));
}

/** Signed area: positive = CCW. */
export function signedArea(p: Poly): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i] as Pt;
    const b = p[(i + 1) % p.length] as Pt;
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}

export function polysArea(polys: Poly[]): number {
  // Clipper output: outers positive, holes negative
  return polys.reduce((s, p) => s + signedArea(p), 0);
}

export function perimeter(p: Poly): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) s += dist(p[i] as Pt, p[(i + 1) % p.length] as Pt);
  return s;
}

export function reversed(p: Poly): Poly {
  return [...p].reverse();
}

/** Return the ring wound CCW (ccw = true) or CW. */
export function wound(p: Poly, ccw: boolean): Poly {
  return signedArea(p) > 0 === ccw ? p : reversed(p);
}

function arcPoints(seg: Extract<Segment, { kind: "arc" }>, tol: number): Pt[] {
  const [cx, cy] = seg.center;
  const r = Math.hypot(seg.a[0] - cx, seg.a[1] - cy);
  const a0 = Math.atan2(seg.a[1] - cy, seg.a[0] - cx);
  const a1 = Math.atan2(seg.b[1] - cy, seg.b[0] - cx);
  let sweep = seg.ccw ? a1 - a0 : a0 - a1;
  while (sweep < 0) sweep += 2 * Math.PI;
  if (sweep < 1e-9) sweep = 2 * Math.PI; // a == b: a full circle
  const dTheta = r > tol ? 2 * Math.acos(1 - tol / r) : Math.PI / 2;
  const n = Math.max(1, Math.ceil(sweep / dTheta));
  const pts: Pt[] = [];
  for (let i = 1; i < n; i++) {
    const t = (seg.ccw ? 1 : -1) * (sweep * i) / n;
    pts.push([cx + r * Math.cos(a0 + t), cy + r * Math.sin(a0 + t)]);
  }
  return pts;
}

/** Closed polyline for a loop (no repeated closing point). Arcs have chord error <= tol. */
export function tessellateLoop(loop: Loop, tol: number = CAM_TOL.chord): Poly {
  const out: Pt[] = [];
  for (const seg of loop.segments) {
    out.push(seg.a);
    if (seg.kind === "arc") out.push(...arcPoints(seg, tol));
  }
  return out;
}

export function circlePoly(c: Pt, r: number, tol: number = CAM_TOL.chord): Poly {
  const n = Math.max(12, Math.ceil(Math.PI / Math.acos(1 - tol / r)));
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const t = (2 * Math.PI * i) / n;
    out.push([c[0] + r * Math.cos(t), c[1] + r * Math.sin(t)]);
  }
  return out;
}

/** Offset a polygon set by `delta` (positive grows outers, shrinks holes). Round joins. */
export function offsetPolys(polys: Poly[], delta: number): Poly[] {
  if (polys.length === 0) return [];
  const res = inflatePathsD(toPathsD(polys), delta, JoinType.Round, EndType.Polygon, 2, CAM_TOL.clipperPrecision, CAM_TOL.chord);
  return fromPathsD(res);
}

export function differencePolys(subject: Poly[], clip: Poly[]): Poly[] {
  if (subject.length === 0) return [];
  return fromPathsD(differenceD(toPathsD(subject), toPathsD(clip), FillRule.NonZero, CAM_TOL.clipperPrecision));
}

export function unionPolys(a: Poly[], b: Poly[] = []): Poly[] {
  if (a.length === 0 && b.length === 0) return [];
  return fromPathsD(unionD(toPathsD(a), toPathsD(b), FillRule.NonZero, CAM_TOL.clipperPrecision));
}

/** Even-odd containment against a ring set. */
export function pointInPolys(pt: Pt, polys: Poly[]): boolean {
  let inside = false;
  for (const poly of polys) {
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i] as Pt;
      const b = poly[j] as Pt;
      if (a[1] > pt[1] !== b[1] > pt[1] && pt[0] < ((b[0] - a[0]) * (pt[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
    }
  }
  return inside;
}

/** True when the straight segment p->q stays inside the region (sampled every `step`). */
export function segmentInside(p: Pt, q: Pt, region: Poly[], step = 0.01): boolean {
  const n = Math.max(1, Math.ceil(dist(p, q) / step));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    if (!pointInPolys([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t], region)) return false;
  }
  return true;
}

/** Rotate a ring so it starts at its vertex nearest to `to`. */
export function startNear(p: Poly, to: Pt): Poly {
  let best = 0;
  let bd = Infinity;
  for (let i = 0; i < p.length; i++) {
    const d = dist(p[i] as Pt, to);
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  return [...p.slice(best), ...p.slice(0, best)];
}

/** Drop collinear and duplicate vertices (deflection under `angTolRad`). */
export function simplifyRing(p: Poly, angTolRad = 0.002): Poly {
  let cur = p.filter((q, i) => dist(q, p[(i + 1) % p.length] as Pt) > 1e-7);
  let changed = true;
  while (changed && cur.length > 3) {
    changed = false;
    const next: Pt[] = [];
    for (let i = 0; i < cur.length; i++) {
      const a = cur[(i + cur.length - 1) % cur.length] as Pt;
      const b = cur[i] as Pt;
      const c = cur[(i + 1) % cur.length] as Pt;
      const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
      const dot = (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]);
      if (Math.abs(Math.atan2(cross, dot)) < angTolRad && !changed) {
        changed = true;
        continue;
      }
      next.push(b);
    }
    cur = next;
  }
  return cur;
}

export function bboxOf(polys: Poly[]): [number, number, number, number] {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of polys) for (const [x, y] of p) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  return [x0, y0, x1, y1];
}

export function translate(p: Poly, dx: number, dy: number): Poly {
  return p.map(([x, y]) => [x + dx, y + dy] as Pt);
}

export function centroidOf(p: Poly): Pt {
  const [x0, y0, x1, y1] = bboxOf([p]);
  return [(x0 + x1) / 2, (y0 + y1) / 2];
}

/** Douglas-Peucker on a closed ring (split at the two points farthest apart). eps in inches. */
export function rdpRing(p: Poly, eps: number): Poly {
  if (p.length < 8) return p;
  let ia = 0;
  let ib = 0;
  let best = -1;
  for (let i = 0; i < p.length; i++) {
    const d = dist(p[0] as Pt, p[i] as Pt);
    if (d > best) {
      best = d;
      ia = i;
    }
  }
  best = -1;
  for (let i = 0; i < p.length; i++) {
    const d = dist(p[ia] as Pt, p[i] as Pt);
    if (d > best) {
      best = d;
      ib = i;
    }
  }
  const lo = Math.min(ia, ib);
  const hi = Math.max(ia, ib);
  const a = p.slice(lo, hi + 1);
  const b = [...p.slice(hi), ...p.slice(0, lo + 1)];
  const half = (pts: Pt[]): Pt[] => {
    const keep = new Array<boolean>(pts.length).fill(false);
    keep[0] = true;
    keep[pts.length - 1] = true;
    const stack: [number, number][] = [[0, pts.length - 1]];
    while (stack.length > 0) {
      const [s, e] = stack.pop() as [number, number];
      const A = pts[s] as Pt;
      const B = pts[e] as Pt;
      const L = dist(A, B);
      let md = -1;
      let mi = -1;
      for (let i = s + 1; i < e; i++) {
        const Q = pts[i] as Pt;
        const d = L < 1e-12 ? dist(A, Q) : Math.abs((B[0] - A[0]) * (A[1] - Q[1]) - (A[0] - Q[0]) * (B[1] - A[1])) / L;
        if (d > md) {
          md = d;
          mi = i;
        }
      }
      if (md > eps && mi > 0) {
        keep[mi] = true;
        stack.push([s, mi], [mi, e]);
      }
    }
    return pts.filter((_, i) => keep[i]);
  };
  const ha = half(a);
  const hb = half(b);
  return [...ha.slice(0, -1), ...hb.slice(0, -1)];
}

/** Union of round-ended strokes (tool swaths) of radius r along open polylines. */
export function strokePolys(paths: Pt[][], r: number): Poly[] {
  const usable = paths.filter((p) => p.length >= 2);
  if (usable.length === 0) return [];
  const res = inflatePathsD(toPathsD(usable), r, JoinType.Round, EndType.Round, 2, CAM_TOL.clipperPrecision, CAM_TOL.chord);
  return fromPathsD(unionD(res, FillRule.NonZero, CAM_TOL.clipperPrecision));
}

export function intersectPolys(a: Poly[], b: Poly[]): Poly[] {
  if (a.length === 0 || b.length === 0) return [];
  return fromPathsD(intersectD(toPathsD(a), toPathsD(b), FillRule.NonZero, CAM_TOL.clipperPrecision));
}
