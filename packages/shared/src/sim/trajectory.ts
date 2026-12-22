import { GRAVITY } from "./drivetrain";

const AIR_DENSITY = 1.225; // kg/m^3 at sea level, 15 C

export type TargetKind = "horizontal" | "vertical";

export interface TrajectoryInput {
  launchSpeedMPerSec: number;
  launchAngleDeg: number;
  releaseHeightM: number;
  /** Horizontal distance from the release point to the centre of the target opening (m). */
  targetDistanceM: number;
  /** Height of the target opening centre (m). */
  targetHeightM: number;
  /** "horizontal" = a hoop the piece drops into from above. "vertical" = an opening in a wall the piece flies through. */
  targetKind: TargetKind;
  /** Opening size: hoop diameter (horizontal) or opening height (vertical), m. */
  openingM: number;
  pieceDiameterM: number;
  dragOn: boolean;
  dragCoeff: number;
  pieceMassKg: number;
}

export interface TrajectoryPoint {
  x: number;
  y: number;
  t: number;
}

export interface TargetCrossing {
  /** Where the flight crosses the target plane. */
  x: number;
  y: number;
  t: number;
  /** Descent angle below horizontal at the crossing, degrees (positive = coming down). */
  entryAngleDeg: number;
}

export interface TrajectoryResult {
  path: TrajectoryPoint[];
  crossing: TargetCrossing | null;
  scores: boolean;
  /** How far off-centre the piece is at the target plane (m). Positive = high / long. Null if no crossing. */
  missM: number | null;
  apexHeightM: number;
  flightTimeS: number | null;
}

