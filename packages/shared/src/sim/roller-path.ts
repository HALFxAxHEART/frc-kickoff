/**
 * Roller path: side-view geometry and speed maths for a game piece carried from an intake to one of two exits.
 * Inches, x forward, y up, floor at y = 0, robot centred on x = 0. This is not a force simulation.
 *
 * Lane curve: centripetal Catmull-Rom (goes through every point, no cusps or loops). Both exits leave the fork
 * along one shared tangent, so the trunk is identical for both and each branch continues smoothly.
 *
 * Spin: a roller on the left of the direction of travel (side +1) must turn counter-clockwise, on the right
 * (side -1) clockwise, because its surface at the piece has to move the same way the piece does.
 */
import type { Pt } from "./intake-arm";
import type { GamePiece } from "./game-pieces";
import { loopLength, nearestLoops, getDriveKind, pitchDiameter, type DriveKind } from "./belts";
import { MOTOR_SPECS } from "./motors";

export type PathShape = "round" | "box" | "ellipse" | "flex";
export interface PathPiece {
  id: string;
  name: string;
  /** Length along the path. */
  lengthIn: number;
  /** Thickness across the path, seen from the side. */
  thickIn: number;
  shape: PathShape;
  /** Tightest bend a bending piece can take. Ignored for stiff pieces. */
  minRadiusIn: number;
  /** How far a roller is normally pushed into the piece. */
  squeezeIn: number;
  /** For shapes that are not a plain rectangle (cones, soft cubes): the convex side view, x along the path, y across. */
  outline?: Pt[];
  /** The shared game piece and how it lies. Saves from before the shared list do not have them. */
  game?: GamePiece;
  lie?: string;
}

/** motorId null = idle (free spinning) roller. */
export interface PathRoller {
  id: string;
  x: number;
  y: number;
  r: number;
  motorId: string | null;
}
export interface PathMotor {
  id: string;
  name: string;
  motor: string;
  /** Reduction from motor to rollers. */
  ratio: number;
}
export interface PathRobot {
  frameLengthIn: number;
  /** Underside of the frame rails. */
  railBottomIn: number;
  /** True when the front rail is cut away so the piece can pass. */
  frontRailCut: boolean;
  bumperBottomIn: number;
  bumperTopIn: number;
  bumperDepthIn: number;
  /** Top of the robot structure. */
  frameHeightIn: number;
  /** Highest anything may be. */
  maxHeightIn: number;
}
export type RollerMode = "both" | "left" | "right";
export interface PathDesign {
  piece: PathPiece;
  /** Intake to fork; the last point is the fork. */
  trunk: Pt[];
  /** After the fork. */
  shooter: Pt[];
  /** After the fork (or the divert point). Empty = only one exit. */
  amp: Pt[];
  /** The second exit starts by backing the piece up this far from the fork. 0 = goes straight on. */
  backUpIn: number;
  rollers: PathRoller[];
  motors: PathMotor[];
  mode: RollerMode;
  rollerDiaIn: number;
  robot: PathRobot;
  /** Fraction of free surface speed lost to load and slip (estimate). */
  slip: number;
  belt: { kind: DriveKind; teeth: number; insidePlates: boolean };
}

export type BranchId = "shooter" | "amp";
export const BRANCH_LABEL: Record<BranchId, string> = { shooter: "Shooter", amp: "Amp / place" };
export const rollerName = (id: string): string => id.toUpperCase();

// ---------------------------------------------------------------- curve

const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y });
const add = (a: Pt, b: Pt): Pt => ({ x: a.x + b.x, y: a.y + b.y });
const mul = (a: Pt, k: number): Pt => ({ x: a.x * k, y: a.y * k });
const hyp = (a: Pt): number => Math.hypot(a.x, a.y);
export const dist = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y);
const unit = (a: Pt): Pt => {
  const l = hyp(a);
  return l < 1e-9 ? { x: 1, y: 0 } : { x: a.x / l, y: a.y / l };
};

/** Drop points that sit on top of the one before: the curve needs distinct points. */
const distinct = (pts: Pt[]): Pt[] => pts.filter((p, i) => i === 0 || dist(p, pts[i - 1]!) > 0.05);

/** Centripetal Catmull-Rom tangent at p1 for the segment p1 to p2 (in Hermite form). */
function tangentAt(p0: Pt, p1: Pt, p2: Pt): Pt {
  const d1 = Math.sqrt(dist(p0, p1)) || 1e-4;
  const d2 = Math.sqrt(dist(p1, p2)) || 1e-4;
  const v = add(sub(p2, p1), mul(sub(mul(sub(p1, p0), 1 / d1), mul(sub(p2, p0), 1 / (d1 + d2))), d2));
  return v;
}

