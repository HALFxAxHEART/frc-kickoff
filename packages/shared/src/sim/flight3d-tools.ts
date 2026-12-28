/** Things built on the 3D flight: wheels to launch speed, find the shot, forgiveness map, repeated shots. */
import { crossTarget, flyShot, goalPasses, openingFrame, isFlat, isTumbling, type FlightInput, type FlightLaunch, type FlightResult, type FlightResultKind, type FlightShape, type FootballThrow } from "./flight3d";
import { DEFAULT_SLIP, surfaceSpeedMPerSec } from "./shooter";

export * from "./flight3d";

// ---------------------------------------------------------------- wheels

/** hood: one wheel and a hood. two: a wheel below and above. tilted: two side wheels tilted. side: a wheel each side. */
export type FlightWheelMode = "hood" | "two" | "tilted" | "side";

export interface FlightWheels {
  mode: FlightWheelMode;
  motorRpm: number;
  /** Second wheel's motor (two: the top wheel; side: the right wheel). */
  motorRpm2: number;
  /** Motor turns per wheel turn. */
  ratio: number;
  wheelIn: number;
  tiltDeg: number;
  /** 0 = use the default for the layout (same numbers as the wheels tab). */
  slip: number;
}

export interface WheelLaunch {
  speedFps: number;
  backRpm: number;
  sideRpm: number;
  axisRpm: number;
  slip: number;
  warnings: string[];
}

/** `pieceDiaIn` is the size the wheels squeeze (see `grippedIn`). `lie` matters for a disc on edge. */
export function wheelLaunch(w: FlightWheels, shape: FlightShape, pieceDiaIn: number, footballThrow: FootballThrow, lie = ""): WheelLaunch {
  const slip = w.slip > 0 ? w.slip : DEFAULT_SLIP[w.mode === "hood" ? "hood" : "two"];
  const ratio = Math.max(0.1, w.ratio);
  const v1 = surfaceSpeedMPerSec(w.motorRpm / ratio, w.wheelIn);
  const v2 = surfaceSpeedMPerSec(w.motorRpm2 / ratio, w.wheelIn);
  const d = Math.max(0.5, pieceDiaIn) * 0.0254;
  const rpm = (radS: number) => (radS * 60) / (2 * Math.PI);
  const tilt = w.mode === "tilted" ? (w.tiltDeg * Math.PI) / 180 : 0;
  const exit = w.mode === "hood" ? v1 * slip : w.mode === "tilted" ? v1 * Math.cos(tilt) * slip : ((v1 + v2) / 2) * slip;
  const flat = isFlat(shape);
  const tumbling = isTumbling(shape);
  // a disc leaving on edge like a wheel is spun by rollers above and below, not beside it
  const onEdge = flat && lie === "rolling";
  const out: WheelLaunch = { speedFps: exit / 0.3048, backRpm: 0, sideRpm: 0, axisRpm: 0, slip, warnings: [] };
  const hoodSpin = rpm((2 * exit) / d);
  const diffSpin = rpm(((v1 - v2) * slip) / d);
  if (w.mode === "hood") {
    // a disc or ring lies flat, so wheel on one side and rail on the other spins it like a frisbee
    if (flat) out.axisRpm = hoodSpin;
    else out.backRpm = hoodSpin;
  } else if (w.mode === "two") {
    if (onEdge) out.axisRpm = diffSpin;
    else if (flat) out.warnings.push("Wheels above and below would flip a disc or ring instead of spinning it flat. Use side wheels.");
    else out.backRpm = diffSpin;
  } else if (w.mode === "side") {
    if (flat) out.axisRpm = diffSpin;
    else if (shape === "ball" || tumbling) out.sideRpm = -diffSpin;
    else if (Math.abs(diffSpin) > 1) out.warnings.push("Unequal side wheels would yaw a football. That is not modelled: use equal speeds, or the tilted layout for a spiral.");
  } else {
    if (flat) out.warnings.push("Tilted wheels would roll a disc or ring over. Use side wheels.");
    else if (tumbling) out.warnings.push("Tilted wheels do not spiral this shape here. It is flown tumbling.");
    else out.axisRpm = rpm((v1 * Math.sin(tilt) * slip) / (d / 2));
  }
  if (shape === "football") {
    if (footballThrow === "spiral" && w.mode !== "tilted") out.warnings.push("Only the tilted side wheels give a spiral. These wheels give little or none.");
    if (footballThrow !== "spiral" && w.mode === "tilted") out.warnings.push("Tilted wheels make a spiral: set the throw to Spiral.");
  }
  if (slip > 1) out.warnings.push("Exit speed above wheel surface speed is not possible.");
  if (w.mode === "hood" && slip > 0.5) out.warnings.push("One wheel against a fixed hood cannot pass 50 % of surface speed.");
  return out;
}

// ---------------------------------------------------------------- change speed

