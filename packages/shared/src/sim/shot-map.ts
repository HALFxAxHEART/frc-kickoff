/**
 * Shot map: for each distance, the launch speed, hood angle and wheel RPM that put a game piece in a goal.
 * The flight itself is the Shooter Lab's 3D model (flight3d.ts): this file only solves it distance by distance.
 * Wheel speed and exit speed are tied by one measured number, the exit factor, so a % error in RPM is the same % in speed.
 */
import { pieceLies, type GamePiece } from "./game-pieces";
import { wheelLaunch, withSpeed, type FlightWheels } from "./flight3d-tools";
import { crossTarget, flightCoefs, flightPiece, flyShot, goalPasses, openingFrame, isFlat, isTumbling, squeezedIn, type FlightGoal, type FlightInput, type FlightResult, type TargetPlane } from "./flight3d";
import { getMotor } from "./motors";
import { surfaceSpeedMPerSec } from "./shooter";

export interface ShotWheels {
  /** hood: one wheel and a hood. two: a wheel below and a wheel above. */
  mode: "hood" | "two";
  wheelIn: number;
  /** Exit speed ÷ wheel surface speed (two wheels: ÷ the average surface speed). */
  exitFactor: number;
  /** Two wheels: top wheel speed ÷ bottom wheel speed. Under 1 = backspin, over 1 = topspin. */
  secondRatio: number;
  motorId: string;
  /** Motor turns per wheel turn. */
  ratio: number;
}

export interface ShotHood {
  adjustable: boolean;
  /** Launch angle above level when the hood is fixed. */
  angleDeg: number;
  minDeg: number;
  maxDeg: number;
  /** How an adjustable hood picks its angle. */
  pick: "forgiving" | "slowest";
}

export interface ShotMapInput {
  piece: GamePiece;
  goal: FlightGoal;
  wheels: ShotWheels;
  hood: ShotHood;
  releaseIn: number;
}

export interface ShotRow {
  /** Release point to the goal (top goal: to the middle of the opening). */
  distanceIn: number;
  ok: boolean;
  /** Why there is no shot. */
  why: string | null;
  angleDeg: number;
  exitFps: number;
  /** Bottom (or only) wheel. */
  wheelRpm: number;
  /** Top wheel, two-wheel shooters only. */
  wheel2Rpm: number | null;
  /** Fastest motor needed. */
  motorRpm: number;
  /** Backspin positive, topspin negative. For a disc or ring this is its flat spin. */
  spinRpm: number;
  timeS: number;
  /** Degrees below level at the goal. Negative = still rising. */
  entryDeg: number;
  /** RPM may be this much low, in %, and still score. */
  lowPct: number;
  /** RPM may be this much high, in %, and still score. */
  highPct: number;
  /** True when the window search stopped at its limit, so the real window is at least this wide. */
  lowCapped: boolean;
  highCapped: boolean;
  /** Needs more than 90 % of the motor's free speed. */
  overMotor: boolean;
}

export const MOTOR_HEADROOM = 0.9;
/** Widest RPM error the window search looks for, %. */
export const WINDOW_CAP_PCT = 32;

/** Bottom (or only) wheel RPM, and top wheel RPM, for an exit speed. */
export function wheelRpmFor(exitFps: number, w: ShotWheels): { wheelRpm: number; wheel2Rpm: number | null } {
  const share = w.mode === "two" ? (1 + w.secondRatio) / 2 : 1;
  const surface = (exitFps * 0.3048) / (Math.max(0.01, w.exitFactor) * share);
  const wheelRpm = surface / surfaceSpeedMPerSec(1, Math.max(0.5, w.wheelIn));
  return { wheelRpm, wheel2Rpm: w.mode === "two" ? wheelRpm * w.secondRatio : null };
}

const flatLie = (p: GamePiece) => pieceLies(p)[0]!.id;