/** Dense polyline through the points. startDir / endDir pin the direction at either end. */
function spline(raw: Pt[], startDir?: Pt, endDir?: Pt): Pt[] {
  const pts = distinct(raw);
  if (pts.length < 2) return pts;
  const out: Pt[] = [pts[0]!];
  const n = pts.length;
  for (let i = 0; i < n - 1; i++) {
    const p1 = pts[i]!;
    const p2 = pts[i + 1]!;
    const p0 = pts[i - 1] ?? sub(mul(p1, 2), p2);
    const p3 = pts[i + 2] ?? sub(mul(p2, 2), p1);
    const chord = dist(p1, p2);
    let m1 = i === 0 && startDir ? mul(startDir, chord) : tangentAt(p0, p1, p2);
    let m2 = i === n - 2 && endDir ? mul(endDir, chord) : mul(tangentAt(p3, p2, p1), -1);
    // a free end mirrors the other end of its segment, so points on a circle give a circle
    const along = unit(sub(p2, p1));
    const mirror = (m: Pt): Pt => sub(mul(along, 2 * (m.x * along.x + m.y * along.y)), m);
    if (i === 0 && !startDir && n > 2) m1 = mirror(m2);
    if (i === n - 2 && !endDir && n > 2) m2 = mirror(m1);
    const b1 = add(p1, mul(m1, 1 / 3));
    const b2 = sub(p2, mul(m2, 1 / 3));
    for (let k = 1; k <= 48; k++) {
      const t = k / 48;
      const u = 1 - t;
      out.push({
        x: u * u * u * p1.x + 3 * u * u * t * b1.x + 3 * u * t * t * b2.x + t * t * t * p2.x,
        y: u * u * u * p1.y + 3 * u * u * t * b1.y + 3 * u * t * t * b2.y + t * t * t * p2.y,
      });
    }
  }
  return out;
}

export interface LanePath {
  pts: Pt[];
  cum: number[];
  length: number;
}

export function makePath(pts: Pt[]): LanePath {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1]! + dist(pts[i]!, pts[i - 1]!));
  return { pts, cum, length: cum[cum.length - 1] ?? 0 };
}

/** Point and direction at arc length s. Straight-line extension past both ends. */
export function pathAt(path: LanePath, s: number): { p: Pt; t: Pt } {
  const { pts, cum, length } = path;
  const n = pts.length;
  if (n < 2) return { p: pts[0] ?? { x: 0, y: 0 }, t: { x: 1, y: 0 } };
  let lo = 0;
  let hi = n - 1;
  const c = Math.min(Math.max(s, 0), length);
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid]! <= c) lo = mid;
    else hi = mid;
  }
  const a = pts[lo]!;
  const b = pts[hi]!;
  const t = unit(sub(b, a));
  return { p: add(a, mul(t, s - cum[lo]!)), t };
}

function slice(path: LanePath, to: number): Pt[] {
  const out = path.pts.filter((_, i) => path.cum[i]! < to - 1e-6);
  out.push(pathAt(path, to).p);
  return out;
}

export interface Lanes {
  trunk: LanePath;
  shooter: LanePath;
  amp: LanePath | null;
  /** Arc length of the fork on the shooter path. */
  forkS: number;
  /** Arc length where the second exit leaves the trunk. */
  divertS: number;
}

export function buildLanes(d: PathDesign): Lanes {
  const trunk = distinct(d.trunk);
  const fork = trunk[trunk.length - 1]!;
  const before = trunk[trunk.length - 2] ?? sub(fork, { x: 1, y: 0 });
  const next = d.shooter.find((p) => dist(p, fork) > 0.05) ?? add(fork, sub(fork, before));
  const forkDir = unit(tangentAt(before, fork, next));
  const trunkPath = makePath(spline(trunk, undefined, forkDir));
  const shooterPts = spline([fork, ...d.shooter], forkDir);
  const shooter = makePath([...trunkPath.pts, ...shooterPts.slice(1)]);
  const back = Math.min(Math.max(d.backUpIn, 0), trunkPath.length * 0.9);
  const divertS = trunkPath.length - back;
  let amp: LanePath | null = null;
  if (d.amp.length > 0) {
    const at = pathAt(trunkPath, divertS);
    const head = back > 0 ? slice(trunkPath, divertS) : trunkPath.pts;
    const tail = spline([at.p, ...d.amp], back > 0 ? at.t : forkDir);
    amp = makePath([...head, ...tail.slice(1)]);
  }
  return { trunk: trunkPath, shooter, amp, forkS: trunkPath.length, divertS };
}

// ---------------------------------------------------------------- piece

export interface PiecePose {
  /** Signed distance from a point to the piece outline, negative inside. */
  sd: (p: Pt) => number;
  outline: Pt[];
  centre: Pt;
  dir: Pt;
  /** A circle that contains the whole piece. */
  reach: number;
}

function segDist(p: Pt, a: Pt, b: Pt): number {
  const ab = sub(b, a);
  const l2 = ab.x * ab.x + ab.y * ab.y;
  const k = l2 < 1e-12 ? 0 : Math.min(1, Math.max(0, ((p.x - a.x) * ab.x + (p.y - a.y) * ab.y) / l2));
  return Math.hypot(p.x - a.x - ab.x * k, p.y - a.y - ab.y * k);
}