/** The same shot at another speed. With wheels, spin comes from the wheels, so it scales with the speed. */
export function withSpeed(launch: FlightLaunch, speedFps: number, spinFollows: boolean): FlightLaunch {
  const k = spinFollows && launch.speedFps > 0 ? speedFps / launch.speedFps : 1;
  return { ...launch, speedFps, backRpm: launch.backRpm * k, sideRpm: launch.sideRpm * k, axisRpm: launch.axisRpm * k };
}

// ---------------------------------------------------------------- find the shot

export interface FoundShot {
  angleDeg: number;
  speedFps: number;
  aimDeg: number;
  result: FlightResultKind;
}

export interface FindShot {
  /** Shots that put the centre of the piece on the aim point and score. Best first. */
  shots: FoundShot[];
  /** Why there is nothing, in plain words. */
  why: string | null;
  /** True when the goal has an inner goal the piece cannot pass, so the outer opening was aimed at. */
  outerOnly: boolean;
}

export function findShot(input: FlightInput, solve: "angle" | "speed", spinFollows: boolean): FindShot {
  const { goal, place } = input;
  const top = goal.shape === "top";
  const fits = goalPasses(input.piece, goal);
  const outerOnly = fits.inner !== null && fits.inner !== "yes";
  if (fits.outer !== "yes")
    return {
      shots: [],
      outerOnly,
      why:
        fits.outer === "no"
          ? "This piece is too big for the goal. It does not fit however it is held."
          : "It would only fit held just right. It is flown tumbling here, so there is no sure shot through this goal.",
    };
  const tilt = top ? 0 : (goal.tiltDeg ?? 0);
  const inner = top || outerOnly || tilt ? null : goal.inner;
  const tx = place.distanceIn + (inner?.depthIn ?? 0);
  const ty = -place.offsetIn;
  const tz = inner?.centreIn ?? goal.centreIn;
  const plane = top ? { zDownIn: goal.centreIn } : tilt ? { leaning: { xIn: tx, zIn: tz, tiltDeg: tilt } } : { xIn: tx };
  const up = openingFrame(goal).up;

  const launchFor = (v: number, aim: number): FlightLaunch =>
    solve === "angle" ? { ...input.launch, angleDeg: v, aimDeg: aim } : { ...withSpeed(input.launch, v, spinFollows), aimDeg: aim };
  /** Positive = high (top goal: long). Never reaching the plane counts as far short. */
  const error = (v: number, aim: number): number => {
    const c = crossTarget({ ...input, launch: launchFor(v, aim) }, plane);
    if (!c) return -1e6;
    if (top) return c.x - tx;
    return tilt ? (c.x - tx) * up[0] + (c.z - tz) * up[2] : c.z - tz;
  };

  const lo = solve === "angle" ? 2 : 6;
  const hi = solve === "angle" ? 86 : 120;
  const step = solve === "angle" ? 2 : 3;
  const bisect = (a: number, b: number, aim: number): number | null => {
    let fa = error(a, aim);
    for (let i = 0; i < 30; i += 1) {
      const m = (a + b) / 2;
      const fm = error(m, aim);
      if (fa <= 0 === fm <= 0) {
        a = m;
        fa = fm;
      } else b = m;
    }
    const x = (a + b) / 2;
    return Math.abs(error(x, aim)) < 0.5 ? x : null;
  };

  const found: FoundShot[] = [];
  let clipped = false;
  let prev = error(lo, input.launch.aimDeg);
  for (let v = lo + step; v <= hi; v += step) {
    const next = error(v, input.launch.aimDeg);
    if (prev <= 0 !== next <= 0) {
      let aim = input.launch.aimDeg;
      let x = bisect(v - step, v, aim);
      // correct the aim for sideways drift, then solve again close to the first answer
      for (let i = 0; i < 3 && x !== null; i += 1) {
        const c = crossTarget({ ...input, launch: launchFor(x, aim) }, plane);
        if (!c || Math.abs(c.y - ty) < 0.05) break;
        aim += (Math.atan2(ty - c.y, c.x) * 180) / Math.PI;
        x = bisect(Math.max(lo, x - step), Math.min(hi, x + step), aim);
      }
      if (x !== null) {
        const launch = launchFor(x, aim);
        const r = flyShot({ ...input, launch }, { frames: false });
        if (r.result === "inner" || r.result === "outer") found.push({ angleDeg: launch.angleDeg, speedFps: launch.speedFps, aimDeg: aim, result: r.result });
        else clipped = true;
      }
    }
    prev = next;
  }
  found.sort((a, b) => (a.result === b.result ? a.angleDeg - b.angleDeg || a.speedFps - b.speedFps : a.result === "inner" ? -1 : 1));
  return {
    outerOnly,
    shots: found,
    why: found.length
      ? null
      : clipped
        ? "The middle of the piece can be aimed at the target, but the piece clips the goal on the way."
        : solve === "angle"
          ? "Cannot reach: no launch angle gets there at this speed."
          : "Cannot reach: no speed up to 120 ft/s gets there at this angle. A light, big piece loses speed fast: move closer or change the angle.",
  };
}

// ---------------------------------------------------------------- forgiveness map

