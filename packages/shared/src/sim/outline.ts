/**
 * 2D outlines of game pieces and their contacts. An outline is an ellipse (balls, footballs) or a rounded convex polygon (pipes seen
 * side-on, discs, boxes, cones). Any length unit works. Body frame: +x is the way the piece travels, counter-clockwise points.
 */
import { ellipseBoxContact, ellipseCircleContact, ellipseSegmentContact, ellipseSupport, type Box, type EllipseContact, type Vec } from "./ellipse";

/** `pts` is the core polygon; the real edge is `corner` further out, which rounds the corners. */
export type Outline = { kind: "ellipse"; a: number; b: number } | { kind: "poly"; pts: Vec[]; corner: number };
export interface Placed {
  cx: number;
  cy: number;
  angle: number;
}

/** A rounded rectangle with outside half sizes hx and hy. */
export function boxOutline(hx: number, hy: number, corner = 0): Outline {
  const r = Math.min(corner, hx * 0.98, hy * 0.98);
  const x = hx - r;
  const y = hy - r;
  return { kind: "poly", corner: r, pts: [{ x: -x, y: -y }, { x, y: -y }, { x, y }, { x: -x, y }] };
}

export const scaleOutline = (o: Outline, k: number): Outline =>
  o.kind === "ellipse" ? { kind: "ellipse", a: o.a * k, b: o.b * k } : { kind: "poly", corner: o.corner * k, pts: o.pts.map((p) => ({ x: p.x * k, y: p.y * k })) };

const turn = (v: Vec, angle: number): Vec => {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { x: v.x * c - v.y * s, y: v.x * s + v.y * c };
};

/** The point of the outline furthest along the world direction (dx, dy). */
export function outlineSupport(o: Outline, at: Placed, dx: number, dy: number): Vec {
  if (o.kind === "ellipse") return ellipseSupport({ ...at, a: o.a, b: o.b }, dx, dy);
  const d = turn({ x: dx, y: dy }, -at.angle);
  const len = Math.hypot(d.x, d.y) || 1;
  let best = o.pts[0]!;
  for (const p of o.pts) if (p.x * d.x + p.y * d.y > best.x * d.x + best.y * d.y) best = p;
  const w = turn({ x: best.x + (d.x / len) * o.corner, y: best.y + (d.y / len) * o.corner }, at.angle);
  return { x: at.cx + w.x, y: at.cy + w.y };
}

/** Half extents of the outline at this angle: how far it reaches left/right and down/up from its centre. */
export function outlineExtent(o: Outline, angle: number): { left: number; right: number; down: number; up: number } {
  const at = { cx: 0, cy: 0, angle };
  return { left: -outlineSupport(o, at, -1, 0).x, right: outlineSupport(o, at, 1, 0).x, down: -outlineSupport(o, at, 0, -1).y, up: outlineSupport(o, at, 0, 1).y };
}

export const outlineRadius = (o: Outline): number => (o.kind === "ellipse" ? Math.max(o.a, o.b) : Math.max(...o.pts.map((p) => Math.hypot(p.x, p.y))) + o.corner);

/** Signed distance from a body-frame point to the core polygon (negative inside), with the outward direction and the nearest core point. */
function polyDistance(pts: Vec[], p: Vec): { dist: number; n: Vec; q: Vec } {
  let inside = true;
  let face = { dist: -Infinity, n: { x: 1, y: 0 }, q: p };
  let near = { dist: Infinity, n: { x: 1, y: 0 }, q: p };
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const len = Math.hypot(ex, ey);
    if (len < 1e-12) continue;
    const n = { x: ey / len, y: -ex / len };
    const out = (p.x - a.x) * n.x + (p.y - a.y) * n.y;
    if (out > 0) inside = false;
    if (out > face.dist) face = { dist: out, n, q: { x: p.x - n.x * out, y: p.y - n.y * out } };
    const t = Math.min(1, Math.max(0, ((p.x - a.x) * ex + (p.y - a.y) * ey) / (len * len)));
    const q = { x: a.x + ex * t, y: a.y + ey * t };
    const dist = Math.hypot(p.x - q.x, p.y - q.y);
    if (dist < near.dist) near = { dist, n: dist > 1e-9 ? { x: (p.x - q.x) / dist, y: (p.y - q.y) / dist } : n, q };
  }
  return inside ? face : near;
}

/** Outline against a circle (radius 0 = a point such as a plate end). null when they do not touch. */
export function outlineCircleContact(o: Outline, at: Placed, x: number, y: number, r: number): EllipseContact | null {
  if (o.kind === "ellipse") return ellipseCircleContact({ ...at, a: o.a, b: o.b }, x, y, r);
  const reach = outlineRadius(o) + r;
  if ((x - at.cx) ** 2 + (y - at.cy) ** 2 >= reach * reach) return null;
  const hit = polyDistance(o.pts, turn({ x: x - at.cx, y: y - at.cy }, -at.angle));
  const depth = r - (hit.dist - o.corner);
  if (depth <= 0) return null;
  const p = turn({ x: hit.q.x + hit.n.x * o.corner, y: hit.q.y + hit.n.y * o.corner }, at.angle);
  const n = turn(hit.n, at.angle);
  return { depth, px: at.cx + p.x, py: at.cy + p.y, nx: -n.x, ny: -n.y };
}