/** The piece when its middle is at arc length s. Stiff pieces sit on a chord with both ends on the centre line. */
export function poseAt(path: LanePath, s: number, piece: PathPiece): PiecePose {
  const L = piece.lengthIn;
  const T = piece.thickIn;
  if (piece.shape === "round") {
    const { p, t } = pathAt(path, s);
    const r = T / 2;
    const outline = Array.from({ length: 32 }, (_, i) => ({ x: p.x + r * Math.cos((i / 32) * 2 * Math.PI), y: p.y + r * Math.sin((i / 32) * 2 * Math.PI) }));
    return { sd: (q) => dist(q, p) - r, outline, centre: p, dir: t, reach: r };
  }
  if (piece.shape === "flex") {
    const half = Math.max(0, L / 2 - T / 2);
    const steps = Math.max(2, Math.ceil((2 * half) / 0.8));
    const spine = Array.from({ length: steps + 1 }, (_, i) => pathAt(path, s - half + (2 * half * i) / steps));
    const side = (sign: number) => spine.map(({ p, t }) => ({ x: p.x - (sign * t.y * T) / 2, y: p.y + (sign * t.x * T) / 2 }));
    const cap = (end: { p: Pt; t: Pt }, dir: number) =>
      Array.from({ length: 7 }, (_, i) => {
        const a = Math.atan2(end.t.y * dir, end.t.x * dir) + Math.PI / 2 - (i / 6) * Math.PI;
        return { x: end.p.x + (T / 2) * Math.cos(a), y: end.p.y + (T / 2) * Math.sin(a) };
      });
    const outline = [...side(1), ...cap(spine[steps]!, 1), ...side(-1).reverse(), ...cap(spine[0]!, -1)];
    const mid = pathAt(path, s);
    return {
      sd: (q) => {
        let m = Infinity;
        for (let i = 0; i < steps; i++) m = Math.min(m, segDist(q, spine[i]!.p, spine[i + 1]!.p));
        return m - T / 2;
      },
      outline,
      centre: mid.p,
      dir: mid.t,
      reach: L / 2 + T / 2,
    };
  }
  const a = pathAt(path, s - L / 2).p;
  const b = pathAt(path, s + L / 2).p;
  const c = mul(add(a, b), 0.5);
  const u = dist(a, b) < 1e-6 ? pathAt(path, s).t : unit(sub(b, a));
  const v = { x: -u.y, y: u.x };
  const world = (lx: number, ly: number): Pt => ({ x: c.x + u.x * lx + v.x * ly, y: c.y + u.y * lx + v.y * ly });
  const local = (q: Pt): [number, number] => {
    const d = sub(q, c);
    return [d.x * u.x + d.y * u.y, d.x * v.x + d.y * v.y];
  };
  const reach = Math.hypot(L / 2, T / 2);
  if (piece.shape === "box" && piece.outline) {
    const outline = piece.outline.map((q) => world(q.x, q.y));
    return {
      sd: (q) => {
        let m = Infinity;
        let inside = true;
        for (let i = 0; i < outline.length; i++) {
          const a0 = outline[i]!;
          const b0 = outline[(i + 1) % outline.length]!;
          m = Math.min(m, segDist(q, a0, b0));
          if ((b0.x - a0.x) * (q.y - a0.y) - (b0.y - a0.y) * (q.x - a0.x) < -1e-9) inside = false;
        }
        return inside ? -m : m;
      },
      outline,
      centre: c,
      dir: u,
      reach,
    };
  }
  if (piece.shape === "box") {
    return {
      sd: (q) => {
        const [x, y] = local(q);
        const dx = Math.abs(x) - L / 2;
        const dy = Math.abs(y) - T / 2;
        return dx > 0 || dy > 0 ? Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) : Math.max(dx, dy);
      },
      outline: [world(-L / 2, -T / 2), world(L / 2, -T / 2), world(L / 2, T / 2), world(-L / 2, T / 2)],
      centre: c,
      dir: u,
      reach,
    };
  }
  const poly = Array.from({ length: 48 }, (_, i) => world((L / 2) * Math.cos((i / 48) * 2 * Math.PI), (T / 2) * Math.sin((i / 48) * 2 * Math.PI)));
  return {
    sd: (q) => {
      let m = Infinity;
      for (let i = 0; i < poly.length; i++) m = Math.min(m, segDist(q, poly[i]!, poly[(i + 1) % poly.length]!));
      const [x, y] = local(q);
      return (x / (L / 2)) ** 2 + (y / (T / 2)) ** 2 < 1 ? -m : m;
    },
    outline: poly,
    centre: c,
    dir: u,
    reach,
  };
}

// ---------------------------------------------------------------- bends

export interface LaneNeed {
  widthIn: number;
  /** How far the middle of the piece cuts inside the centre line. */
  sagittaIn: number;
  innerRadiusIn: number;
  outerRadiusIn: number;
}

/**
 * Lane needed by a stiff rectangle (length L, thickness T) whose two ends follow a centre line of radius R.
 * d = sqrt(R^2 - (L/2)^2); inner wall d - T/2; outer corners sqrt((d + T/2)^2 + (L/2)^2). null = cannot fit.
 */
export function laneNeed(L: number, T: number, R: number): LaneNeed | null {
  if (!Number.isFinite(R)) return { widthIn: T, sagittaIn: 0, innerRadiusIn: Infinity, outerRadiusIn: Infinity };
  if (L / 2 >= R) return null;
  const d = Math.sqrt(R * R - (L / 2) ** 2);
  const inner = d - T / 2;
  const outer = Math.hypot(d + T / 2, L / 2);
  return { widthIn: outer - inner, sagittaIn: R - d, innerRadiusIn: inner, outerRadiusIn: outer };
}

/** Tightest radius on the path, from circles through points `h` apart. Infinity = straight. */
export function tightestBend(path: LanePath, h = 1): { radiusIn: number; atS: number } {
  let best = { radiusIn: Infinity, atS: 0 };
  for (let s = h; s <= path.length - h; s += 0.25) {
    const a = pathAt(path, s - h).p;
    const b = pathAt(path, s).p;
    const c = pathAt(path, s + h).p;
    const area2 = Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
    if (area2 < 1e-6) continue;
    const r = (dist(a, b) * dist(b, c) * dist(a, c)) / (2 * area2);
    if (r < best.radiusIn) best = { radiusIn: r, atS: s };
  }
  return best;
}

