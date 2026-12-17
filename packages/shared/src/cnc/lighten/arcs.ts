/**
 * Polyline -> line + arc loops (report.ts rules: CCW outer, each segment's b == next a, no full-circle arcs).
 *
 * Clipper gives polylines. The STEP must carry real arcs (Onshape re-import, the analyzer measures fillet radii and the
 * rules flag < 0.10 in), so runs of points that lie on one circle become arcs:
 *   - a run is accepted when every point is within FIT_TOL (2e-4 in) of the least-squares circle, it turns one way only,
 *     has at least 4 points (3 chords) and a radius under MAX_RADIUS;
 *   - the fitted radius snaps to a known radius (fillet, hole r + boss, hole r + ring) when within SNAP_TOL (1e-3 in);
 *   - the centre is then recomputed from the two run end points and the radius, so both end points are exactly on the
 *     arc and the loop stays exactly continuous (segment ends are the polyline's own vertices);
 *   - an arc of 150 degrees or more is split into equal parts of at most 140 degrees (so 180 degrees and up are never
 *     one arc and the centre stays well conditioned);
 *   - a ring with no corner at all that lies on one circle becomes two half arcs.
 * Offsets are produced with clipper precision 6 and arc tolerance 1e-4 in (geo.ts), so the polylines are within 1e-4 in
 * of the true circles before the fit; the proof test measures the end result.
 */
import type { Loop, Point2, Segment } from "../report";
import type { Poly, Pt } from "./geo";
import { signedArea } from "./geo";

export const FIT_TOL = 2e-4;
export const SNAP_TOL = 1e-3;
const MAX_RADIUS = 200;
/** Nothing legitimate is smaller (fillet >= 0.10, rib end cap >= 0.07): tiny "arcs" are just wiggles in a polyline. */
const MIN_RADIUS = 0.06;
const MIN_RUN_POINTS = 4;
const SHARP_TURN = 0.45;
const SPLIT_FROM = (150 * Math.PI) / 180;
const SPLIT_PIECE = (140 * Math.PI) / 180;
const TWO_PI = 2 * Math.PI;

type ArcSeg = Extract<Segment, { kind: "arc" }>;

/* ------------------------------------------------------------------------------------------------------------------
 * Loop construction helpers (exact area and bounding box including arcs)
 * ---------------------------------------------------------------------------------------------------------------- */

function arcSweep(s: ArcSeg): number {
  const a0 = Math.atan2(s.a[1] - s.center[1], s.a[0] - s.center[0]);
  const a1 = Math.atan2(s.b[1] - s.center[1], s.b[0] - s.center[0]);
  let sweep = s.ccw ? a1 - a0 : a0 - a1;
  while (sweep < 0) sweep += TWO_PI;
  while (sweep >= TWO_PI) sweep -= TWO_PI;
  return sweep;
}

export function arcRadius(s: ArcSeg): number {
  return Math.hypot(s.a[0] - s.center[0], s.a[1] - s.center[1]);
}

function segmentsArea(segs: Segment[]): number {
  let a = 0;
  for (const s of segs) {
    a += (s.a[0] * s.b[1] - s.b[0] * s.a[1]) / 2;
    if (s.kind === "arc") {
      const r = arcRadius(s);
      const sweep = arcSweep(s);
      const seg = (r * r * (sweep - Math.sin(sweep))) / 2;
      a += s.ccw ? seg : -seg;
    }
  }
  return a;
}

function segmentsBBox(segs: Segment[]): [number, number, number, number] {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  const add = (p: Pt): void => {
    if (p[0] < x0) x0 = p[0];
    if (p[1] < y0) y0 = p[1];
    if (p[0] > x1) x1 = p[0];
    if (p[1] > y1) y1 = p[1];
  };
  for (const s of segs) {
    add(s.a);
    add(s.b);
    if (s.kind === "arc") {
      const r = arcRadius(s);
      const a0 = Math.atan2(s.a[1] - s.center[1], s.a[0] - s.center[0]);
      const sweep = arcSweep(s);
      for (let q = 0; q < 4; q++) {
        const ang = (q * Math.PI) / 2;
        // angle travelled from a to this quadrant point, in the arc's direction
        let d = s.ccw ? ang - a0 : a0 - ang;
        while (d < 0) d += TWO_PI;
        while (d >= TWO_PI) d -= TWO_PI;
        if (d <= sweep) add([s.center[0] + r * Math.cos(ang), s.center[1] + r * Math.sin(ang)]);
      }
    }
  }
  return [x0, y0, x1, y1];
}