interface State {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

function accel(s: State, input: TrajectoryInput): { ax: number; ay: number } {
  if (!input.dragOn) return { ax: 0, ay: -GRAVITY };
  const area = (Math.PI * input.pieceDiameterM ** 2) / 4;
  const k = (0.5 * AIR_DENSITY * input.dragCoeff * area) / Math.max(input.pieceMassKg, 1e-6);
  const speed = Math.hypot(s.vx, s.vy);
  return { ax: -k * speed * s.vx, ay: -GRAVITY - k * speed * s.vy };
}

function rk4(s: State, dt: number, input: TrajectoryInput): State {
  const f = (st: State) => {
    const a = accel(st, input);
    return { dx: st.vx, dy: st.vy, dvx: a.ax, dvy: a.ay };
  };
  const add = (st: State, d: ReturnType<typeof f>, h: number): State => ({ x: st.x + d.dx * h, y: st.y + d.dy * h, vx: st.vx + d.dvx * h, vy: st.vy + d.dvy * h });
  const k1 = f(s);
  const k2 = f(add(s, k1, dt / 2));
  const k3 = f(add(s, k2, dt / 2));
  const k4 = f(add(s, k3, dt));
  return {
    x: s.x + (dt / 6) * (k1.dx + 2 * k2.dx + 2 * k3.dx + k4.dx),
    y: s.y + (dt / 6) * (k1.dy + 2 * k2.dy + 2 * k3.dy + k4.dy),
    vx: s.vx + (dt / 6) * (k1.dvx + 2 * k2.dvx + 2 * k3.dvx + k4.dvx),
    vy: s.vy + (dt / 6) * (k1.dvy + 2 * k2.dvy + 2 * k3.dvy + k4.dvy),
  };
}

/**
 * Flies one piece. Closed-form parabola when drag is off; RK4 with quadratic drag when on
 * (drag force = 0.5 * rho * Cd * A * v^2, no spin / Magnus effect).
 * Stops when the piece passes the target plane, hits the floor, or flies 10 s.
 */
export function flyPiece(input: TrajectoryInput): TrajectoryResult {
  const a = (input.launchAngleDeg * Math.PI) / 180;
  const vx0 = input.launchSpeedMPerSec * Math.cos(a);
  const vy0 = input.launchSpeedMPerSec * Math.sin(a);
  const path: TrajectoryPoint[] = [{ x: 0, y: input.releaseHeightM, t: 0 }];
  let apex = input.releaseHeightM;
  let crossing: TargetCrossing | null = null;

  if (vx0 <= 1e-9) {
    return { path, crossing: null, scores: false, missM: null, apexHeightM: apex, flightTimeS: null };
  }

  const dt = 0.002;
  const planeX = input.targetDistanceM;
  let s: State = { x: 0, y: input.releaseHeightM, vx: vx0, vy: vy0 };
  let t = 0;
  let yAtHoopCross: { x: number; t: number; vy: number; vx: number } | null = null;
  while (t < 10) {
    let next: State;
    if (input.dragOn) next = rk4(s, dt, input);
    else {
      next = { x: s.x + s.vx * dt, y: s.y + s.vy * dt - 0.5 * GRAVITY * dt * dt, vx: s.vx, vy: s.vy - GRAVITY * dt };
    }
    const tNext = t + dt;
    if (input.targetKind === "vertical" && crossing === null && s.x < planeX && next.x >= planeX) {
      const f = (planeX - s.x) / (next.x - s.x);
      const yc = s.y + f * (next.y - s.y);
      const vy = s.vy + f * (next.vy - s.vy);
      const vx = s.vx + f * (next.vx - s.vx);
      crossing = { x: planeX, y: yc, t: t + f * dt, entryAngleDeg: (Math.atan2(-vy, vx) * 180) / Math.PI };
    }
    if (input.targetKind === "horizontal" && crossing === null && s.y > input.targetHeightM && next.y <= input.targetHeightM && s.vy < 0) {
      const f = (s.y - input.targetHeightM) / (s.y - next.y);
      const xc = s.x + f * (next.x - s.x);
      const vy = s.vy + f * (next.vy - s.vy);
      const vx = s.vx + f * (next.vx - s.vx);
      yAtHoopCross = { x: xc, t: t + f * dt, vy, vx };
      crossing = { x: xc, y: input.targetHeightM, t: t + f * dt, entryAngleDeg: (Math.atan2(-vy, vx) * 180) / Math.PI };
    }
    t = tNext;
    s = next;
    apex = Math.max(apex, s.y);
    const last = path[path.length - 1];
    if (!last || t - last.t >= 0.01) path.push({ x: s.x, y: s.y, t });
    if (s.y <= 0) break;
    if (crossing !== null && s.x > planeX + 0.6 && input.targetKind === "vertical") break;
    if (yAtHoopCross && s.y < input.targetHeightM - 0.3) break;
    if (s.x > planeX + 4) break;
  }

  let scores = false;
  let miss: number | null = null;
  if (crossing) {
    const slack = Math.max(0, input.openingM / 2 - input.pieceDiameterM / 2);
    if (input.targetKind === "vertical") {
      miss = crossing.y - input.targetHeightM;
      scores = Math.abs(miss) <= slack;
    } else {
      miss = crossing.x - input.targetDistanceM;
      scores = Math.abs(miss) <= slack;
    }
  }
  return { path, crossing, scores, missM: miss, apexHeightM: apex, flightTimeS: crossing ? crossing.t : null };
}

export interface ScoringWindow {
  /** Contiguous angle range (deg) that scores at the entered speed, null if none. */
  angleMinDeg: number | null;
  angleMaxDeg: number | null;
  /** Contiguous speed range (m/s) that scores at the entered angle, null if none. */
  speedMinMPerSec: number | null;
  speedMaxMPerSec: number | null;
  /** All separate scoring angle bands at the entered speed (low arc / high arc). */
  angleBands: { minDeg: number; maxDeg: number }[];
}

function bandsOf(values: number[], ok: boolean[]): { min: number; max: number }[] {
  const out: { min: number; max: number }[] = [];
  let start: number | null = null;
  let prev = 0;
  values.forEach((v, i) => {
    if (ok[i]) {
      if (start === null) start = v;
      prev = v;
    } else if (start !== null) {
      out.push({ min: start, max: prev });
      start = null;
    }
  });
  if (start !== null) out.push({ min: start, max: prev });
  return out;
}

/**
 * Scans angle at the entered speed (0.1 degree steps up to 85) and speed at the entered angle
 * (0.25% steps from 50% to 150% of the entered speed) and reports which values still score.
 * The band that contains (or is nearest to) the entered value is the main window.
 */
export function scoringWindow(input: TrajectoryInput): ScoringWindow {
  const angleStep = 0.1;
  const angles: number[] = [];
  for (let a = 5; a <= 85.0001; a += angleStep) angles.push(Math.round(a * 10) / 10);
  const angleOk = angles.map((a) => flyPiece({ ...input, launchAngleDeg: a }).scores);
  const aBands = bandsOf(angles, angleOk);
  const nearest = (bands: { min: number; max: number }[], v: number) =>
    bands.length === 0 ? null : bands.reduce((best, b) => (distTo(b, v) < distTo(best, v) ? b : best));
  const mainAngle = nearest(aBands, input.launchAngleDeg);

  const speeds: number[] = [];
  for (let k = 0.5; k <= 1.5001; k += 0.0025) speeds.push(input.launchSpeedMPerSec * k);
  const speedOk = speeds.map((v) => flyPiece({ ...input, launchSpeedMPerSec: v }).scores);
  const sBands = bandsOf(speeds, speedOk);
  const mainSpeed = nearest(sBands, input.launchSpeedMPerSec);

  return {
    angleMinDeg: mainAngle?.min ?? null,
    angleMaxDeg: mainAngle?.max ?? null,
    speedMinMPerSec: mainSpeed?.min ?? null,
    speedMaxMPerSec: mainSpeed?.max ?? null,
    angleBands: aBands.map((b) => ({ minDeg: b.min, maxDeg: b.max })),
  };
}

function distTo(b: { min: number; max: number }, v: number): number {
  if (v < b.min) return b.min - v;
  if (v > b.max) return v - b.max;
  return 0;
}

/**
 * Surface speed of a flywheel rim (m/s). The ball leaves slower than this: with one wheel pushing a ball
 * against a fixed hood and no slip the ball centre moves at half the rim speed; with two wheels spinning
 * the same way at the same speed it approaches the rim speed. Real shooters slip and compress the piece, so measure.
 */
export function rimSpeedMPerSec(rpm: number, wheelDiameterM: number): number {
  return ((rpm * 2 * Math.PI) / 60) * (wheelDiameterM / 2);
}

export function rpmForRimSpeed(speedMPerSec: number, wheelDiameterM: number): number {
  return (speedMPerSec / (wheelDiameterM / 2)) * (60 / (2 * Math.PI));
}