// ---------------------------------------------------------------- contact sweep

export const STEP_IN = 0.25;
export const TOUCH_IN = 0.02;
/** Squeeze beyond this is treated as the roller cutting into the lane. */
export const maxSqueeze = (piece: PathPiece): number => piece.squeezeIn + 0.35;

export interface Sweep {
  path: LanePath;
  s: number[];
  poses: PiecePose[];
}

export function makeSweep(path: LanePath, piece: PathPiece): Sweep {
  const s: number[] = [];
  for (let v = 0; v < path.length; v += STEP_IN) s.push(v);
  s.push(path.length);
  return { path, s, poses: s.map((v) => poseAt(path, v, piece)) };
}

export interface RollerContact {
  /** Indexes into the sweep where the roller presses on the piece, with how deep. */
  at: { i: number; depth: number }[];
  maxDepth: number;
  /** Side of travel the roller is on: +1 left (counter-clockwise), -1 right (clockwise). */
  side: 1 | -1 | null;
  /** Touched from both sides somewhere along this path. */
  bothSides: boolean;
  /** Average arc length of contact. */
  meanS: number;
}

function sideAt(path: LanePath, s: number, reach: number, c: Pt): { sign: 1 | -1; clear: boolean } {
  let best = Infinity;
  let cross = 0;
  for (let v = s - reach; v <= s + reach + 1e-9; v += STEP_IN) {
    const { p, t } = pathAt(path, v);
    const d = dist(p, c);
    if (d < best) {
      best = d;
      cross = t.x * (c.y - p.y) - t.y * (c.x - p.x);
    }
  }
  return { sign: cross >= 0 ? 1 : -1, clear: Math.abs(cross) > 0.4 * best };
}

export function sweepRoller(sweep: Sweep, roller: { x: number; y: number; r: number }): RollerContact {
  const c = { x: roller.x, y: roller.y };
  const at: { i: number; depth: number }[] = [];
  let maxDepth = -Infinity;
  let left = 0;
  let right = 0;
  let sumS = 0;
  for (let i = 0; i < sweep.poses.length; i++) {
    const pose = sweep.poses[i]!;
    if (dist(pose.centre, c) > pose.reach + roller.r + 0.5) continue;
    const depth = roller.r - pose.sd(c);
    if (depth > maxDepth) maxDepth = depth;
    if (depth < TOUCH_IN) continue;
    at.push({ i, depth });
    sumS += sweep.s[i]!;
  }
  // a few samples are enough to tell which side the roller is on
  const every = Math.max(1, Math.floor(at.length / 12));
  for (let k = 0; k < at.length; k += every) {
    const s = sweep.s[at[k]!.i]!;
    const side = sideAt(sweep.path, s, sweep.poses[at[k]!.i]!.reach, c);
    if (!side.clear) continue;
    if (side.sign > 0) left++;
    else right++;
  }
  let side: 1 | -1 | null = null;
  if (at.length) side = left === 0 && right === 0 ? sideAt(sweep.path, sumS / at.length, sweep.poses[0]!.reach, c).sign : left >= right ? 1 : -1;
  return { at, maxDepth, side, bothSides: left > 0 && right > 0, meanS: at.length ? sumS / at.length : 0 };
}

// ---------------------------------------------------------------- robot shapes