/** Wrap segments into a Loop with exact area and bbox. The caller guarantees continuity. */
export function makeLoop(segs: Segment[]): Loop {
  return { segments: segs, area: Math.abs(segmentsArea(segs)), bbox: segmentsBBox(segs) };
}

/** A full circle as two half arcs (CCW). */
export function circleLoop(c: Point2, r: number): Loop {
  const a: Point2 = [c[0] + r, c[1]];
  const b: Point2 = [c[0] - r, c[1]];
  return makeLoop([
    { kind: "arc", a, b, center: c, ccw: true },
    { kind: "arc", a: b, b: a, center: c, ccw: true },
  ]);
}

/** Obround (slot) loop, CCW: end-arc centres p and q, full width w. p == q gives a circle. */
export function slotLoop(p: Point2, q: Point2, w: number): Loop {
  const r = w / 2;
  const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
  if (len < 1e-9) return circleLoop(p, r);
  const ux = (q[0] - p[0]) / len;
  const uy = (q[1] - p[1]) / len;
  // left normal
  const nx = -uy;
  const ny = ux;
  const pr: Point2 = [p[0] - nx * r, p[1] - ny * r]; // right side at p
  const qr: Point2 = [q[0] - nx * r, q[1] - ny * r];
  const ql: Point2 = [q[0] + nx * r, q[1] + ny * r];
  const pl: Point2 = [p[0] + nx * r, p[1] + ny * r];
  return makeLoop([
    { kind: "line", a: pr, b: qr },
    { kind: "arc", a: qr, b: ql, center: q, ccw: true },
    { kind: "line", a: ql, b: pl },
    { kind: "arc", a: pl, b: pr, center: p, ccw: true },
  ]);
}

/**
 * Triangle (any CCW triangle) with every corner rounded to radius `r`, exact arcs. Returns null when the triangle's
 * inscribed circle is not larger than r (the corners would eat the whole triangle).
 */
export function roundedTriangleLoop(tri: [Point2, Point2, Point2], r: number): Loop | null {
  const [p0, p1, p2] = tri;
  const pts = [p0, p1, p2];
  // inset each edge by r (left side of a CCW edge is inside), intersect neighbours -> inset vertices Q_i
  const lines = pts.map((a, i) => {
    const b = pts[(i + 1) % 3] as Point2;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const ux = (b[0] - a[0]) / len;
    const uy = (b[1] - a[1]) / len;
    return { p: [a[0] - uy * r, a[1] + ux * r] as Point2, u: [ux, uy] as Point2, n: [-uy, ux] as Point2 };
  });
  const q: Point2[] = [];
  for (let i = 0; i < 3; i++) {
    const l0 = lines[(i + 2) % 3]; // edge arriving at vertex i
    const l1 = lines[i]; // edge leaving vertex i
    if (!l0 || !l1) return null;
    const den = l0.u[0] * l1.u[1] - l0.u[1] * l1.u[0];
    if (Math.abs(den) < 1e-9) return null;
    const t = ((l1.p[0] - l0.p[0]) * l1.u[1] - (l1.p[1] - l0.p[1]) * l1.u[0]) / den;
    q.push([l0.p[0] + l0.u[0] * t, l0.p[1] + l0.u[1] * t]);
  }
  // the inset triangle must still be a CCW triangle of positive area
  const inset: Poly = q;
  if (signedArea(inset) <= 1e-9) return null;
  const segs: Segment[] = [];
  for (let i = 0; i < 3; i++) {
    const l = lines[i] as { n: Point2 };
    const qa = q[i] as Point2;
    const qb = q[(i + 1) % 3] as Point2;
    // edge i runs between the tangent points on the arcs at Q_i and Q_{i+1}: Q + r * outward normal
    const ta: Point2 = [qa[0] - l.n[0] * r, qa[1] - l.n[1] * r];
    const tb: Point2 = [qb[0] - l.n[0] * r, qb[1] - l.n[1] * r];
    segs.push({ kind: "line", a: ta, b: tb });
    const lNext = lines[(i + 1) % 3] as { n: Point2 };
    const na: Point2 = [qb[0] - l.n[0] * r, qb[1] - l.n[1] * r];
    const nb: Point2 = [qb[0] - lNext.n[0] * r, qb[1] - lNext.n[1] * r];
    segs.push({ kind: "arc", a: na, b: nb, center: qb, ccw: true });
  }
  // the loop's line b equals the following arc's a (same expression), arcs' b equals the next line's a (same expression)
  const fixed: Segment[] = segs.map((s, i) => {
    const next = segs[(i + 1) % segs.length] as Segment;
    return { ...s, b: next.a } as Segment;
  });
  return makeLoop(fixed);
}

