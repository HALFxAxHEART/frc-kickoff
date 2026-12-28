/**
 * 2D TOP view of a ball straightener: side wheels and walls turn a long ball that arrives at any angle.
 *
 * x = distance into the robot from the straightener entrance (inches), y = sideways from the middle
 * (+ = right side). The ball is an ellipse; angle 0 = nose-first (long axis along x), 90 = sideways.
 * This is an estimate in one flat plane: it ignores the ball rolling about its own long axis, wheel height,
 * and motors slowing down.
 */
import type { EllipsoidBall } from "./ball";
import { contactPush, seriesStiffness, type Body } from "./contact";
import { ellipseCircleContact, ellipseSegmentContact, shellInertiaPerMass, type Ellipse, type EllipseContact, type Vec } from "./ellipse";
import { getSurface, type RollerSurfaceId } from "./roller-intake";
import { DEG_TO_RAD, INCH_TO_M, LB_TO_KG } from "./units";

const G = 9.81;

export interface WheelSpot {
  x: number;
  y: number;
}

export interface WheelPair {
  left: WheelSpot;
  right: WheelSpot;
}

export interface StraightenerConfig {
  ball: EllipsoidBall;
  pairs: WheelPair[];
  wheelDiaIn: number;
  surface: RollerSurfaceId;
  /** wheel surface speed, ft/s */
  leftSpeedFtPerSec: number;
  rightSpeedFtPerSec: number;
  /** "in" = the wheel's inner face moves deeper into the robot */
  leftDir: "in" | "out";
  rightDir: "in" | "out";
  laneWidthIn: number;
  /** how far the entrance walls open out from straight, degrees */
  funnelDeg: number;
  feedFtPerSec: number;
  /** the rollers or floor behind the ball push it until its centre is this far in */
  feedReachIn: number;
  /** ESTIMATE: grip of whatever feeds the ball */
  feedMu: number;
  goal: "nose" | "side";
}

const FUNNEL_LENGTH_IN = 12;
/** ESTIMATE: a soft wheel gives by this fraction of its radius; past that the hub is solid and only the ball can give. */
export const WHEEL_GIVE_FRACTION = 0.5;

/** Wall segments, each with its normal pointing into the lane. Inches. */
export function straightenerWalls(cfg: StraightenerConfig, laneEndIn = 30): { p0: Vec; p1: Vec; nx: number; ny: number }[] {
  const half = cfg.laneWidthIn / 2;
  const a = cfg.funnelDeg * DEG_TO_RAD;
  const dx = FUNNEL_LENGTH_IN;
  const dy = FUNNEL_LENGTH_IN * Math.tan(a);
  return [1, -1].flatMap((side) => [
    { p0: { x: 0, y: side * half }, p1: { x: laneEndIn, y: side * half }, nx: 0, ny: -side },
    { p0: { x: -dx, y: side * (half + dy) }, p1: { x: 0, y: side * half }, nx: -Math.sin(a), ny: -side * Math.cos(a) },
  ]);
}

/** The ball is through once its centre is this far in. */
export function exitXIn(cfg: StraightenerConfig): number {
  return Math.max(0, ...cfg.pairs.flatMap((p) => [p.left.x, p.right.x])) + 2;
}

/** Degrees between the ball's long axis and the goal direction, 0..90. */
export function angleErrorDeg(angleRad: number, goal: "nose" | "side"): number {
  let d = ((angleRad / DEG_TO_RAD) % 180) + 180;
  d %= 180;
  const fromNose = Math.min(d, 180 - d);
  return goal === "nose" ? fromNose : 90 - fromNose;
}

export interface StraightContact {
  with: string;
  xIn: number;
  yIn: number;
  fx: number;
  fy: number;
}

export interface StraightFrame {
  t: number;
  xIn: number;
  yIn: number;
  angleRad: number;
  energyJ: number;
  contacts: StraightContact[];
}

export interface StraightResult {
  outcome: "through" | "jammed" | "rejected";
  timeS: number;
  /** angle from the goal at the end, degrees 0..90 */
  errorDeg: number;
  /** long axis angle at the end, degrees -90..90 */
  angleDeg: number;
  offsetIn: number;
  peakWheelForceN: number;
  peakSquishIn: number;
  frames: StraightFrame[];
}

export interface StraightOptions {
  dt?: number;
  maxTimeS?: number;
  frames?: boolean;
  start?: { xIn: number; yIn: number; angleDeg: number; vxInPerSec: number; vyInPerSec: number };
}

