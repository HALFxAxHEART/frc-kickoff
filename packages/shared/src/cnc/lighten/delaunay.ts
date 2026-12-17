/**
 * Bowyer-Watson Delaunay triangulation. n is small here (tens to a few hundred anchor points), so the plain O(n^2)
 * version is fine. Deterministic: points are inserted in the order given, ties broken by index.
 */
import type { Pt } from "./geo";

export type Tri = [number, number, number];

interface WorkTri {
  v: Tri;
  cx: number;
  cy: number;
  r2: number;
}

function circum(pts: readonly Pt[], v: Tri): WorkTri {
  const a = pts[v[0]] as Pt;
  const b = pts[v[1]] as Pt;
  const c = pts[v[2]] as Pt;
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  if (Math.abs(d) < 1e-18) return { v, cx: 0, cy: 0, r2: Infinity };
  const a2 = a[0] * a[0] + a[1] * a[1];
  const b2 = b[0] * b[0] + b[1] * b[1];
  const c2 = c[0] * c[0] + c[1] * c[1];
  const cx = (a2 * (b[1] - c[1]) + b2 * (c[1] - a[1]) + c2 * (a[1] - b[1])) / d;
  const cy = (a2 * (c[0] - b[0]) + b2 * (a[0] - c[0]) + c2 * (b[0] - a[0])) / d;
  return { v, cx, cy, r2: (a[0] - cx) ** 2 + (a[1] - cy) ** 2 };
}

/** Triangles (CCW index triples) of the Delaunay triangulation of `points`. Duplicate points must be removed first. */
export function delaunay(points: readonly Pt[]): Tri[] {
  const n = points.length;
  if (n < 3) return [];
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of points) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  const span = Math.max(x1 - x0, y1 - y0, 1) * 20;
  const mx = (x0 + x1) / 2;
  const my = (y0 + y1) / 2;
  const pts: Pt[] = [...points, [mx - span, my - span], [mx + span, my - span], [mx, my + span]];
  let tris: WorkTri[] = [circum(pts, [n, n + 1, n + 2])];
  for (let i = 0; i < n; i++) {
    const p = pts[i] as Pt;
    const bad: WorkTri[] = [];
    const keep: WorkTri[] = [];
    for (const t of tris) {
      if ((p[0] - t.cx) ** 2 + (p[1] - t.cy) ** 2 < t.r2 * (1 - 1e-12)) bad.push(t);
      else keep.push(t);
    }
    const edgeCount = new Map<string, { a: number; b: number; k: number }>();
    for (const t of bad) {
      for (let e = 0; e < 3; e++) {
        const a = t.v[e] as number;
        const b = t.v[(e + 1) % 3] as number;
        const key = a < b ? `${a}_${b}` : `${b}_${a}`;
        const cur = edgeCount.get(key);
        if (cur) cur.k++;
        else edgeCount.set(key, { a, b, k: 1 });
      }
    }
    for (const e of edgeCount.values()) {
      if (e.k !== 1) continue;
      let v: Tri = [e.a, e.b, i];
      const a = pts[v[0]] as Pt;
      const b = pts[v[1]] as Pt;
      const cross = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
      if (cross < 0) v = [e.b, e.a, i];
      keep.push(circum(pts, v));
    }
    tris = keep;
  }
  return tris.filter((t) => t.v[0] < n && t.v[1] < n && t.v[2] < n).map((t) => t.v);
}