/* ------------------------------------------------------------------------------------------------------------------
 * The fit
 * ---------------------------------------------------------------------------------------------------------------- */

interface Circle {
  c: Pt;
  r: number;
  /** worst distance of any point from the circle */
  resid: number;
}

/** Least-squares circle (Kaasa fit on centred points). null when the points are (nearly) collinear. */
function fitCircle(pts: readonly Pt[]): Circle | null {
  const n = pts.length;
  let mx = 0;
  let my = 0;
  for (const p of pts) {
    mx += p[0];
    my += p[1];
  }
  mx /= n;
  my /= n;
  let suu = 0;
  let svv = 0;
  let suv = 0;
  let suuu = 0;
  let svvv = 0;
  let suvv = 0;
  let svuu = 0;
  for (const p of pts) {
    const u = p[0] - mx;
    const v = p[1] - my;
    suu += u * u;
    svv += v * v;
    suv += u * v;
    suuu += u * u * u;
    svvv += v * v * v;
    suvv += u * v * v;
    svuu += v * u * u;
  }
  const det = suu * svv - suv * suv;
  if (Math.abs(det) < 1e-18) return null;
  const b1 = 0.5 * (suuu + suvv);
  const b2 = 0.5 * (svvv + svuu);
  const uc = (b1 * svv - b2 * suv) / det;
  const vc = (suu * b2 - suv * b1) / det;
  const c: Pt = [mx + uc, my + vc];
  let r = 0;
  for (const p of pts) r += Math.hypot(p[0] - c[0], p[1] - c[1]);
  r /= n;
  if (!Number.isFinite(r) || r > MAX_RADIUS || r < MIN_RADIUS) return null;
  let resid = 0;
  for (const p of pts) resid = Math.max(resid, Math.abs(Math.hypot(p[0] - c[0], p[1] - c[1]) - r));
  return { c, r, resid };
}

/** Centre of the circle of radius r through a and b, on the side nearest `hint`. */
function centerThrough(a: Pt, b: Pt, r: number, hint: Pt): Pt {
  const mx = (a[0] + b[0]) / 2;
  const my = (a[1] + b[1]) / 2;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const c = Math.hypot(dx, dy);
  if (c < 1e-12) return hint;
  const h = Math.sqrt(Math.max(0, r * r - (c * c) / 4));
  const nx = -dy / c;
  const ny = dx / c;
  const c1: Pt = [mx + nx * h, my + ny * h];
  const c2: Pt = [mx - nx * h, my - ny * h];
  return Math.hypot(c1[0] - hint[0], c1[1] - hint[1]) <= Math.hypot(c2[0] - hint[0], c2[1] - hint[1]) ? c1 : c2;
}

function turnAt(prev: Pt, cur: Pt, next: Pt): number {
  const ax = cur[0] - prev[0];
  const ay = cur[1] - prev[1];
  const bx = next[0] - cur[0];
  const by = next[1] - cur[1];
  return Math.atan2(ax * by - ay * bx, ax * bx + ay * by);
}