export interface PathBox {
  name: string;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

export function robotBoxes(robot: PathRobot): PathBox[] {
  const h = robot.frameLengthIn / 2;
  const b = (name: string, x0: number, x1: number): PathBox => ({ name, x0, x1, y0: robot.bumperBottomIn, y1: robot.bumperTopIn });
  const rail = (name: string, x0: number, x1: number): PathBox => ({ name, x0, x1, y0: robot.railBottomIn, y1: robot.railBottomIn + 1 });
  const out = [b("front bumper", h, h + robot.bumperDepthIn), b("back bumper", -h - robot.bumperDepthIn, -h), rail("back frame rail", -h, -h + 2)];
  if (!robot.frontRailCut) out.push(rail("front frame rail", h - 2, h));
  return out;
}

export const circleHitsBox = (c: Pt, r: number, b: PathBox): boolean => Math.hypot(c.x - Math.min(b.x1, Math.max(b.x0, c.x)), c.y - Math.min(b.y1, Math.max(b.y0, c.y))) < r - 0.02;

// ---------------------------------------------------------------- analysis

export type PathSeverity = "error" | "warn" | "info";
export interface Problem {
  severity: PathSeverity;
  text: string;
  rollerIds: string[];
}

/** +1 counter-clockwise, -1 clockwise, 0 not used. */
export type Spin = 1 | -1 | 0;
export const spinText = (s: Spin): string => (s === 1 ? "counter-clockwise" : s === -1 ? "clockwise" : "not used");

export interface RollerRow {
  id: string;
  name: string;
  motorName: string | null;
  shooter: Spin;
  amp: Spin;
  backUp: Spin;
  spit: Spin;
  reverses: boolean;
  speedInPerS: number;
}

export interface BeltRun {
  motorId: string;
  motorName: string;
  from: string;
  to: string;
  a: Pt;
  b: Pt;
  centreIn: number;
  /** "belt" turns both the same way; the others reverse the direction. */
  method: "belt" | "gear pair" | "back of belt";
  pitchLengthIn: number;
  loopCount: number | null;
  /** Stock centre distance minus the drawn one. */
  centreChangeIn: number | null;
}

export interface SpeedStep {
  from: string;
  to: string;
  ratio: number;
}

export interface BranchReport {
  branch: BranchId;
  lengthIn: number;
  timeS: number;
  /** Stretches where no driven roller touches, as arc lengths of the piece centre. */
  gaps: { fromS: number; toS: number }[];
  /** Driven rollers touching, one per sweep position. */
  counts: number[];
  minCount: number;
  longestSpacingIn: number;
  bendRadiusIn: number;
  lane: LaneNeed | null;
  speedSteps: SpeedStep[];
}

export interface PhaseSpec {
  label: string;
  path: LanePath;
  fromS: number;
  toS: number;
  /** -1 while the rollers run backwards. */
  motorDir: 1 | -1;
}

export interface Frame {
  t: number;
  s: number;
  phase: number;
  /** Ids of rollers touching the piece. */
  touching: string[];
}

export interface Analysis {
  lanes: Lanes;
  rows: RollerRow[];
  belts: BeltRun[];
  branches: BranchReport[];
  problems: Problem[];
}

export function surfaceSpeed(m: PathMotor, dia: number, slip: number): number {
  const spec = MOTOR_SPECS.find((x) => x.id === m.motor) ?? MOTOR_SPECS[0]!;
  return (spec.freeSpeedRPM / m.ratio / 60) * Math.PI * dia * (1 - slip);
}

interface Used {
  shooter: RollerContact;
  amp: RollerContact | null;
}

const sideOf = (c: RollerContact | null): Spin => (c && c.at.length ? (c.side ?? 0) : 0);
const inches = (v: number): string => `${v.toFixed(1)} in`;

export function analyzeRollerPath(d: PathDesign): Analysis {
  const lanes = buildLanes(d);
  const { piece } = d;
  const problems: Problem[] = [];
  const say = (severity: PathSeverity, text: string, rollerIds: string[] = []) => problems.push({ severity, text, rollerIds });
  const sweeps: Record<BranchId, Sweep | null> = { shooter: makeSweep(lanes.shooter, piece), amp: lanes.amp ? makeSweep(lanes.amp, piece) : null };
  const branchIds: BranchId[] = lanes.amp ? ["shooter", "amp"] : ["shooter"];
  const used = new Map<string, Used>(d.rollers.map((r) => [r.id, { shooter: sweepRoller(sweeps.shooter!, r), amp: sweeps.amp ? sweepRoller(sweeps.amp, r) : null }]));
  const motorOf = (r: PathRoller) => d.motors.find((m) => m.id === r.motorId) ?? null;
  const speed = new Map<string, number>(
    d.rollers.map((r) => {
      const m = motorOf(r);
      return [r.id, m ? surfaceSpeed(m, 2 * r.r, d.slip) : 0];
    }),
  );
  const trunkEnd = lanes.forkS;

  // spin table
  const rows: RollerRow[] = d.rollers.map((r) => {
    const u = used.get(r.id)!;
    const shooter = sideOf(u.shooter);
    const amp = sideOf(u.amp);
    const onTrunk = u.shooter.at.some((a) => sweeps.shooter!.s[a.i]! <= trunkEnd);
    const onBackUp = lanes.amp !== null && d.backUpIn > 0 && u.shooter.at.some((a) => sweeps.shooter!.s[a.i]! >= lanes.divertS && sweeps.shooter!.s[a.i]! <= trunkEnd);
    return {
      id: r.id,
      name: rollerName(r.id),
      motorName: motorOf(r)?.name ?? null,
      shooter,
      amp,
      backUp: onBackUp && shooter ? ((-shooter) as Spin) : 0,
      spit: onTrunk && shooter ? ((-shooter) as Spin) : 0,
      reverses: shooter !== 0 && amp !== 0 && shooter !== amp,
      speedInPerS: speed.get(r.id)!,
    };
  });
  const rowOf = new Map(rows.map((r) => [r.id, r]));

  // clashes
  d.rollers.forEach((r, i) => {
    const u = used.get(r.id)!;
    const name = rollerName(r.id);
    for (const other of d.rollers.slice(i + 1)) {
      if (dist(r, other) < r.r + other.r - 0.02) say("error", `${name} and ${rollerName(other.id)} overlap each other.`, [r.id, other.id]);
    }
    for (const b of branchIds) {
      const c = u[b]!;
      if (c.maxDepth > maxSqueeze(piece) + 1e-6) say("error", `${name} cuts ${inches(c.maxDepth - piece.squeezeIn)} too far into the ${BRANCH_LABEL[b].toLowerCase()} lane.`, [r.id]);
      if (c.bothSides) say("error", `${name} would need to turn both ways on the way to the ${BRANCH_LABEL[b].toLowerCase()}. Move it off the middle of the lane.`, [r.id]);
    }
    for (const box of robotBoxes(d.robot)) if (circleHitsBox(r, r.r, box)) say("error", `${name} runs into the ${box.name}.`, [r.id]);
    if (r.y - r.r < -0.02) say("error", `${name} is below the floor.`, [r.id]);
    if (r.y + r.r > d.robot.maxHeightIn) say("error", `${name} is over the ${d.robot.maxHeightIn} in height limit.`, [r.id]);
    else if (r.y + r.r > d.robot.frameHeightIn) say("warn", `${name} sticks up past your ${d.robot.frameHeightIn} in frame height.`, [r.id]);
    if (!u.shooter.at.length && !u.amp?.at.length) say("warn", `${name} never touches the piece.`, [r.id]);
  });

  // lane against the robot, bends
  const branches: BranchReport[] = [];
  for (const b of branchIds) {
    const sweep = sweeps[b]!;
    const path = sweep.path;
    const label = BRANCH_LABEL[b].toLowerCase();
    const hit = new Set<string>();
    for (let s = 0; s <= path.length; s += 0.5) {
      const { p, t } = pathAt(path, s);
      const half = piece.thickIn / 2 - 0.1;
      for (const q of [p, { x: p.x - t.y * half, y: p.y + t.x * half }, { x: p.x + t.y * half, y: p.y - t.x * half }]) {
        for (const box of robotBoxes(d.robot)) if (q.x > box.x0 && q.x < box.x1 && q.y > box.y0 && q.y < box.y1) hit.add(`The ${label} lane runs into the ${box.name}.`);
        if (q.y < -0.15) hit.add(`The ${label} lane goes into the floor.`);
        if (q.y > d.robot.maxHeightIn) hit.add(`The ${label} lane goes over the ${d.robot.maxHeightIn} in height limit.`);
      }
    }
    for (const t of hit) say("error", t);

    const bend = tightestBend(path);
    const R = bend.radiusIn;
    let lane: LaneNeed | null;
    if (piece.shape === "round") {
      lane = { widthIn: piece.thickIn, sagittaIn: 0, innerRadiusIn: R - piece.thickIn / 2, outerRadiusIn: R + piece.thickIn / 2 };
      if (R < piece.thickIn / 2) say("error", `A bend on the way to the ${label} is too tight: ${inches(R)} radius for a ${inches(piece.thickIn)} ball.`);
    } else if (piece.shape === "flex") {
      lane = { widthIn: piece.thickIn, sagittaIn: 0, innerRadiusIn: R - piece.thickIn / 2, outerRadiusIn: R + piece.thickIn / 2 };
      if (R < piece.minRadiusIn) say("error", `A bend on the way to the ${label} is too tight: ${inches(R)} radius, the piece bends to about ${inches(piece.minRadiusIn)}.`);
    } else {
      lane = laneNeed(piece.lengthIn, piece.thickIn, R);
      if (!lane || lane.innerRadiusIn <= 0) say("error", `A bend on the way to the ${label} is too tight: a stiff ${inches(piece.lengthIn)} piece cannot get round a ${inches(R)} radius.`);
      else if (lane.widthIn > piece.thickIn + Math.max(1, 0.25 * piece.thickIn))
        say("warn", `The tightest bend to the ${label} (${inches(R)} radius) needs a ${inches(lane.widthIn)} wide lane for a ${inches(piece.thickIn)} thick piece.`);
    }

    // hold check
    const counts = sweep.s.map(() => 0);
    const driven = d.rollers.filter((r) => motorOf(r));
    for (const r of driven) for (const a of used.get(r.id)![b]!.at) counts[a.i]!++;
    const last = Math.max(0, path.length - piece.lengthIn / 2);
    const gaps: { fromS: number; toS: number }[] = [];
    let open: number | null = null;
    let minCount = Infinity;
    for (let i = 0; i < sweep.s.length && sweep.s[i]! <= last + 1e-9; i++) {
      const s = sweep.s[i]!;
      minCount = Math.min(minCount, counts[i]!);
      if (counts[i] === 0) open ??= s;
      else if (open !== null) {
        gaps.push({ fromS: open, toS: s });
        open = null;
      }
    }
    if (open !== null) gaps.push({ fromS: open, toS: last });
    for (const g of gaps) if (g.toS - g.fromS >= 0.5) say("error", `The piece can stall on the way to the ${label}: nothing drives it from ${inches(g.fromS)} to ${inches(g.toS)} along the path.`);

    const order = driven.filter((r) => used.get(r.id)![b]!.at.length).sort((x, y) => used.get(x.id)![b]!.meanS - used.get(y.id)![b]!.meanS);
    let longestSpacingIn = 0;
    const speedSteps: SpeedStep[] = [];
    for (let i = 1; i < order.length; i++) {
      const a = order[i - 1]!;
      const c = order[i]!;
      const step = used.get(c.id)![b]!.meanS - used.get(a.id)![b]!.meanS;
      longestSpacingIn = Math.max(longestSpacingIn, step);
      const ratio = speed.get(c.id)! / speed.get(a.id)!;
      if (ratio < 0.9 || ratio > 1.1) speedSteps.push({ from: a.id, to: c.id, ratio });
    }
    for (const step of speedSteps) {
      const pair = `${rollerName(step.from)} to ${rollerName(step.to)}`;
      const ids = [step.from, step.to];
      if (step.ratio < 0.9) say("warn", `Going to the ${label}, ${rollerName(step.to)} is ${Math.round((1 - step.ratio) * 100)}% slower than ${rollerName(step.from)}: the piece gets ${piece.shape === "flex" ? "crumpled" : "squashed between them"}.`, ids);
      else if (step.ratio > 1.5) say("info", `Going to the ${label}, speed jumps ${step.ratio.toFixed(1)}x from ${pair}: the piece is pulled hard there.`, ids);
    }

    branches.push({ branch: b, lengthIn: path.length, timeS: 0, gaps, counts, minCount: Number.isFinite(minCount) ? minCount : 0, longestSpacingIn, bendRadiusIn: R, lane, speedSteps });
  }

  // shared motors
  for (const m of d.motors) {
    const mine = d.rollers.filter((r) => r.motorId === m.id);
    if (lanes.amp) {
      const both = mine.filter((r) => rowOf.get(r.id)!.shooter && rowOf.get(r.id)!.amp);
      const flip = both.filter((r) => rowOf.get(r.id)!.reverses);
      const keep = both.filter((r) => !rowOf.get(r.id)!.reverses);
      if (flip.length && keep.length) {
        const [odd, rest] = flip.length <= keep.length ? [flip, keep] : [keep, flip];
        const names = odd.map((r) => rollerName(r.id)).join(", ");
        say(
          "error",
          `${names} must turn the other way for the amp compared with ${rollerName(rest[0]!.id)}, but they share motor "${m.name}". Give ${names} a separate motor: a fixed gear or belt cannot change between shots.`,
          [...odd, ...rest].map((r) => r.id),
        );
      } else if (flip.length) say("info", `Motor "${m.name}" has to run the other way for the amp (${flip.map((r) => rollerName(r.id)).join(", ")}).`, flip.map((r) => r.id));
    }
  }
  for (const row of rows) if (row.reverses && !row.motorName) say("info", `${row.name} turns the other way for the amp. It is idle, so that is fine.`, [row.id]);

  const belts = planBelts(d, rows);
  for (const run of belts) {
    if (run.method !== "belt") say("warn", `${run.from} and ${run.to} turn opposite ways on one motor: use ${run.method === "gear pair" ? "a gear pair" : "the back of a double-sided belt with an idler"} between them.`, [run.from.toLowerCase(), run.to.toLowerCase()]);
    if (run.method === "belt" && run.centreChangeIn !== null && Math.abs(run.centreChangeIn) > 0.1) say("warn", `Belt ${run.from} to ${run.to}: the nearest loop changes the centre distance by ${run.centreChangeIn.toFixed(2)} in.`);
  }
  beltClashes(d, lanes, belts, say);

  // travel time
  for (const report of branches) report.timeS = runFrames(d, { lanes, rows }, report.branch).timeS;

  const rank: Record<PathSeverity, number> = { error: 0, warn: 1, info: 2 };
  problems.sort((a, b) => rank[a.severity] - rank[b.severity]);
  return { lanes, rows, belts, branches, problems };
}

// ---------------------------------------------------------------- belts

export const pulleyDiaIn = (kind: DriveKind, teeth: number): number => {
  const spec = getDriveKind(kind);
  return pitchDiameter(teeth, spec.pitch) / (spec.unit === "mm" ? 25.4 : 1);
};

/** Shortest set of links joining every roller in the group (Prim's method). */
function tree(rollers: PathRoller[]): [PathRoller, PathRoller][] {
  const done = rollers.slice(0, 1);
  const left = rollers.slice(1);
  const out: [PathRoller, PathRoller][] = [];
  while (left.length) {
    let best: [number, number, number] = [Infinity, 0, 0];
    done.forEach((a, i) =>
      left.forEach((b, k) => {
        const v = dist(a, b);
        if (v < best[0]) best = [v, i, k];
      }),
    );
    const next = left.splice(best[2], 1)[0]!;
    out.push([done[best[1]]!, next]);
    done.push(next);
  }
  return out;
}

export function beltFor(kind: DriveKind, teeth: number, centreIn: number): { pitchLengthIn: number; loopCount: number | null; centreChangeIn: number | null } {
  const spec = getDriveKind(kind);
  const perIn = spec.unit === "mm" ? 25.4 : 1;
  const pd = pitchDiameter(teeth, spec.pitch);
  const pitchLengthIn = loopLength(centreIn * perIn, pd, pd) / perIn;
  const options = nearestLoops({ kind, teethSmall: teeth, teethLarge: teeth }, centreIn);
  const best = options.sort((a, b) => Math.abs(a.errorIn) - Math.abs(b.errorIn))[0];
  return { pitchLengthIn, loopCount: best?.loopCount ?? null, centreChangeIn: best?.errorIn ?? null };
}

function planBelts(d: PathDesign, rows: RollerRow[]): BeltRun[] {
  const sense = (id: string): Spin => {
    const row = rows.find((r) => r.id === id)!;
    return row.shooter || row.amp;
  };
  const out: BeltRun[] = [];
  for (const m of d.motors) {
    const mine = d.rollers.filter((r) => r.motorId === m.id);
    // rollers that never touch can turn either way: keep them with the first group
    const ccw = mine.filter((r) => sense(r.id) !== -1);
    const cw = mine.filter((r) => sense(r.id) === -1);
    const links: [PathRoller, PathRoller, boolean][] = [...tree(ccw), ...tree(cw)].map(([a, b]) => [a, b, false]);
    if (ccw.length && cw.length) {
      let best: [number, PathRoller, PathRoller] = [Infinity, ccw[0]!, cw[0]!];
      for (const a of ccw) for (const b of cw) if (dist(a, b) < best[0]) best = [dist(a, b), a, b];
      links.push([best[1], best[2], true]);
    }
    for (const [a, b, flips] of links) {
      const c = dist(a, b);
      const method: BeltRun["method"] = !flips ? "belt" : c <= 4 ? "gear pair" : "back of belt";
      const loop = method === "belt" ? beltFor(d.belt.kind, d.belt.teeth, c) : { pitchLengthIn: 0, loopCount: null, centreChangeIn: null };
      // 20 DP spur gears, equal teeth: centre distance = teeth / 20
      const gear = method === "gear pair" ? { pitchLengthIn: 0, loopCount: Math.round(c * 20), centreChangeIn: Math.round(c * 20) / 20 - c } : null;
      out.push({ motorId: m.id, motorName: m.name, from: rollerName(a.id), to: rollerName(b.id), a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y }, centreIn: c, method, ...(gear ?? loop) });
    }
  }
  return out;
}