/** The flight model's input for one distance, launch angle and exit speed. Spin comes from the wheels. */
export function shotFlightInput(input: ShotMapInput, distanceIn: number, angleDeg: number, exitFps: number): FlightInput {
  const { wheels: w, piece: g } = input;
  const piece = flightPiece(g);
  const flat = isFlat(piece.shape);
  const lie = flatLie(g);
  const rpm = wheelRpmFor(exitFps, w);
  const fw: FlightWheels = {
    mode: w.mode,
    motorRpm: rpm.wheelRpm * w.ratio,
    motorRpm2: (rpm.wheel2Rpm ?? 0) * w.ratio,
    ratio: w.ratio,
    wheelIn: w.wheelIn,
    tiltDeg: 0,
    slip: Math.max(0.01, w.exitFactor),
  };
  const spin = wheelLaunch(fw, piece.shape, squeezedIn(g, lie, flat ? "lr" : "tb"), "endover", lie);
  return {
    piece,
    goal: input.goal,
    place: { distanceIn, offsetIn: 0 },
    coefs: flightCoefs(),
    launch: {
      speedFps: exitFps,
      angleDeg,
      aimDeg: 0,
      releaseIn: input.releaseIn,
      backRpm: flat ? 0 : spin.backRpm,
      sideRpm: 0,
      axisRpm: flat ? spin.axisRpm : 0,
      lie,
      footballThrow: "endover",
      noseDeg: 0,
      rollDeg: 0,
      robotFwdFps: 0,
      robotLeftFps: 0,
    },
  };
}

/** Time step for solving: coarse enough to be quick, fine enough to agree with the drawing to a fraction of an inch. */
const DT = 1 / 120;
/** Speeds tried, ft/s, to find where the shot goes from short to long. */
const SCAN_FPS = [2, 6, 9, 12, 15, 19, 24, 30, 38, 48, 60, 76, 96, 120];

/** The lowest exit speed that puts the middle of the piece on the middle of the goal at this angle, or why there is none. */
function findSpeed(input: ShotMapInput, distanceIn: number, angleDeg: number): { fps: number } | { why: string } {
  const probe = shotFlightInput(input, distanceIn, angleDeg, 30);
  const { goal } = probe;
  const top = goal.shape === "top";
  const fits = goalPasses(probe.piece, goal);
  if (fits.outer !== "yes") return { why: fits.outer === "no" ? "This piece is too big for the goal." : "This piece only fits the goal held just right, and it is flown tumbling." };
  const tilt = top ? 0 : (goal.tiltDeg ?? 0);
  const inner = top || tilt || (fits.inner !== null && fits.inner !== "yes") ? null : goal.inner;
  const tx = distanceIn + (inner?.depthIn ?? 0);
  const tz = inner?.centreIn ?? goal.centreIn;
  const plane: TargetPlane = top ? { zDownIn: goal.centreIn } : tilt ? { leaning: { xIn: tx, zIn: tz, tiltDeg: tilt } } : { xIn: tx };
  const up = openingFrame(goal).up;
  /** Positive = long or high. Never reaching the goal plane counts as far short. */
  const error = (fps: number): number => {
    const c = crossTarget({ ...probe, launch: withSpeed(probe.launch, fps, true) }, plane, DT);
    if (!c) return -1e6;
    if (top) return c.x - tx;
    return tilt ? (c.x - tx) * up[0] + (c.z - tz) * up[2] : c.z - tz;
  };
  let below: number | null = null;
  for (const fps of SCAN_FPS) {
    if (error(fps) <= 0) {
      below = fps;
      continue;
    }
    if (below === null) return { why: "Too close: even a very slow shot goes past." };
    let lo = below;
    let hi = fps;
    while (hi - lo > 0.02) {
      const mid = (lo + hi) / 2;
      if (error(mid) <= 0) lo = mid;
      else hi = mid;
    }
    return { fps: (lo + hi) / 2 };
  }
  return { why: "Out of reach at this hood angle: no speed up to 120 ft/s gets there." };
}

const scores = (r: FlightResult) => r.result === "inner" || r.result === "outer";