/** Drop repeated points and points that sit on the line through their neighbours. */
function clean(ring: Poly): Poly {
  let cur: Pt[] = ring.filter((p, i) => Math.hypot(p[0] - (ring[(i + 1) % ring.length] as Pt)[0], p[1] - (ring[(i + 1) % ring.length] as Pt)[1]) > 1e-7);
  let changed = true;
  while (changed && cur.length > 3) {
    changed = false;
    const keep: Pt[] = [];
    for (let i = 0; i < cur.length; i++) {
      const a = cur[(i + cur.length - 1) % cur.length] as Pt;
      const b = cur[i] as Pt;
      const c = cur[(i + 1) % cur.length] as Pt;
      const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      const base = Math.hypot(c[0] - a[0], c[1] - a[1]);
      const dev = base < 1e-12 ? 0 : Math.abs(cross) / base;
      const dot = (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]);
      if (dev < 3e-6 && dot > 0 && !changed) {
        changed = true;
        continue;
      }
      keep.push(b);
    }
    cur = keep;
  }
  return cur;
}

export interface FitOptions {
  /** radii a fitted arc may snap to (fillet, hole r + boss, hole r + ring ...) */
  radii: readonly number[];
}

function snapRadius(r: number, radii: readonly number[]): number {
  let best = r;
  let bd = SNAP_TOL;
  for (const k of radii) {
    const d = Math.abs(k - r);
    if (d <= bd) {
      bd = d;
      best = k;
    }
  }
  return best;
}

/** Turn an arc run (points, in order) into 1+ arc segments. */
function arcSegments(run: readonly Pt[], circle: Circle, ccw: boolean, radii: readonly number[]): Segment[] {
  const a = run[0] as Pt;
  const b = run[run.length - 1] as Pt;
  let r = circle.r;
  {
    // a short arc fixes its radius poorly: still snap to a known radius up to 4e-3 away if the points stay within 3e-4 of
    // the circle through the two end points with that radius
    let nearest = Infinity;
    let pick = r;
    for (const k of radii) if (Math.abs(k - r) < nearest) { nearest = Math.abs(k - r); pick = k; }
    // (a tip arc only a few hundredths of an inch long, from a very acute corner, gets up to 2e-2 and 4.5e-4)
    const tip = Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.06;
    if (nearest <= (tip ? 2e-2 : 8e-3)) {
      const c2 = centerThrough(a, b, pick, circle.c);
      let worst = 0;
      for (const q of run) worst = Math.max(worst, Math.abs(Math.hypot(q[0] - c2[0], q[1] - c2[1]) - pick));
      if (worst <= (tip ? 4.5e-4 : 3.5e-4)) r = pick;
    }
  }
  // total sweep from the run's own points (monotone)
  let sweep = 0;
  let prevAng = Math.atan2(a[1] - circle.c[1], a[0] - circle.c[0]);
  for (let i = 1; i < run.length; i++) {
    const p = run[i] as Pt;
    const ang = Math.atan2(p[1] - circle.c[1], p[0] - circle.c[0]);
    let d = ccw ? ang - prevAng : prevAng - ang;
    while (d < -1e-9) d += TWO_PI;
    sweep += d;
    prevAng = ang;
  }
  const pieces = sweep >= SPLIT_FROM ? Math.max(2, Math.ceil(sweep / SPLIT_PIECE)) : 1;
  const ang0 = Math.atan2(a[1] - circle.c[1], a[0] - circle.c[0]);
  const pts: Pt[] = [a];
  for (let k = 1; k < pieces; k++) {
    const ang = ang0 + (ccw ? 1 : -1) * ((sweep * k) / pieces);
    pts.push([circle.c[0] + r * Math.cos(ang), circle.c[1] + r * Math.sin(ang)]);
  }
  pts.push(b);
  const segs: Segment[] = [];
  for (let k = 0; k < pts.length - 1; k++) {
    const p = pts[k] as Pt;
    const q = pts[k + 1] as Pt;
    segs.push({ kind: "arc", a: p, b: q, center: centerThrough(p, q, r, circle.c), ccw });
  }
  return segs;
}

