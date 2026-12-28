/** Spring + damper contact with smoothed friction, shared by the ellipse simulators. SI units. */

export interface Body {
  x: number;
  y: number;
  angle: number;
  vx: number;
  vy: number;
  w: number;
}

export interface Push {
  /** force on the body */
  fx: number;
  fy: number;
  /** torque about the body's centre */
  torque: number;
  normalN: number;
}

/** m/s: smooths friction around zero slip so the integration stays stable */
const V_EPS = 0.05;

/**
 * The force on `body` from one contact. (px, py) = touching point, (nx, ny) = unit normal into the body,
 * (svx, svy) = velocity of the other surface at that point. Returns null when nothing pushes.
 */
export function contactPush(
  body: Body,
  mass: number,
  px: number,
  py: number,
  nx: number,
  ny: number,
  depth: number,
  k: number,
  mu: number,
  svx = 0,
  svy = 0,
): Push | null {
  const rx = px - body.x;
  const ry = py - body.y;
  const pvx = body.vx - body.w * ry;
  const pvy = body.vy + body.w * rx;
  const c = 2 * 0.4 * Math.sqrt(k * mass);
  const depthRate = -((pvx - svx) * nx + (pvy - svy) * ny);
  const N = Math.max(0, k * depth + c * depthRate);
  if (N <= 0) return null;
  const tx = -ny;
  const ty = nx;
  const vt = (pvx - svx) * tx + (pvy - svy) * ty;
  const ft = -mu * N * Math.tanh(vt / V_EPS);
  const fx = N * nx + ft * tx;
  const fy = N * ny + ft * ty;
  return { fx, fy, torque: rx * fy - ry * fx, normalN: N };
}

/** Two springs in series (the surface and the piece both squish). */
export const seriesStiffness = (a: number, b: number): number => 1 / (1 / a + 1 / b);