/** How far the speed can be off in one direction (sign -1 or +1) and still score, in %. */
function errorWindow(shot: FlightInput, sign: 1 | -1): { pct: number; capped: boolean } {
  const ok = (pct: number) => scores(flyShot({ ...shot, launch: withSpeed(shot.launch, shot.launch.speedFps * (1 + (sign * pct) / 100), true) }, { frames: false, dt: DT }));
  let yes = 0;
  for (let pct = 0.5; pct <= WINDOW_CAP_PCT; pct *= 2) {
    if (ok(pct)) {
      yes = pct;
      continue;
    }
    let no = pct;
    for (let i = 0; i < 5; i += 1) {
      const m = (yes + no) / 2;
      if (ok(m)) yes = m;
      else no = m;
    }
    return { pct: yes, capped: false };
  }
  return { pct: yes, capped: true };
}

/** The shot at one launch angle, or why there is none. */
export function solveAtAngle(input: ShotMapInput, distanceIn: number, angleDeg: number, withWindow = true): ShotRow {
  const found = findSpeed(input, distanceIn, angleDeg);
  if ("why" in found) return noShot(distanceIn, angleDeg, found.why);
  const shot = shotFlightInput(input, distanceIn, angleDeg, found.fps);
  const flown = flyShot(shot, { frames: false, dt: DT });
  if (!scores(flown)) return noShot(distanceIn, angleDeg, "The middle of the piece can be aimed at the target, but the piece clips the goal on the way.");
  const { wheelRpm, wheel2Rpm } = wheelRpmFor(found.fps, input.wheels);
  const motorRpm = Math.max(wheelRpm, wheel2Rpm ?? 0) * input.wheels.ratio;
  const low = withWindow ? errorWindow(shot, -1) : { pct: 0, capped: false };
  const high = withWindow ? errorWindow(shot, 1) : { pct: 0, capped: false };
  return {
    distanceIn,
    ok: true,
    why: null,
    angleDeg,
    exitFps: found.fps,
    wheelRpm,
    wheel2Rpm,
    motorRpm,
    spinRpm: isFlat(shot.piece.shape) ? shot.launch.axisRpm : shot.launch.backRpm,
    timeS: flown.timeS,
    entryDeg: flown.arrivalDeg,
    lowPct: low.pct,
    highPct: high.pct,
    lowCapped: low.capped,
    highCapped: high.capped,
    overMotor: motorRpm > MOTOR_HEADROOM * getMotor(input.wheels.motorId).freeSpeedRPM,
  };
}

function noShot(distanceIn: number, angleDeg: number, why: string): ShotRow {
  return { distanceIn, ok: false, why, angleDeg, exitFps: 0, wheelRpm: 0, wheel2Rpm: null, motorRpm: 0, spinRpm: 0, timeS: 0, entryDeg: 0, lowPct: 0, highPct: 0, lowCapped: false, highCapped: false, overMotor: false };
}

/** Launch angles an adjustable hood is tried at. */
export function hoodAngles(hood: ShotHood): number[] {
  if (!hood.adjustable) return [hood.angleDeg];
  const lo = Math.min(hood.minDeg, hood.maxDeg);
  const hi = Math.max(hood.minDeg, hood.maxDeg);
  const steps = Math.min(8, Math.max(1, Math.round((hi - lo) / 5)));
  return hi - lo < 0.5 ? [lo] : Array.from({ length: steps + 1 }, (_, i) => lo + ((hi - lo) * i) / steps);
}

/**
 * One row of the map. An adjustable hood tries its range: "forgiving" takes the angle that allows the most RPM error
 * (staying near the last row's angle when several are about as good), "slowest" the one with the least wheel speed.
 * A shot the motor can hold always beats one it cannot.
 */
export function solveShot(input: ShotMapInput, distanceIn: number, previousAngle: number | null = null): ShotRow {
  const forgiving = input.hood.adjustable && input.hood.pick === "forgiving";
  const rows = hoodAngles(input.hood).map((a) => solveAtAngle(input, distanceIn, a, forgiving || !input.hood.adjustable));
  let ok = rows.filter((r) => r.ok);
  if (ok.length === 0) return { ...rows[0]!, why: input.hood.adjustable ? `No shot at any hood angle. ${rows[rows.length - 1]!.why ?? ""}` : rows[0]!.why };
  if (ok.some((r) => !r.overMotor)) ok = ok.filter((r) => !r.overMotor);
  if (!input.hood.adjustable) return ok[0]!;
  if (input.hood.pick === "slowest") {
    const slow = ok.reduce((a, b) => (b.exitFps < a.exitFps ? b : a));
    return solveAtAngle(input, distanceIn, slow.angleDeg);
  }
  const margin = (r: ShotRow) => Math.min(r.lowPct, r.highPct);
  const top = Math.max(...ok.map(margin));
  const good = ok.filter((r) => margin(r) >= top * 0.9);
  const near = previousAngle ?? good.reduce((a, b) => (margin(b) > margin(a) ? b : a)).angleDeg;
  return good.reduce((a, b) => (Math.abs(b.angleDeg - near) < Math.abs(a.angleDeg - near) ? b : a));
}