/**
 * Fit a closed polyline (CCW outer ring) as a Loop of lines and arcs. `ring` is not modified.
 * Returns null for a degenerate ring (< 3 distinct points, zero area).
 */
export function polyToLoop(ring: Poly, opts: FitOptions): Loop | null {
  const pts = clean(ring.length > 0 && signedArea(ring) < 0 ? [...ring].reverse() : ring);
  const n = pts.length;
  if (n < 3 || Math.abs(signedArea(pts)) < 1e-9) return null;
  const turns = pts.map((p, i) => turnAt(pts[(i + n - 1) % n] as Pt, p, pts[(i + 1) % n] as Pt));
  let start = turns.findIndex((t) => Math.abs(t) > SHARP_TURN);
  if (start < 0) {
    // no corner anywhere: one circle?
    const all = fitCircle(pts);
    if (all && all.resid <= FIT_TOL) {
      const r = snapRadius(all.r, opts.radii);
      return circleLoop([all.c[0], all.c[1]], r);
    }
    start = 0;
  }
  const rot: Pt[] = [...pts.slice(start), ...pts.slice(0, start)];
  const rturn = [...turns.slice(start), ...turns.slice(0, start)];
  const segs: Segment[] = [];
  let i = 0;
  const closed = (k: number): Pt => rot[k % n] as Pt;
  while (i < n) {
    // an arc may not pass through a sharp vertex: its inside vertices (i+1 .. j-1) must be smooth
    let maxJ = i;
    while (maxJ < n && (maxJ === i || Math.abs(rturn[maxJ] as number) <= SHARP_TURN)) maxJ++;
    // maxJ is now the first sharp vertex after i (or n): the arc may end ON it (index maxJ), never go past
    const limit = Math.min(maxJ, n);
    let best: { j: number; circle: Circle } | null = null;
    if (limit - i >= MIN_RUN_POINTS - 1) {
      const sign = Math.sign(rturn[i + 1] as number);
      // does the run i..j lie on one circle and turn one way? (galloping + bisection: arcs can be 100+ points long)
      const tryRun = (j: number): Circle | null => {
        if (sign === 0) return null;
        const run: Pt[] = [];
        for (let k = i; k <= j; k++) run.push(closed(k));
        for (let k = i + 1; k < j; k++) if (Math.sign(rturn[k] as number) !== sign) return null;
        const circ = fitCircle(run);
        if (!circ || circ.resid > FIT_TOL) return null;
        // every chord of a real arc is short for its radius (the offsets are tessellated to ~1e-4): a long edge next to a
        // cluster of tiny ones is a corner, not an arc
        const maxChord = 2 * Math.sqrt(2 * circ.r * 3e-4);
        for (let k = 0; k < run.length - 1; k++) {
          const p = run[k] as Pt;
          const q = run[k + 1] as Pt;
          if (Math.hypot(q[0] - p[0], q[1] - p[1]) > maxChord) return null;
        }
        return circ;
      };
      let lo = i + MIN_RUN_POINTS - 1;
      let loCircle = tryRun(lo);
      if (loCircle) {
        let step = 4;
        let hi = limit + 1;
        while (lo + step <= limit) {
          const c = tryRun(lo + step);
          if (c) {
            lo += step;
            loCircle = c;
            step *= 2;
          } else {
            hi = lo + step;
            break;
          }
        }
        while (hi - lo > 1) {
          const mid = (lo + hi) >> 1;
          const c = tryRun(mid);
          if (c) {
            lo = mid;
            loCircle = c;
          } else hi = mid;
        }
        best = { j: lo, circle: loCircle };
      }
    }
    if (best) {
      const run: Pt[] = [];
      for (let k = i; k <= best.j; k++) run.push(closed(k));
      segs.push(...arcSegments(run, best.circle, (rturn[i + 1] as number) > 0, opts.radii));
      i = best.j;
    } else {
      segs.push({ kind: "line", a: closed(i), b: closed(i + 1) });
      i++;
    }
  }
  // exact continuity: every segment ends where the next begins (they share vertex objects already; make it explicit)
  const out: Segment[] = segs.map((s, k) => ({ ...s, b: (segs[(k + 1) % segs.length] as Segment).a }) as Segment);
  return makeLoop(out);
}