export function flightMapCell(input: FlightInput, angleDeg: number, speedFps: number, spinFollows: boolean): FlightResultKind {
  const launch = { ...withSpeed(input.launch, speedFps, spinFollows), angleDeg };
  return flyShot({ ...input, launch }, { frames: false, dt: 1 / 200 }).result;
}

// ---------------------------------------------------------------- repeated shots

export interface ShotSpread {
  /** Standard deviations. */
  speedPct: number;
  angleDeg: number;
  aimDeg: number;
  spinPct: number;
}

/** Small seeded random number generator (mulberry32): the same seed gives the same shots. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface SpreadRun {
  shots: Pick<FlightResult, "result" | "hit">[];
  inner: number;
  outer: number;
  miss: number;
  averagePoints: number;
}

export function repeatShots(input: FlightInput, spread: ShotSpread, seed: number, count: number, points: { inner: number; outer: number }): SpreadRun {
  const rand = seededRandom(seed);
  const bell = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
  const run: SpreadRun = { shots: [], inner: 0, outer: 0, miss: 0, averagePoints: 0 };
  const base = input.launch;
  for (let i = 0; i < count; i += 1) {
    const speed = 1 + (bell() * spread.speedPct) / 100;
    const angle = bell() * spread.angleDeg;
    const aim = bell() * spread.aimDeg;
    const spin = 1 + (bell() * spread.spinPct) / 100;
    const launch: FlightLaunch = {
      ...base,
      speedFps: base.speedFps * speed,
      angleDeg: base.angleDeg + angle,
      aimDeg: base.aimDeg + aim,
      backRpm: base.backRpm * spin,
      sideRpm: base.sideRpm * spin,
      axisRpm: base.axisRpm * spin,
    };
    const r = flyShot({ ...input, launch }, { frames: false, dt: 1 / 240 });
    run.shots.push({ result: r.result, hit: r.hit });
    if (r.result === "inner") run.inner += 1;
    else if (r.result === "outer") run.outer += 1;
    else run.miss += 1;
  }
  run.averagePoints = count > 0 ? (run.inner * points.inner + run.outer * points.outer) / count : 0;
  return run;
}

// ---------------------------------------------------------------- a bit off

export interface ErrorShot {
  /** Short label for the drawing: "+1°", "−0.5 ft/s". */
  label: string;
  kind: "angle" | "speed";
  /** "Too fast by 0.5 ft/s". */
  cause: string;
  result: FlightResult;
}

/** The same shot thrown a bit steeper, flatter, faster and slower. Zero errors are left out. */
export function errorShots(input: FlightInput, angleDeg: number, speedFps: number, spinFollows: boolean): ErrorShot[] {
  const { launch } = input;
  const fly = (changed: FlightLaunch) => flyShot({ ...input, launch: changed });
  const out: ErrorShot[] = [];
  if (angleDeg > 0)
    for (const sign of [1, -1])
      out.push({ kind: "angle", label: `${sign > 0 ? "+" : "−"}${angleDeg}°`, cause: `${sign > 0 ? "Too steep" : "Too flat"} by ${angleDeg}°`, result: fly({ ...launch, angleDeg: launch.angleDeg + sign * angleDeg }) });
  if (speedFps > 0)
    for (const sign of [1, -1])
      out.push({
        kind: "speed",
        label: `${sign > 0 ? "+" : "−"}${speedFps} ft/s`,
        cause: `${sign > 0 ? "Too fast" : "Too slow"} by ${speedFps} ft/s`,
        result: fly(withSpeed(launch, Math.max(0, launch.speedFps + sign * speedFps), spinFollows)),
      });
  return out;
}

// ---------------------------------------------------------------- range at this angle

export const RANGE_MIN_IN = 12;
export const RANGE_MAX_IN = 900;

/** Every stretch of distances (inches, from the release to the goal) from which this shot scores, nearest first. */
export function scoringRanges(input: FlightInput, stepIn = 3): [number, number][] {
  const scores = (distanceIn: number): boolean => {
    const r = flyShot({ ...input, place: { ...input.place, distanceIn } }, { frames: false, dt: 1 / 200 }).result;
    return r === "inner" || r === "outer";
  };
  /** The last distance that scores, between one that does and one that does not. */
  const edge = (yes: number, no: number): number => {
    for (let i = 0; i < 6; i += 1) {
      const m = (yes + no) / 2;
      if (scores(m)) yes = m;
      else no = m;
    }
    return yes;
  };
  // the distance being shot is tried too, so a very narrow window around it is not stepped over
  const at = [input.place.distanceIn];
  for (let d = RANGE_MIN_IN; d <= RANGE_MAX_IN; d += stepIn) at.push(d);
  at.sort((a, b) => a - b);
  const ranges: [number, number][] = [];
  let start: number | null = null;
  let before = RANGE_MIN_IN;
  for (const d of at) {
    const yes = scores(d);
    if (yes && start === null) start = d === before ? d : edge(d, before);
    if (!yes && start !== null) {
      ranges.push([start, edge(before, d)]);
      start = null;
    }
    before = d;
  }
  if (start !== null) ranges.push([start, before]);
  return ranges;
}
