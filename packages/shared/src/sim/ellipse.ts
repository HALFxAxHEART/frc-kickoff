/**
 * 2D ellipse geometry and contact, for game pieces that are not round (a prolate ball seen nose-first).
 * Any length unit works; angles are radians, counter-clockwise, and `a` is the half-axis along the body's own x.
 */

export interface Ellipse {
  cx: number;
  cy: number;
  angle: number;
  a: number;
  b: number;
}

export interface Vec {
  x: number;
  y: number;
}

export interface EllipseContact {
  /** overlap, > 0 */
  depth: number;
  /** touching point on the ellipse */
  px: number;
  py: number;
  /** unit normal pushing INTO the ellipse (the direction the ellipse gets pushed) */
  nx: number;
  ny: number;
}

/** Bisection for the point-to-ellipse distance equation (D. Eberly, "Distance from a point to an ellipse"). */
function root(r0: number, z0: number, z1: number, g: number): number {
  const n0 = r0 * z0;
  let s0 = z1 - 1;
  let s1 = g < 0 ? 0 : Math.hypot(n0, z1) - 1;
  let s = 0;
  for (let i = 0; i < 64; i++) {
    s = (s0 + s1) / 2;
    if (s === s0 || s === s1) break;
    const u = n0 / (s + r0);
    const v = z1 / (s + 1);
    const h = u * u + v * v - 1;
    if (h > 1e-12) s0 = s;
    else if (h < -1e-12) s1 = s;
    else break;
  }
  return s;
}

/** Closest point for e0 >= e1 with the query point in the first quadrant. */
function closestQuadrant(e0: number, e1: number, y0: number, y1: number): Vec {
  if (y1 > 0) {
    if (y0 > 0) {
      const z0 = y0 / e0;
      const z1 = y1 / e1;
      const g = z0 * z0 + z1 * z1 - 1;
      if (g === 0) return { x: y0, y: y1 };
      const r0 = (e0 / e1) ** 2;
      const s = root(r0, z0, z1, g);
      return { x: (r0 * y0) / (s + r0), y: y1 / (s + 1) };
    }
    return { x: 0, y: e1 };
  }
  const num = e0 * y0;
  const den = e0 * e0 - e1 * e1;
  if (num < den) {
    const t = num / den;
    return { x: e0 * t, y: e1 * Math.sqrt(1 - t * t) };
  }
  return { x: e0, y: 0 };
}

/** Closest point on the ellipse outline (body frame) to the point (px, py) in the body frame. */
export function closestOnEllipse(a: number, b: number, px: number, py: number): Vec {
  const sx = px < 0 ? -1 : 1;
  const sy = py < 0 ? -1 : 1;
  const x = Math.abs(px);
  const y = Math.abs(py);
  if (a >= b) {
    const q = closestQuadrant(a, b, x, y);
    return { x: q.x * sx, y: q.y * sy };
  }
  const q = closestQuadrant(b, a, y, x);
  return { x: q.y * sx, y: q.x * sy };
}

/** The point of the ellipse furthest along the world direction (dx, dy). */
export function ellipseSupport(e: Ellipse, dx: number, dy: number): Vec {
  const c = Math.cos(e.angle);
  const s = Math.sin(e.angle);
  const lx = dx * c + dy * s;
  const ly = -dx * s + dy * c;
  const h = Math.hypot(e.a * lx, e.b * ly) || 1;
  const x = (e.a * e.a * lx) / h;
  const y = (e.b * e.b * ly) / h;
  return { x: e.cx + x * c - y * s, y: e.cy + x * s + y * c };
}