function segmentsCross(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const side = (p: Pt, q: Pt, r: Pt) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  return side(a, b, c) * side(a, b, d) < -1e-9 && side(c, d, a) * side(c, d, b) < -1e-9;
}

function beltClashes(d: PathDesign, lanes: Lanes, belts: BeltRun[], say: (s: PathSeverity, t: string, ids?: string[]) => void) {
  const pd = pulleyDiaIn(d.belt.kind, d.belt.teeth);
  const driven = d.rollers.filter((r) => r.motorId);
  driven.forEach((a, i) => {
    for (const b of driven.slice(i + 1)) {
      if (dist(a, b) < pd + 0.1) say("warn", `The pulleys on ${rollerName(a.id)} and ${rollerName(b.id)} would hit each other. Put them on different planes or use a smaller pulley.`, [a.id, b.id]);
    }
  });
  belts.forEach((x, i) => {
    for (const y of belts.slice(i + 1)) {
      if (x.motorId !== y.motorId && segmentsCross(x.a, x.b, y.a, y.b)) say("warn", `Belt ${x.from} to ${x.to} crosses belt ${y.from} to ${y.to}: they need different planes.`);
    }
    if (!d.belt.insidePlates) return;
    const paths = [lanes.shooter, ...(lanes.amp ? [lanes.amp] : [])];
    const crosses = paths.some((p) => p.pts.some((q, k) => k > 0 && segmentsCross(x.a, x.b, p.pts[k - 1]!, q)));
    if (crosses) say("error", `Belt ${x.from} to ${x.to} crosses the piece's path inside the side plates. Run it outside the plates.`);
  });
}