/* ------------------------------------------------------------------------------------------------------------------
 * Measuring (used by tests and the proof)
 * ---------------------------------------------------------------------------------------------------------------- */

/** Points along a loop, at most `step` apart. */
export function sampleLoop(loop: Loop, step = 0.002): Pt[] {
  const out: Pt[] = [];
  for (const s of loop.segments) {
    if (s.kind === "line") {
      const len = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]);
      const n = Math.max(1, Math.ceil(len / step));
      for (let i = 0; i < n; i++) out.push([s.a[0] + ((s.b[0] - s.a[0]) * i) / n, s.a[1] + ((s.b[1] - s.a[1]) * i) / n]);
    } else {
      const r = arcRadius(s);
      const sweep = arcSweep(s);
      const a0 = Math.atan2(s.a[1] - s.center[1], s.a[0] - s.center[0]);
      const n = Math.max(2, Math.ceil((r * sweep) / step));
      for (let i = 0; i < n; i++) {
        const ang = a0 + (s.ccw ? 1 : -1) * ((sweep * i) / n);
        out.push([s.center[0] + r * Math.cos(ang), s.center[1] + r * Math.sin(ang)]);
      }
    }
  }
  return out;
}

function distToLoop(p: Pt, loop: Loop): number {
  let best = Infinity;
  for (const s of loop.segments) {
    let d: number;
    if (s.kind === "line") {
      const dx = s.b[0] - s.a[0];
      const dy = s.b[1] - s.a[1];
      const l2 = dx * dx + dy * dy;
      const t = l2 < 1e-24 ? 0 : Math.max(0, Math.min(1, ((p[0] - s.a[0]) * dx + (p[1] - s.a[1]) * dy) / l2));
      d = Math.hypot(p[0] - (s.a[0] + t * dx), p[1] - (s.a[1] + t * dy));
    } else {
      const r = arcRadius(s);
      const ang = Math.atan2(p[1] - s.center[1], p[0] - s.center[0]);
      const a0 = Math.atan2(s.a[1] - s.center[1], s.a[0] - s.center[0]);
      let along = s.ccw ? ang - a0 : a0 - ang;
      while (along < 0) along += TWO_PI;
      if (along <= arcSweep(s)) d = Math.abs(Math.hypot(p[0] - s.center[0], p[1] - s.center[1]) - r);
      else d = Math.min(Math.hypot(p[0] - s.a[0], p[1] - s.a[1]), Math.hypot(p[0] - s.b[0], p[1] - s.b[1]));
    }
    if (d < best) best = d;
  }
  return best;
}

/** Largest distance between a polyline ring and a loop, both directions (vertices + edge mid points of the polyline;
 * dense samples of the loop against the polyline). */
export function polyLoopDeviation(ring: Poly, loop: Loop): number {
  let worst = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i] as Pt;
    const b = ring[(i + 1) % ring.length] as Pt;
    for (const t of [0, 0.25, 0.5, 0.75]) worst = Math.max(worst, distToLoop([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], loop));
  }
  for (const p of sampleLoop(loop, 0.005)) {
    let best = Infinity;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i] as Pt;
      const b = ring[(i + 1) % ring.length] as Pt;
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const l2 = dx * dx + dy * dy;
      const t = l2 < 1e-24 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
      best = Math.min(best, Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy)));
    }
    worst = Math.max(worst, best);
  }
  return worst;
}

/** Radii of all arcs in a loop. */
export function loopArcRadii(loop: Loop): number[] {
  return loop.segments.filter((s): s is ArcSeg => s.kind === "arc").map(arcRadius);
}

/** Is every segment end equal to the next segment's start, exactly? */
export function loopIsContinuous(loop: Loop): boolean {
  return loop.segments.every((s, i) => {
    const nx = loop.segments[(i + 1) % loop.segments.length] as Segment;
    return s.b[0] === nx.a[0] && s.b[1] === nx.a[1];
  });
}
