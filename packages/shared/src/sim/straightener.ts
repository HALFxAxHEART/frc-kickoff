/**
 * 2D TOP view of a straightener: side wheels and walls turn a game piece that arrives at any angle.
 *
 * x = distance into the robot from the straightener entrance (inches), y = sideways from the middle
 * (+ = right side). The piece is its top-view outline; angle 0 = long way first (a cone: tip first).
 * This is an estimate in one flat plane: it ignores the piece tipping or rolling over, wheel height,
 * and motors slowing down.
 */
import { depthShares, pieceInertiaPerMass, pieceMassKg, stableDt } from "./ball";
import { contactPush, seriesStiffness, type Body } from "./contact";
import type { EllipseContact, Vec } from "./ellipse";
import { pieceLies, type GamePiece } from "./game-pieces";
import { outlineCircleContact, outlineExtent, outlineRadius, outlineSegmentContacts, scaleOutline, type Outline, type Placed } from "./outline";
import { getSurface, type RollerSurfaceId } from "./roller-intake";
import { DEG_TO_RAD, INCH_TO_M } from "./units";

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
  piece: GamePiece;
  /** one of straightLies(piece)[].id */
  lie: string;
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
  /** the rollers or floor behind the piece push it until its centre is this far in */
  feedReachIn: number;
  /** ESTIMATE: grip of whatever feeds the piece */
  feedMu: number;
  goal: StraightGoal;
}

const FUNNEL_LENGTH_IN = 12;

/** nose = long way first (cone: tip first), tail = base first (cones only), side = sideways. */
export type StraightGoal = "nose" | "side" | "tail";

/** The resting ways that look different from above. Turning a piece round on the floor is what the entry angle does. */
const STRAIGHT_LIES: Record<GamePiece["kind"], [id: string, label: string][]> = {
  ball: [["ball", "Any way (round)"]],
  football: [["nose", "Lying down"]],
  tube: [["end", "Lying down"], ["standing", "Standing up"]],
  disc: [["flat", "Lying flat"], ["rolling", "On edge"]],
  box: [["flat", "Sitting flat"], ["end", "Standing on its end"]],
  cone: [["tip", "Lying down"], ["standing", "Standing up"]],
};

export interface StraightShape {
  id: string;
  label: string;
  /** top view in inches, long way along +x */
  outline: Outline;
  /** degrees after which it looks the same again: 90, 180 or 360. 0 = round, so its angle means nothing. */
  period: 0 | 90 | 180 | 360;
}

const quarterTurn = (o: Outline): Outline => (o.kind === "ellipse" ? { kind: "ellipse", a: o.b, b: o.a } : { kind: "poly", corner: o.corner, pts: o.pts.map((p) => ({ x: p.y, y: -p.x })) });

/** Every resting way of this piece, as the straightener sees it. */
export function straightLies(piece: GamePiece): StraightShape[] {
  const all = pieceLies(piece);
  return STRAIGHT_LIES[piece.kind].flatMap(([id, label]) => {
    const lie = all.find((q) => q.id === id);
    if (!lie) return [];
    const cone = piece.kind === "cone" && id === "tip";
    const e = outlineExtent(lie.top, 0);
    const outline = !cone && e.up > e.right + 1e-6 ? quarterTurn(lie.top) : lie.top;
    const period = lie.roundTop ? 0 : cone ? 360 : Math.abs(e.up - e.right) < 1e-6 ? 90 : 180;
    return [{ id, label, outline, period }];
  });
}

export function straightShape(piece: GamePiece, lie: string): StraightShape {
  const all = straightLies(piece);
  return all.find((q) => q.id === lie) ?? all[0]!;
}
/** ESTIMATE: a soft wheel gives by this fraction of its radius; past that the hub is solid and only the piece can give. */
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

/** The piece is through once its centre is this far in. */
export function exitXIn(cfg: StraightenerConfig): number {
  return Math.max(0, ...cfg.pairs.flatMap((p) => [p.left.x, p.right.x])) + 2;
}

const mod = (v: number, by: number) => ((v % by) + by) % by;