// ---------------------------------------------------------------- motion

export const REVERSE_PAUSE_S = 0.15;

export function phasesFor(d: PathDesign, lanes: Lanes, branch: BranchId): PhaseSpec[] {
  if (branch === "shooter" || !lanes.amp) return [{ label: "To shooter", path: lanes.shooter, fromS: 0, toS: lanes.shooter.length, motorDir: 1 }];
  if (d.backUpIn <= 0) return [{ label: "To amp", path: lanes.amp, fromS: 0, toS: lanes.amp.length, motorDir: 1 }];
  return [
    { label: "Feeding to the fork", path: lanes.shooter, fromS: 0, toS: lanes.forkS, motorDir: 1 },
    { label: "Backing up", path: lanes.shooter, fromS: lanes.forkS, toS: lanes.divertS, motorDir: -1 },
    { label: "Out to amp", path: lanes.amp, fromS: lanes.divertS, toS: lanes.amp.length, motorDir: 1 },
  ];
}

/** The piece moves at the average surface speed of the driven rollers touching it; in a gap it coasts at the last speed. */
export function runFrames(d: PathDesign, a: { lanes: Lanes; rows: RollerRow[] }, branch: BranchId): { frames: Frame[]; phases: PhaseSpec[]; timeS: number } {
  const phases = phasesFor(d, a.lanes, branch);
  const speeds = a.rows.filter((r) => r.speedInPerS > 0).map((r) => r.speedInPerS);
  let last = speeds.length ? speeds.reduce((x, y) => x + y, 0) / speeds.length : 60;
  const points: { t: number; s: number; phase: number; touching: string[] }[] = [];
  let t = 0;
  phases.forEach((ph, k) => {
    if (k > 0 && ph.motorDir !== phases[k - 1]!.motorDir) t += REVERSE_PAUSE_S;
    const dir = Math.sign(ph.toS - ph.fromS) || 1;
    const n = Math.max(1, Math.ceil(Math.abs(ph.toS - ph.fromS) / STEP_IN));
    const ds = (ph.toS - ph.fromS) / n;
    for (let i = 0; i <= n; i++) {
      const s = i === n ? ph.toS : ph.fromS + ds * i;
      const pose = poseAt(ph.path, s, d.piece);
      const touching = d.rollers.filter((r) => dist(pose.centre, r) <= pose.reach + r.r && r.r - pose.sd(r) >= TOUCH_IN);
      const now = touching.filter((r) => r.motorId).map((r) => a.rows.find((x) => x.id === r.id)!.speedInPerS);
      if (now.length) last = now.reduce((x, y) => x + y, 0) / now.length;
      if (i > 0) t += (ds * dir) / Math.max(last, 1);
      points.push({ t, s, phase: k, touching: touching.map((r) => r.id) });
    }
  });
  const frames: Frame[] = [];
  let j = 0;
  for (let f = 0; f <= Math.ceil(t * 120); f++) {
    const at = Math.min(f / 120, t);
    while (j < points.length - 2 && points[j + 1]!.t <= at) j++;
    const p = points[j]!;
    const q = points[j + 1] ?? p;
    const u = q.t > p.t ? Math.min(1, Math.max(0, (at - p.t) / (q.t - p.t))) : 0;
    frames.push({ t: at, s: q.phase === p.phase ? p.s + (q.s - p.s) * u : p.s, phase: p.phase, touching: p.touching });
  }
  return { frames, phases, timeS: t };
}