export function solveShotMap(input: ShotMapInput, distancesIn: number[], onRow?: (row: ShotRow, index: number) => void): ShotRow[] {
  let previous: number | null = null;
  return distancesIn.map((d, i) => {
    const row = solveShot(input, d, previous);
    if (row.ok) previous = row.angleDeg;
    onRow?.(row, i);
    return row;
  });
}

export function distanceSteps(fromIn: number, toIn: number, count: number): number[] {
  const lo = Math.max(12, Math.min(fromIn, toIn));
  const hi = Math.min(900, Math.max(fromIn, toIn, lo));
  const n = Math.max(2, Math.min(30, Math.round(count)));
  return hi - lo < 1 ? [lo] : Array.from({ length: n }, (_, i) => lo + ((hi - lo) * i) / (n - 1));
}

export interface ShotTableValue {
  wheelRpm: number;
  wheel2Rpm: number | null;
  angleDeg: number;
  timeS: number;
  /** True when the distance is outside the table, so the end row is used. */
  outside: boolean;
}

/** Linear interpolation between the rows that have a shot, holding the end rows outside them (as WPILib's table does). */
export function lookupShot(rows: ShotRow[], distanceIn: number): ShotTableValue | null {
  const t = rows.filter((r) => r.ok).sort((a, b) => a.distanceIn - b.distanceIn);
  if (t.length === 0) return null;
  const first = t[0]!;
  const last = t[t.length - 1]!;
  const outside = distanceIn < first.distanceIn - 1e-6 || distanceIn > last.distanceIn + 1e-6;
  const i = t.findIndex((r) => r.distanceIn >= distanceIn);
  const b = i < 0 ? last : t[i]!;
  const a = i <= 0 ? b : t[i - 1]!;
  const f = b.distanceIn > a.distanceIn ? (distanceIn - a.distanceIn) / (b.distanceIn - a.distanceIn) : 0;
  const mix = (x: number, y: number) => x + (y - x) * f;
  return {
    wheelRpm: mix(a.wheelRpm, b.wheelRpm),
    wheel2Rpm: a.wheel2Rpm === null || b.wheel2Rpm === null ? null : mix(a.wheel2Rpm, b.wheel2Rpm),
    angleDeg: mix(a.angleDeg, b.angleDeg),
    timeS: mix(a.timeS, b.timeS),
    outside,
  };
}

// ---------------------------------------------------------------- two wheels: speed and spin

export interface ShotSpinSetup {
  wheelIn: number;
  pieceIn: number;
  exitFactor: number;
}

export interface ShotSpinResult {
  exitFps: number;
  /** Backspin positive (bottom wheel faster), topspin negative. */
  spinRpm: number;
  /** r × ω ÷ v, without sign. */
  spinRatio: number;
}

const spinRatioOf = (exitMps: number, spinRpm: number, pieceIn: number) => (exitMps > 1e-9 ? ((pieceIn * 0.0254) / 2) * ((Math.abs(spinRpm) * 2 * Math.PI) / 60) / exitMps : 0);

/** Exit speed is the average of the two surface speeds; spin is their difference over the piece diameter (both × the exit factor). */
export function spinFromWheels(bottomRpm: number, topRpm: number, s: ShotSpinSetup): ShotSpinResult {
  const v1 = surfaceSpeedMPerSec(bottomRpm, s.wheelIn) * s.exitFactor;
  const v2 = surfaceSpeedMPerSec(topRpm, s.wheelIn) * s.exitFactor;
  const exit = (v1 + v2) / 2;
  const spinRpm = (((v1 - v2) / (Math.max(0.5, s.pieceIn) * 0.0254)) * 60) / (2 * Math.PI);
  return { exitFps: exit / 0.3048, spinRpm, spinRatio: spinRatioOf(exit, spinRpm, s.pieceIn) };
}