/** Ellipse against a circle (radius 0 = a single point such as a wall end). null when they do not touch. */
export function ellipseCircleContact(e: Ellipse, x: number, y: number, r: number): EllipseContact | null {
  const dx = x - e.cx;
  const dy = y - e.cy;
  const reach = Math.max(e.a, e.b) + r;
  if (dx * dx + dy * dy >= reach * reach) return null;
  const c = Math.cos(e.angle);
  const s = Math.sin(e.angle);
  const lx = dx * c + dy * s;
  const ly = -dx * s + dy * c;
  const q = closestOnEllipse(e.a, e.b, lx, ly);
  const inside = (lx / e.a) ** 2 + (ly / e.b) ** 2 < 1;
  const dist = Math.hypot(lx - q.x, ly - q.y) * (inside ? -1 : 1);
  const depth = r - dist;
  if (depth <= 0) return null;
  // outward normal of the ellipse at q, turned back into world axes
  let ox = q.x / (e.a * e.a);
  let oy = q.y / (e.b * e.b);
  const len = Math.hypot(ox, oy) || 1;
  ox /= len;
  oy /= len;
  return { depth, px: e.cx + q.x * c - q.y * s, py: e.cy + q.x * s + q.y * c, nx: -(ox * c - oy * s), ny: -(ox * s + oy * c) };
}

/** A one-sided straight wall from p0 to p1; (nx, ny) is the unit normal on the free side. The two ends are solid points. */
export function ellipseSegmentContact(e: Ellipse, p0: Vec, p1: Vec, nx: number, ny: number): EllipseContact | null {
  const tx = p1.x - p0.x;
  const ty = p1.y - p0.y;
  const len2 = tx * tx + ty * ty;
  if (len2 === 0) return ellipseCircleContact(e, p0.x, p0.y, 0);
  const s = ellipseSupport(e, -nx, -ny);
  const t = ((s.x - p0.x) * tx + (s.y - p0.y) * ty) / len2;
  if (t >= 0 && t <= 1) {
    const depth = (p0.x - s.x) * nx + (p0.y - s.y) * ny;
    const centreSide = (e.cx - p0.x) * nx + (e.cy - p0.y) * ny;
    return depth > 0 && centreSide > 0 ? { depth, px: s.x, py: s.y, nx, ny } : null;
  }
  const end = t < 0 ? p0 : p1;
  return ellipseCircleContact(e, end.x, end.y, 0);
}

export interface Box {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/** Ellipse against an axis-aligned solid box (bumper, plate). */
export function ellipseBoxContact(e: Ellipse, box: Box): EllipseContact | null {
  const faces = [
    { nx: 1, ny: 0, at: box.x1 },
    { nx: -1, ny: 0, at: box.x0 },
    { nx: 0, ny: 1, at: box.y1 },
    { nx: 0, ny: -1, at: box.y0 },
  ];
  let best: EllipseContact | null = null;
  for (const f of faces) {
    const horizontal = f.ny !== 0;
    const centre = horizontal ? (e.cy - f.at) * f.ny : (e.cx - f.at) * f.nx;
    if (centre <= 0) continue;
    const s = ellipseSupport(e, -f.nx, -f.ny);
    if (s.x < box.x0 - 1e-12 || s.x > box.x1 + 1e-12 || s.y < box.y0 - 1e-12 || s.y > box.y1 + 1e-12) continue;
    const depth = horizontal ? (f.at - s.y) * f.ny : (f.at - s.x) * f.nx;
    if (depth > 0 && (best === null || depth < best.depth)) best = { depth, px: s.x, py: s.y, nx: f.nx, ny: f.ny };
  }
  if (best) return best;
  for (const [x, y] of [
    [box.x0, box.y0],
    [box.x1, box.y0],
    [box.x1, box.y1],
    [box.x0, box.y1],
  ] as const) {
    const hit = ellipseCircleContact(e, x, y, 0);
    if (hit && (best === null || hit.depth > best.depth)) best = hit;
  }
  return best;
}

/**
 * Moment of inertia of a thin hollow shell shaped like an ellipsoid of revolution (half length A, half diameter B),
 * per unit mass. `long` = spinning about its own long axis, `across` = tumbling end over end.
 */
export function shellInertiaPerMass(halfLength: number, halfWidth: number, steps = 400): { long: number; across: number } {
  let area = 0;
  let long = 0;
  let across = 0;
  for (let i = 0; i < steps; i++) {
    const t = ((i + 0.5) / steps) * Math.PI;
    const x = halfLength * Math.cos(t);
    const rho = halfWidth * Math.sin(t);
    const dA = rho * Math.hypot(halfLength * Math.sin(t), halfWidth * Math.cos(t));
    area += dA;
    long += rho * rho * dA;
    across += (x * x + (rho * rho) / 2) * dA;
  }
  return { long: long / area, across: across / area };
}