/** Where a ball entering at this angle starts: wholly outside the entrance, already moving at the feed speed. */
export function entryStart(cfg: StraightenerConfig, angleDeg: number, offsetIn: number): NonNullable<StraightOptions["start"]> {
  const a = angleDeg * DEG_TO_RAD;
  const reach = Math.hypot(cfg.ball.halfLengthIn * Math.cos(a), cfg.ball.halfWidthIn * Math.sin(a));
  return { xIn: -reach - 0.25, yIn: offsetIn, angleDeg, vxInPerSec: cfg.feedFtPerSec * 12, vyInPerSec: 0 };
}

export function simulateStraightener(cfg: StraightenerConfig, angleDeg: number, offsetIn: number, opts: StraightOptions = {}): StraightResult {
  const dt = opts.dt ?? 5e-5;
  const maxT = opts.maxTimeS ?? 5;
  const keep = opts.frames !== false;
  const start = opts.start ?? entryStart(cfg, angleDeg, offsetIn);
  const a = cfg.ball.halfLengthIn * INCH_TO_M;
  const b = cfg.ball.halfWidthIn * INCH_TO_M;
  const m = Math.max(cfg.ball.weightLb * LB_TO_KG, 0.02);
  const I = m * shellInertiaPerMass(a, b).across;
  const surface = getSurface(cfg.surface);
  const kWheel = seriesStiffness(surface.stiffnessNPerM, cfg.ball.stiffnessNPerM);
  const kWall = seriesStiffness(30000, cfg.ball.stiffnessNPerM);
  const R = (cfg.wheelDiaIn / 2) * INCH_TO_M;
  const wheels = cfg.pairs.flatMap((pair, i) =>
    ([["left", pair.left], ["right", pair.right]] as const).map(([side, p]) => {
      const speed = (side === "left" ? cfg.leftSpeedFtPerSec : cfg.rightSpeedFtPerSec) * 0.3048;
      const sign = (side === "left" ? cfg.leftDir : cfg.rightDir) === "in" ? 1 : -1;
      // the right wheel (y > 0) turns counter-clockwise to move its inner face deeper, the left one clockwise
      const omega = ((side === "right" ? 1 : -1) * sign * speed) / Math.max(R, 1e-4);
      return { id: `${side} ${i + 1}`, x: p.x * INCH_TO_M, y: p.y * INCH_TO_M, omega };
    }),
  );
  const walls = straightenerWalls(cfg).map((w) => ({
    p0: { x: w.p0.x * INCH_TO_M, y: w.p0.y * INCH_TO_M },
    p1: { x: w.p1.x * INCH_TO_M, y: w.p1.y * INCH_TO_M },
    nx: w.nx,
    ny: w.ny,
  }));
  const exit = exitXIn(cfg) * INCH_TO_M;
  const feedReach = cfg.feedReachIn * INCH_TO_M;
  const feed = cfg.feedFtPerSec * 0.3048;

  const body: Body = {
    x: start.xIn * INCH_TO_M,
    y: start.yIn * INCH_TO_M,
    angle: start.angleDeg * DEG_TO_RAD,
    vx: start.vxInPerSec * INCH_TO_M,
    vy: start.vyInPerSec * INCH_TO_M,
    w: 0,
  };
  const frames: StraightFrame[] = [];
  let nextFrame = 0;
  let progressX = body.x;
  let progressT = 0;
  let peakForce = 0;
  let peakSquish = 0;
  let outcome: StraightResult["outcome"] = "jammed";
  let t = 0;

  for (; t <= maxT; t += dt) {
    let fx = 0;
    let fy = 0;
    let torque = 0;
    let springJ = 0;
    const wantFrame = keep && t >= nextFrame;
    const contacts: StraightContact[] = [];
    const ell: Ellipse = { cx: body.x, cy: body.y, angle: body.angle, a, b };

    const apply = (who: string, hit: EllipseContact, k: number, mu: number, svx: number, svy: number, storedJ = 0.5 * k * hit.depth * hit.depth) => {
      springJ += storedJ;
      const push = contactPush(body, m, hit.px, hit.py, hit.nx, hit.ny, hit.depth, k, mu, svx, svy);
      if (!push) return null;
      fx += push.fx;
      fy += push.fy;
      torque += push.torque;
      if (wantFrame) contacts.push({ with: who, xIn: hit.px / INCH_TO_M, yIn: hit.py / INCH_TO_M, fx: push.fx, fy: push.fy });
      return push;
    };

    for (const w of wheels) {
      const hit = ellipseCircleContact(ell, w.x, w.y, R);
      if (!hit) continue;
      // surface speed at the wheel's rim (its full radius, even where it is squished), along the contact normal
      const svx = -w.omega * R * hit.ny;
      const svy = w.omega * R * hit.nx;
      // one stiffer spring once the rubber is used up
      const over = Math.max(0, hit.depth - R * WHEEL_GIVE_FRACTION);
      const k = kWheel + (cfg.ball.stiffnessNPerM * over) / hit.depth;
      const storedJ = 0.5 * kWheel * hit.depth * hit.depth + 0.5 * cfg.ball.stiffnessNPerM * over * over;
      const push = apply(w.id, hit, k, cfg.ball.gripMu * surface.mu, svx, svy, storedJ);
      if (!push) continue;
      peakForce = Math.max(peakForce, push.normalN);
      peakSquish = Math.max(peakSquish, hit.depth / INCH_TO_M);
    }
    for (const wall of walls) {
      const hit = ellipseSegmentContact(ell, wall.p0, wall.p1, wall.nx, wall.ny);
      if (hit) apply("wall", hit, kWall, 0.3, 0, 0);
    }

    // under the ball: the feed while it reaches, otherwise a plain floor plate dragging on it
    const feeding = body.x < feedReach && feed > 0;
    const vrx = body.vx - (feeding ? feed : 0);
    const vr = Math.hypot(vrx, body.vy);
    const drag = (feeding ? cfg.feedMu : cfg.ball.carpetMu) * m * G;
    const scale = drag / Math.max(vr, 0.03);
    fx -= scale * vrx;
    fy -= scale * body.vy;
    // twisting friction of the small flat spot the ball sits on
    torque -= drag * 0.5 * INCH_TO_M * Math.tanh(body.w / 0.5);

    if (wantFrame) {
      const energyJ = 0.5 * m * (body.vx ** 2 + body.vy ** 2) + 0.5 * I * body.w ** 2 + springJ;
      frames.push({ t, xIn: body.x / INCH_TO_M, yIn: body.y / INCH_TO_M, angleRad: body.angle, energyJ, contacts });
      nextFrame += 1 / 120;
    }

    body.vx += (fx / m) * dt;
    body.vy += (fy / m) * dt;
    body.w += (torque / I) * dt;
    body.x += body.vx * dt;
    body.y += body.vy * dt;
    body.angle += body.w * dt;

    if (body.x >= exit) {
      outcome = "through";
      break;
    }
    if (body.x < (start.xIn - 6) * INCH_TO_M) {
      outcome = "rejected";
      break;
    }
    if (body.x > progressX + 0.0127) {
      progressX = body.x;
      progressT = t;
    }
    if (t - progressT > 1) break;
  }

  let angle = ((body.angle / DEG_TO_RAD) % 180) + 180;
  angle %= 180;
  if (angle > 90) angle -= 180;
  return {
    outcome,
    timeS: Math.min(t, maxT),
    errorDeg: angleErrorDeg(body.angle, cfg.goal),
    angleDeg: angle,
    offsetIn: body.y / INCH_TO_M,
    peakWheelForceN: peakForce,
    peakSquishIn: peakSquish,
    frames,
  };
}

/** True when both sides are mirror images in place and speed, so only one half of the entry angles needs testing. */
export function isMirrored(cfg: StraightenerConfig): boolean {
  return (
    cfg.leftSpeedFtPerSec === cfg.rightSpeedFtPerSec &&
    cfg.leftDir === cfg.rightDir &&
    cfg.pairs.every((p) => Math.abs(p.left.x - p.right.x) < 1e-6 && Math.abs(p.left.y + p.right.y) < 1e-6)
  );
}

/** The entry grid for the test sweep. A mirrored machine only needs 0 to 90 degrees. */
export function sweepGrid(cfg: StraightenerConfig): { angles: number[]; offsets: number[] } {
  const angles = isMirrored(cfg) ? [0, 10, 20, 30, 40, 50, 60, 70, 80, 90] : [0, 15, 30, 45, 60, 75, 90, 105, 120, 135, 150, 165];
  return { angles, offsets: [-4, -3, -2, -1, 0, 1, 2, 3, 4] };
}