/** The two wheel speeds that give this exit speed and spin. A negative RPM means that wheel would have to run backwards. */
export function wheelsFromSpin(exitFps: number, spinRpm: number, s: ShotSpinSetup): { bottomRpm: number; topRpm: number; spinRatio: number } {
  const exit = exitFps * 0.3048;
  const half = (((spinRpm * 2 * Math.PI) / 60) * Math.max(0.5, s.pieceIn) * 0.0254) / 2;
  const perRpm = surfaceSpeedMPerSec(1, Math.max(0.5, s.wheelIn)) * Math.max(0.01, s.exitFactor);
  return { bottomRpm: (exit + half) / perRpm, topRpm: (exit - half) / perRpm, spinRatio: spinRatioOf(exit, spinRpm, s.pieceIn) };
}

// ---------------------------------------------------------------- export

const m = (inches: number) => (inches * 0.0254).toFixed(3);

/** Robot code: one lookup table per value, keyed by distance in metres. Rows with no shot, or past the motor limit, are left out. */
export function shotMapJava(rows: ShotRow[], twoWheels: boolean, adjustable: boolean): string {
  const good = rows.filter((r) => r.ok && !r.overMotor);
  const table = (name: string, value: (r: ShotRow) => string) =>
    [`private static final InterpolatingDoubleTreeMap ${name} = new InterpolatingDoubleTreeMap();`, "static {", ...good.map((r) => `  ${name}.put(${m(r.distanceIn)}, ${value(r)});`), "}"].join("\n");
  const parts = [
    "// Starting values from a model, not measurements. Replace each row with what scores on the real robot.",
    "// Key: distance in metres from the release point to the goal. RPM is at the wheel, not the motor.",
    "// Phoenix 6 wants rotations per second: divide the RPM by 60.",
    "// Needs WPILib's InterpolatingDoubleTreeMap (let your IDE add the import).",
  ];
  if (good.length === 0) return [...parts, "// No usable rows: check the warnings on the page."].join("\n");
  parts.push(table(twoWheels ? "BOTTOM_RPM" : "WHEEL_RPM", (r) => r.wheelRpm.toFixed(0)));
  if (twoWheels) parts.push(table("TOP_RPM", (r) => (r.wheel2Rpm ?? 0).toFixed(0)));
  if (adjustable) parts.push(table("LAUNCH_ANGLE_DEG", (r) => r.angleDeg.toFixed(1)));
  parts.push(table("FLIGHT_TIME_S", (r) => r.timeS.toFixed(3)));
  return parts.join("\n\n");
}

export function shotMapCsv(rows: ShotRow[]): string {
  const head = "distance_in,distance_m,shot,launch_angle_deg,exit_speed_fps,wheel_rpm,top_wheel_rpm,motor_rpm,spin_rpm,flight_time_s,entry_angle_deg,rpm_low_pct,rpm_high_pct,over_motor_limit";
  const lines = rows.map((r) =>
    r.ok
      ? [r.distanceIn.toFixed(1), m(r.distanceIn), "yes", r.angleDeg.toFixed(1), r.exitFps.toFixed(2), r.wheelRpm.toFixed(0), r.wheel2Rpm?.toFixed(0) ?? "", r.motorRpm.toFixed(0), r.spinRpm.toFixed(0), r.timeS.toFixed(3), r.entryDeg.toFixed(1), r.lowPct.toFixed(1), r.highPct.toFixed(1), r.overMotor ? "yes" : "no"].join(",")
      : [r.distanceIn.toFixed(1), m(r.distanceIn), "no", "", "", "", "", "", "", "", "", "", "", ""].join(","),
  );
  return [head, ...lines].join("\n") + "\n";
}

/** Used by the labs to warn about pieces the model flies tumbling. */
export const flightIsRough = (p: GamePiece): boolean => isTumbling(flightPiece(p).shape);