/** Degrees between how the piece points and the goal, smallest way round. `period` = after how many degrees it repeats. */
export function angleErrorDeg(angleRad: number, goal: StraightGoal, period: number = 180): number {
  const deg = angleRad / DEG_TO_RAD;
  if (period === 0) return 0;
  if (period === 90) return Math.min(mod(deg, 90), 90 - mod(deg, 90));
  if (period === 360) {
    const fromNose = Math.min(mod(deg, 360), 360 - mod(deg, 360));
    return goal === "nose" ? fromNose : goal === "tail" ? 180 - fromNose : Math.abs(fromNose - 90);
  }
  const fromNose = Math.min(mod(deg, 180), 180 - mod(deg, 180));
  return goal === "side" ? 90 - fromNose : fromNose;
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
  /** angle from the goal at the end, degrees */
  errorDeg: number;
  /** which way it points at the end, degrees, within half a period either side of 0 */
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

/** Where a piece entering at this angle starts: wholly outside the entrance, already moving at the feed speed. */
export function entryStart(cfg: StraightenerConfig, angleDeg: number, offsetIn: number): NonNullable<StraightOptions["start"]> {
  const a = angleDeg * DEG_TO_RAD;
  const o = straightShape(cfg.piece, cfg.lie).outline;
  const reach = o.kind === "ellipse" ? Math.hypot(o.a * Math.cos(a), o.b * Math.sin(a)) : outlineExtent(o, a).right;
  return { xIn: -reach - 0.25, yIn: offsetIn, angleDeg, vxInPerSec: cfg.feedFtPerSec * 12, vyInPerSec: 0 };
}

export function simulateStraightener(cfg: StraightenerConfig, angleDeg: number, offsetIn: number, opts: StraightOptions = {}): StraightResult {
  const maxT = opts.maxTimeS ?? 5;
  const keep = opts.frames !== false;
  const start = opts.start ?? entryStart(cfg, angleDeg, offsetIn);
  const piece = cfg.piece;
  const shape = straightShape(piece, cfg.lie);
  const outline = scaleOutline(shape.outline, INCH_TO_M);
  const m = pieceMassKg(piece);
  const I = m * pieceInertiaPerMass(piece, shape.outline, true);
  const surface = getSurface(cfg.surface);
  const kWheel = seriesStiffness(surface.stiffnessNPerM, piece.stiffnessNPerM);
  const kWall = seriesStiffness(30000, piece.stiffnessNPerM);
  const dt = opts.dt ?? stableDt(5e-5, m, Math.max(kWall, kWheel + piece.stiffnessNPerM));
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
  const radius = outlineRadius(outline);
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
    const at: Placed = { cx: body.x, cy: body.y, angle: body.angle };

    const apply = (who: string, hit: EllipseContact, k: number, mu: number, svx: number, svy: number, storedJ = 0.5 * k * hit.depth * hit.depth, share = 1) => {
      springJ += storedJ;
      const push = contactPush(body, m * share, hit.px, hit.py, hit.nx, hit.ny, hit.depth, k, mu, svx, svy);
      if (!push) return null;
      fx += push.fx;
      fy += push.fy;
      torque += push.torque;
      if (wantFrame) contacts.push({ with: who, xIn: hit.px / INCH_TO_M, yIn: hit.py / INCH_TO_M, fx: push.fx, fy: push.fy });
      return push;
    };

    for (const w of wheels) {
      if ((w.x - body.x) ** 2 + (w.y - body.y) ** 2 >= (radius + R) ** 2) continue;
      const hit = outlineCircleContact(outline, at, w.x, w.y, R);
      if (!hit) continue;
      // surface speed at the wheel's rim (its full radius, even where it is squished), along the contact normal
      const svx = -w.omega * R * hit.ny;
      const svy = w.omega * R * hit.nx;
      // one stiffer spring once the rubber is used up
      const over = Math.max(0, hit.depth - R * WHEEL_GIVE_FRACTION);
      const k = kWheel + (piece.stiffnessNPerM * over) / hit.depth;
      const storedJ = 0.5 * kWheel * hit.depth * hit.depth + 0.5 * piece.stiffnessNPerM * over * over;
      const push = apply(w.id, hit, k, piece.gripMu * surface.mu, svx, svy, storedJ);
      if (!push) continue;
      peakForce = Math.max(peakForce, push.normalN);
      peakSquish = Math.max(peakSquish, hit.depth / INCH_TO_M);
    }
    for (const wall of walls) {
      for (const [hit, share] of depthShares(outlineSegmentContacts(outline, at, wall.p0, wall.p1, wall.nx, wall.ny))) {
        apply("wall", hit, kWall * share, 0.3, 0, 0, 0.5 * kWall * share * hit.depth * hit.depth, share);
      }
    }

    // under the piece: the feed while it reaches, otherwise a plain floor plate dragging on it
    const feeding = body.x < feedReach && feed > 0;
    const vrx = body.vx - (feeding ? feed : 0);
    const vr = Math.hypot(vrx, body.vy);
    const drag = (feeding ? cfg.feedMu : piece.carpetMu) * m * G;
    const scale = drag / Math.max(vr, 0.03);
    fx -= scale * vrx;
    fy -= scale * body.vy;
    // twisting friction of the small flat spot the piece sits on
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

  const turn = shape.period || 180;
  let angle = mod(body.angle / DEG_TO_RAD, turn);
  if (angle > turn / 2) angle -= turn;
  return {
    outcome,
    timeS: Math.min(t, maxT),
    errorDeg: angleErrorDeg(body.angle, cfg.goal, shape.period),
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

const steps = (from: number, step: number, n: number): number[] => Array.from({ length: n }, (_, i) => from + i * step);

/** The entry grid for the test sweep. A mirrored machine only needs half of the angles the piece can tell apart. */
export function sweepGrid(cfg: StraightenerConfig): { angles: number[]; offsets: number[] } {
  const { period } = straightShape(cfg.piece, cfg.lie);
  const half = isMirrored(cfg);
  const angles =
    period === 0 ? [0]
    : period === 90 ? (half ? steps(0, 5, 10) : steps(0, 15, 6))
    : period === 360 ? (half ? steps(0, 20, 10) : steps(0, 30, 12))
    : half ? steps(0, 10, 10) : steps(0, 15, 12);
  return { angles, offsets: [-4, -3, -2, -1, 0, 1, 2, 3, 4] };
}