/** The outline's corners in the world, pushed out by the corner radius along (dx, dy). */
const corners = (o: Extract<Outline, { kind: "poly" }>, at: Placed, dx: number, dy: number): Vec[] =>
  o.pts.map((p) => {
    const w = turn(p, at.angle);
    return { x: at.cx + w.x + dx * o.corner, y: at.cy + w.y + dy * o.corner };
  });

/** A flat face can rest on two corners at once, so this returns every touching corner, deepest first. (nx, ny) is the wall's free side. */
export function outlineSegmentContacts(o: Outline, at: Placed, p0: Vec, p1: Vec, nx: number, ny: number): EllipseContact[] {
  if (o.kind === "ellipse") {
    const hit = ellipseSegmentContact({ ...at, a: o.a, b: o.b }, p0, p1, nx, ny);
    return hit ? [hit] : [];
  }
  const tx = p1.x - p0.x;
  const ty = p1.y - p0.y;
  const len2 = tx * tx + ty * ty;
  const out: EllipseContact[] = [];
  if (len2 > 0 && (at.cx - p0.x) * nx + (at.cy - p0.y) * ny > 0) {
    for (const c of corners(o, at, -nx, -ny)) {
      const t = ((c.x - p0.x) * tx + (c.y - p0.y) * ty) / len2;
      const depth = (p0.x - c.x) * nx + (p0.y - c.y) * ny;
      if (t >= 0 && t <= 1 && depth > 0) out.push({ depth, px: c.x, py: c.y, nx, ny });
    }
  }
  if (out.length === 0) for (const end of [p0, p1]) {
    const hit = outlineCircleContact(o, at, end.x, end.y, 0);
    if (hit) out.push(hit);
  }
  return out.sort((a, b) => b.depth - a.depth).slice(0, 2);
}

/** Outline against an axis-aligned solid box (bumper, ramp plate): corners of the piece in the box, and corners of the box in the piece. */
export function outlineBoxContacts(o: Outline, at: Placed, box: Box): EllipseContact[] {
  if (o.kind === "ellipse") {
    const hit = ellipseBoxContact({ ...at, a: o.a, b: o.b }, box);
    return hit ? [hit] : [];
  }
  const e = outlineExtent(o, at.angle);
  if (at.cx - e.left >= box.x1 || at.cx + e.right <= box.x0 || at.cy - e.down >= box.y1 || at.cy + e.up <= box.y0) return [];
  // the face the piece came through: the one its outline reaches past the least
  const faces = [
    { nx: 1, ny: 0, over: box.x1 - (at.cx - e.left) },
    { nx: -1, ny: 0, over: at.cx + e.right - box.x0 },
    { nx: 0, ny: 1, over: box.y1 - (at.cy - e.down) },
    { nx: 0, ny: -1, over: at.cy + e.up - box.y0 },
  ].sort((a, b) => a.over - b.over);
  const f = faces[0]!;
  const out: EllipseContact[] = [];
  for (const c of corners(o, at, -f.nx, -f.ny)) {
    if (c.x < box.x0 || c.x > box.x1 || c.y < box.y0 || c.y > box.y1) continue;
    const depth = f.nx > 0 ? box.x1 - c.x : f.nx < 0 ? c.x - box.x0 : f.ny > 0 ? box.y1 - c.y : c.y - box.y0;
    if (depth > 0) out.push({ depth, px: c.x, py: c.y, nx: f.nx, ny: f.ny });
  }
  for (const [x, y] of [[box.x0, box.y0], [box.x1, box.y0], [box.x1, box.y1], [box.x0, box.y1]] as const) {
    const hit = outlineCircleContact(o, at, x, y, 0);
    if (hit) out.push(hit);
  }
  return out.sort((a, b) => b.depth - a.depth).slice(0, 2);
}

/** Outline points for drawing, body frame, counter-clockwise. */
export function outlinePoints(o: Outline, perCorner = 6): Vec[] {
  if (o.kind === "ellipse") return Array.from({ length: 48 }, (_, i) => ({ x: o.a * Math.cos((i * Math.PI) / 24), y: o.b * Math.sin((i * Math.PI) / 24) }));
  const n = o.pts.length;
  return o.pts.flatMap((p, i) => {
    const a = o.pts[(i + n - 1) % n]!;
    const b = o.pts[(i + 1) % n]!;
    const a0 = Math.atan2(-(p.x - a.x), p.y - a.y);
    let a1 = Math.atan2(-(b.x - p.x), b.y - p.y);
    if (a1 < a0) a1 += 2 * Math.PI;
    return o.corner <= 0 ? [p] : Array.from({ length: perCorner + 1 }, (_, k) => ({ x: p.x + o.corner * Math.cos(a0 + ((a1 - a0) * k) / perCorner), y: p.y + o.corner * Math.sin(a0 + ((a1 - a0) * k) / perCorner) }));
  });
}

/** Moment of inertia per unit mass about the centre, for a solid outline (length unit squared). */
export function outlineInertia(o: Outline): number {
  if (o.kind === "ellipse") return (o.a * o.a + o.b * o.b) / 4;
  const pts = outlinePoints(o, 4);
  let area = 0;
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    const q = pts[(i + 1) % pts.length]!;
    const k = p.x * q.y - q.x * p.y;
    area += k / 2;
    sum += (k * (p.x * p.x + p.x * q.x + q.x * q.x + p.y * p.y + p.y * q.y + q.y * q.y)) / 12;
  }
  return sum / area;
}
