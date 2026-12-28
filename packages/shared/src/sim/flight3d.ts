/**
 * 3D flight of a thrown or launched piece: gravity, drag and lift, stepped with fixed-step RK4.
 *
 * Frame: x forward (from the release point toward the goal wall), y left, z up from the carpet.
 * Inputs are in team units (in, lb, ft/s, RPM); the physics runs in SI and results come back in inches.
 *
 * What is left out: spin slowing down in the air, the slow sideways drift of a spinning disc or spiral,
 * wind, bouncing, and the inside walls of a goal.
 *
 * Pipes, boxes and cones are treated as tumbling: drag from the mean area over all directions (surface area / 4,
 * Cauchy's formula, exact for convex shapes), no lift, and they must fit a goal at their longest size (bounding sphere).
 */
import { OWN_PIECE_ID, findPiece, lieOf, pieceLies, type GamePiece } from "./game-pieces";
import { outlineExtent } from "./outline";

const IN = 0.0254;
const LB = 0.453592;
const FT = 0.3048;
const G = 9.81;
const RAD = Math.PI / 180;

export type Vec3 = [number, number, number];

const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: Vec3): number => Math.sqrt(dot(a, a));
const unit = (a: Vec3): Vec3 => {
  const l = len(a);
  return l > 1e-12 ? mul(a, 1 / l) : [0, 0, 0];
};
/** Rotates v about the unit axis k by `rad` (Rodrigues). */
const rotate = (v: Vec3, k: Vec3, rad: number): Vec3 => {
  const c = Math.cos(rad);
  return add(add(mul(v, c), mul(cross(k, v), Math.sin(rad))), mul(k, dot(k, v) * (1 - c)));
};

// ---------------------------------------------------------------- coefficients

export type FlightCoefKind = "measured" | "estimate";

export interface FlightCoef {
  value: number;
  label: string;
  source: string;
  kind: FlightCoefKind;
}

const coef = (value: number, label: string, kind: FlightCoefKind, source: string): FlightCoef => ({ value, label, kind, source });

const KB = "Team knowledge base, shooter chapter sections 2.3 and 2.4";
const ALAM = "Alam et al., A study of aerodynamic drag of American footballs, ICME 2011 (RMIT wind tunnel, frontal circle area)";
const HUMMEL =
  "Hummel (UC Davis thesis, 2003) flying disc fit, as copied in github.com/loopvoid/Frisbee (thesis itself not read). Angle in radians; zero-drag angle in degrees";

export const FLIGHT_COEFS = {
  airDensity: coef(1.2, "Air density (kg/m³)", "measured", "Room air at about 20 °C near sea level"),
  ballCd: coef(0.47, "Ball: drag", "estimate", `${KB}: value for a smooth sphere, fuzz and dimples differ`),
  ballClLow: coef(0.2, "Ball: lift at spin ratio 0.2", "estimate", `${KB} (lift 0.2 to 0.4 for spin ratio 0.2 to 1)`),
  ballClHigh: coef(0.4, "Ball: lift at spin ratio 1 and above", "estimate", KB),
  footCdNose: coef(0.19, "Football: drag nose first", "measured", `${ALAM}: 0.19 to 0.20 on American footballs. Watts and Moore 2003 measured 0.05 to 0.06 on a smooth foam ball`),
  footCdSide: coef(0.76, "Football: drag side on", "measured", `${ALAM}: 0.75 to 0.78`),
  footLift: coef(0.57, "Football: lift factor at an angle", "estimate", "Side-on drag minus nose-on drag, times sin² cos of the nose angle. Not measured"),
  footMoment: coef(0.33, "Football: tipping moment slope", "estimate", "Moment 0.165 sin(2 × angle), Dzielski, ASME Open J. Engineering 2022, taken from a search summary (paper not read); length used as reference"),
  footMagnusEnd: coef(0.5, "Football: end over end lift, share of a ball's", "estimate", "Our guess"),
  footTumbleRps: coef(2, "Football: tumble rate when spin is too low (rev/s)", "estimate", "Our guess"),
  discCl0: coef(0.1, "Disc: lift at zero angle", "measured", HUMMEL),
  discClA: coef(1.4, "Disc: lift per radian of angle", "measured", HUMMEL),
  discCd0: coef(0.08, "Disc: lowest drag", "measured", HUMMEL),
  discCdA: coef(2.72, "Disc: drag growth with angle²", "measured", HUMMEL),
  discAlpha0: coef(-4, "Disc: angle of lowest drag (degrees)", "measured", HUMMEL),
  discCdMax: coef(1.15, "Disc: most drag, flat to the air", "estimate", "A flat plate; our cap past the measured range"),
  discWobble: coef(0.25, "Disc: wobbles below this spin ratio", "estimate", "Our guess (spin ratio = rim speed ÷ flight speed)"),
  discTumble: coef(0.1, "Disc: tumbles below this spin ratio", "estimate", "Our guess"),
  ringLift: coef(0.8, "Ring: lift, share of the disc's", "estimate", "Our guess. The ring has a hole and is soft; no wind tunnel data used. Area is the foam only, not the hole"),
  ringCd0: coef(0.12, "Ring: lowest drag", "estimate", "Our guess: thicker than a disc"),
  tumbleCd: coef(1, "Pipe, box, cone: drag while tumbling", "estimate", "Our guess, on the mean area over all directions (surface area ÷ 4). Not measured"),
} satisfies Record<string, FlightCoef>;

export type FlightCoefKey = keyof typeof FLIGHT_COEFS;
export type FlightCoefValues = Record<FlightCoefKey, number>;

export function flightCoefs(changes: Partial<Record<string, number>> = {}): FlightCoefValues {
  const out = {} as FlightCoefValues;
  for (const key of Object.keys(FLIGHT_COEFS) as FlightCoefKey[]) out[key] = changes[key] ?? FLIGHT_COEFS[key].value;
  return out;
}

// ---------------------------------------------------------------- pieces

export type FlightShape = "ball" | "football" | "disc" | "ring" | "pipe" | "box" | "cone";

/** What the air and the goal see of a game piece. Build one with `flightPiece`. */
export interface FlightPiece {
  shape: FlightShape;
  /** Across: ball diameter, football width, disc or ring outer diameter, pipe diameter, box width, cone base width. */
  diaIn: number;
  /** Football, pipe, box: length. Cone: height. */
  lengthIn: number;
  /** Disc and ring: thickness. Box: height. Cone: tip width. */
  thickIn: number;
  /** Ring and pipe: hole diameter. */
  holeIn: number;
  massLb: number;
  /** Box only: how round its edges are (radius). */
  cornerIn?: number;
}

export const isTumbling = (shape: FlightShape): boolean => shape === "pipe" || shape === "box" || shape === "cone";
export const isFlat = (shape: FlightShape): boolean => shape === "disc" || shape === "ring";

/** The flight view of a piece from the shared list. */
export function flightPiece(g: GamePiece): FlightPiece {
  const base = { massLb: g.weightLb, holeIn: 0, lengthIn: g.lengthIn, thickIn: g.heightIn, diaIn: g.widthIn };
  switch (g.kind) {
    case "ball":
      return { ...base, shape: "ball", diaIn: g.lengthIn };
    case "football":
      return { ...base, shape: "football" };
    case "disc":
      return { ...base, shape: g.holeIn > 0 ? "ring" : "disc", lengthIn: g.widthIn, holeIn: g.holeIn };
    case "tube":
      return { ...base, shape: "pipe", holeIn: g.holeIn };
    case "box": {
      const side = pieceLies(g)[0]!.side;
      return { ...base, shape: "box", cornerIn: side.kind === "poly" ? side.corner : 0 };
    }
    case "cone":
      return { ...base, shape: "cone" };
  }
}

/** Furthest point from the middle of a tumbling piece, inches. */
export function boundingRadiusIn(pc: FlightPiece): number {
  if (pc.shape === "box") {
    const half = [pc.lengthIn / 2, pc.diaIn / 2, pc.thickIn / 2];
    const r = Math.min(pc.cornerIn ?? 0, ...half);
    return Math.hypot(...half.map((h) => h - r)) + r;
  }
  // a cone has a square base plate, so its corners stick out furthest
  if (pc.shape === "cone") return Math.hypot(pc.lengthIn / 2, (pc.diaIn / 2) * Math.SQRT2);
  if (pc.shape === "pipe") return Math.hypot(pc.lengthIn / 2, pc.diaIn / 2);
  if (pc.shape === "football") return Math.max(pc.lengthIn, pc.diaIn) / 2;
  return pc.diaIn / 2;
}

/** Surface of the closed shape around a pipe, box or cone, square inches. The mean area a tumbling one shows is a quarter of it. */
export function surfaceAreaIn2(pc: FlightPiece): number {
  const R = pc.diaIn / 2;
  if (pc.shape === "box") {
    const r = Math.min(pc.cornerIn ?? 0, pc.lengthIn / 2, R, pc.thickIn / 2);
    const [a, b, c] = [pc.lengthIn - 2 * r, pc.diaIn - 2 * r, pc.thickIn - 2 * r];
    return 2 * (a * b + b * c + c * a) + 2 * Math.PI * r * (a + b + c) + 4 * Math.PI * r * r;
  }
  if (pc.shape === "cone") {
    const rt = Math.min(pc.thickIn, pc.diaIn) / 2;
    return Math.PI * (R * R + rt * rt + (R + rt) * Math.hypot(R - rt, pc.lengthIn));
  }
  return 2 * Math.PI * R * R + 2 * Math.PI * R * pc.lengthIn;
}

/**
 * The size a pair of rollers squeezes, inches, read off the drawn outline. "tb" = a wheel under it and something above,
 * "lr" = a wheel on each side.
 */
export function squeezedIn(g: GamePiece, lie: string, grip: "tb" | "lr"): number {
  const pose = lieOf(g, lie);
  const e = outlineExtent(grip === "tb" ? pose.side : pose.top, 0);
  return Math.round((e.up + e.down) * 1e4) / 1e4;
}

// ---------------------------------------------------------------- settings saved before the shared piece list

/** What the flight tab used to store as its piece. */
export interface OldFlightPiece {
  shape: "ball" | "football" | "disc" | "ring";
  diaIn: number;
  lengthIn: number;
  thickIn: number;
  holeIn: number;
  massLb: number;
}

const OLD_IDS: Record<string, string> = { powercell: "powercell-2020", cargo: "cargo-2022", fuel: "fuel-2026", basket: "basketball", football: "football", amfootball: "amfootball", disc: "disc-2013", ring: "note-2024" };
const OLD_SHAPE_IDS: Record<OldFlightPiece["shape"], string> = { ball: "powercell-2020", football: "football", disc: "disc-2013", ring: "note-2024" };

/** Turns an old stored piece into a shared one, keeping its old sizes and weight so the shot comes out the same. */
export function upgradeFlightPiece(oldId: string, old: OldFlightPiece): GamePiece {
  const known = findPiece(OLD_IDS[oldId] ?? "");
  const base = known ?? findPiece(OLD_SHAPE_IDS[old.shape])!;
  const size = (v: number) => Math.min(40, Math.max(0.1, v));
  const dia = size(old.diaIn);
  const flat = old.shape === "disc" || old.shape === "ring";
  return {
    ...base,
    ...(known ? {} : { id: OWN_PIECE_ID, name: "My own piece", note: "Your own numbers.", weightKnown: true, bends: false }),
    kind: flat ? "disc" : old.shape === "football" ? "football" : "ball",
    lengthIn: old.shape === "football" ? size(old.lengthIn) : dia,
    widthIn: dia,
    heightIn: flat ? size(old.thickIn) : dia,
    holeIn: old.shape === "ring" ? Math.min(old.holeIn, dia * 0.95) : 0,
    weightLb: old.massLb,
  };
}

export type Passes = "yes" | "lined-up" | "no";

// ---------------------------------------------------------------- goals

export type FlightGoalShape = "hexagon" | "rect" | "circle" | "top";

export interface FlightGoal {
  /** hexagon (flat top and bottom), rect, circle: an opening in a wall. top: a round opening facing up. */
  shape: FlightGoalShape;
  /** Hexagon: height across the flats. Rect and circle: width. Top: diameter. */
  widthIn: number;
  /** Rect only. */
  heightIn: number;
  /** Centre height above carpet (top: height of the rim). */
  centreIn: number;
  inner: { diaIn: number; depthIn: number; centreIn: number } | null;
}

export interface FlightGoalPreset {
  id: string;
  label: string;
  goal: FlightGoal;
  innerPoints: number;
  outerPoints: number;
  note: string;
}

export const FLIGHT_GOALS: FlightGoalPreset[] = [
  {
    id: "2020",
    label: "2020 style: outer goal with an inner goal",
    goal: { shape: "hexagon", widthIn: 30, heightIn: 30, centreIn: 98.25, inner: { diaIn: 13, depthIn: 29.25, centreIn: 98.25 } },
    innerPoints: 3,
    outerPoints: 2,
    note: "Checked against the 2020 manual (section 3 sizes, section 4 teleop points).",
  },
  {
    id: "2022",
    label: "2022 style: round opening on top",
    goal: { shape: "top", widthIn: 48, heightIn: 48, centreIn: 104, inner: null },
    innerPoints: 0,
    outerPoints: 2,
    note: "48 in across at 104 in, from the 2022 manual. Points from memory. Distance is to the middle of the opening.",
  },
  {
    id: "window",
    label: "Rectangle window",
    goal: { shape: "rect", widthIn: 36, heightIn: 20, centreIn: 80, inner: null },
    innerPoints: 0,
    outerPoints: 2,
    note: "Made-up practice window. Type your own numbers.",
  },
];

// ---------------------------------------------------------------- input and output

export type FootballThrow = "spiral" | "endover" | "sideways";

export interface FlightLaunch {
  speedFps: number;
  angleDeg: number;
  /** Left of straight at the goal centre is positive. */
  aimDeg: number;
  releaseIn: number;
  /** Ball (and end-over-end or sideways football): positive = backspin. */
  backRpm: number;
  /** Ball only: positive = curves left. */
  sideRpm: number;
  /** Spin about the piece's own axis: spiral football, disc, ring. */
  axisRpm: number;
  footballThrow: FootballThrow;
  /** How it leaves the shooter: a lie id from the shared list. Disc: flat, rolling, edge. Pipe, box, cone: picture only. */
  lie?: string;
  /** Football and disc: nose (or front edge) raised above the launch direction. */
  noseDeg: number;
  /** Disc and ring: left edge raised. */
  rollDeg: number;
  /** Robot speed at release, toward the goal wall and to the left. */
  robotFwdFps: number;
  robotLeftFps: number;
}

export interface FlightPlace {
  /** Release point to the goal wall (top goal: to the centre of the opening). */
  distanceIn: number;
  /** How far the robot stands left of the goal centre line. */
  offsetIn: number;
}

export interface FlightInput {
  piece: FlightPiece;
  launch: FlightLaunch;
  goal: FlightGoal;
  place: FlightPlace;
  coefs: FlightCoefValues;
}

export type FlightResultKind = "inner" | "outer" | "rim" | "short" | "long" | "wide";

export type FlightAttitude = "none" | "steady" | "wobbles" | "tumbles" | "turning";

export interface FlightFrame {
  t: number;
  /** Position, in. */
  p: Vec3;
  /** Football: long axis. Disc and ring: the axis it spins about. */
  axis: Vec3;
  /** Pipe, box, cone: where its length, width and height point. */
  body?: [Vec3, Vec3, Vec3];
}

export interface FlightHit {
  /** Left of the goal centre and above it, in. Top goal: `up` is past the centre (long side). */
  left: number;
  up: number;
}

export interface FlightResult {
  result: FlightResultKind;
  frames: FlightFrame[];
  /** Where the piece crossed the goal opening. Null if it never got there. */
  hit: FlightHit | null;
  innerHit: FlightHit | null;
  apexIn: number;
  /** At the goal (or at the end): degrees below level, time, speed. */
  arrivalDeg: number;
  timeS: number;
  arrivalFps: number;
  attitude: FlightAttitude;
  /** Spiral only: gyroscopic stability number at release (over 1 = stable). */
  stability: number | null;
  /** Spiral only: angle between nose and path at the goal, degrees. */
  noseOffDeg: number | null;
}

export interface FlightOptions {
  dt?: number;
  /** Keep frames for drawing (default true). */
  frames?: boolean;
  drag?: boolean;
}

// ---------------------------------------------------------------- launch setup

function launchSetup(input: FlightInput) {
  const { launch, place, piece: pc } = input;
  const yaw = Math.atan2(-place.offsetIn, place.distanceIn) + launch.aimDeg * RAD;
  const th = launch.angleDeg * RAD;
  const dir: Vec3 = [Math.cos(th) * Math.cos(yaw), Math.cos(th) * Math.sin(yaw), Math.sin(th)];
  const left: Vec3 = [-Math.sin(yaw), Math.cos(yaw), 0];
  const up = cross(dir, left);
  const v0: Vec3 = add(mul(dir, launch.speedFps * FT), [launch.robotFwdFps * FT, launch.robotLeftFps * FT, 0]);
  const p0: Vec3 = [0, 0, launch.releaseIn * IN];
  const radS = (rpm: number) => (rpm * 2 * Math.PI) / 60;
  const back = mul(left, -radS(launch.backRpm));
  const nose = launch.noseDeg * RAD;
  let axis: Vec3 = [0, 0, 1];
  if (pc.shape === "football") axis = launch.footballThrow === "sideways" ? left : unit(add(mul(dir, Math.cos(nose)), mul(up, Math.sin(nose))));
  if (isFlat(pc.shape)) {
    // "rolling": on edge like a wheel. "edge": on edge with the face forward. Anything else: flat.
    const pitched =
      launch.lie === "rolling" ? left : launch.lie === "edge" ? unit(add(mul(dir, Math.cos(nose)), mul(up, Math.sin(nose)))) : unit(sub(mul(up, Math.cos(nose)), mul(dir, Math.sin(nose))));
    axis = rotate(pitched, dir, -launch.rollDeg * RAD);
  }
  const body = isTumbling(pc.shape) ? startBody(pc.shape, launch.lie ?? "", dir, left, up) : null;
  if (body) axis = body[0];
  /** Ball spin vector, fixed in space. */
  const ballSpin: Vec3 = add(add(back, [0, 0, radS(launch.sideRpm)]), mul(dir, radS(launch.axisRpm)));
  return { v0, p0, axis, dir, left, up, back, ballSpin, body, radS };
}

/** Length, width and height directions of a pipe, box or cone in the pose it leaves in. */
function startBody(shape: FlightShape, lie: string, fwd: Vec3, left: Vec3, up: Vec3): [Vec3, Vec3, Vec3] {
  const back = mul(fwd, -1);
  if (shape === "box") {
    if (lie === "cross") return [left, back, up];
    if (lie === "end") return [up, left, back];
    return [fwd, left, up];
  }
  // pipe and cone: the first direction is the axis (a cone's tip)
  if (lie === "across") return [left, back, up];
  if (lie === "end" || lie === "tip") return [fwd, left, up];
  if (lie === "base") return [back, mul(left, -1), up];
  if (lie === "standing" || shape === "cone") return [up, left, back];
  return [left, back, up];
}

// ---------------------------------------------------------------- forces

interface State {
  p: Vec3;
  v: Vec3;
  a: Vec3;
}

export function ballLiftCoef(spinRatio: number, c: FlightCoefValues): number {
  const s = Math.max(0, spinRatio);
  if (s <= 0.2) return (c.ballClLow * s) / 0.2;
  return c.ballClLow + ((c.ballClHigh - c.ballClLow) * Math.min(1, (s - 0.2) / 0.8));
}

/** Lift from a spin vector: along spin x velocity, sized by the ball lift curve. */
function magnus(spin: Vec3, v: Vec3, radiusM: number, qA: number, share: number, c: FlightCoefValues): Vec3 {
  const speed = len(v);
  const side = cross(spin, v);
  const sideLen = len(side);
  if (sideLen < 1e-9 || speed < 1e-6) return [0, 0, 0];
  const ratio = (radiusM * sideLen) / speed / speed;
  return mul(side, (qA * ballLiftCoef(ratio, c) * share) / sideLen);
}

export function discCoefs(alphaRad: number, shape: "disc" | "ring", c: FlightCoefValues): { cl: number; cd: number } {
  const limit = 30 * RAD;
  const held = Math.max(-limit, Math.min(limit, alphaRad));
  let cl = c.discCl0 + c.discClA * held;
  if (held !== alphaRad) cl *= Math.max(0, Math.sin(2 * Math.abs(alphaRad))) / Math.sin(2 * limit);
  const cd0 = shape === "ring" ? c.ringCd0 : c.discCd0;
  const cd = Math.min(c.discCdMax, cd0 + c.discCdA * (alphaRad - c.discAlpha0 * RAD) ** 2);
  return { cl: shape === "ring" ? cl * c.ringLift : cl, cd };
}

/** Moments of inertia of a football as a thin shell: about the long axis, and end over end (kg·m²). */
export function footballInertia(pc: FlightPiece): { axial: number; across: number } {
  const m = pc.massLb * LB;
  const a = (pc.lengthIn / 2) * IN;
  const b = (pc.diaIn / 2) * IN;
  return { axial: (2 / 3) * m * b * b, across: (m * (a * a + b * b)) / 3 };
}

/** Tipping moment per radian of nose angle, N·m. */
function tippingSlope(pc: FlightPiece, speed: number, c: FlightCoefValues): number {
  const area = (Math.PI * (pc.diaIn * IN) ** 2) / 4;
  return 0.5 * c.airDensity * speed * speed * area * pc.lengthIn * IN * c.footMoment;
}

/** Gyroscopic stability number (I_axial ω)² ÷ (4 I_across M'). Over 1 a spiral stays nose first. */
export function spiralStability(pc: FlightPiece, speedFps: number, axisRpm: number, c: FlightCoefValues): number {
  const { axial, across } = footballInertia(pc);
  const w = (Math.abs(axisRpm) * 2 * Math.PI) / 60;
  const slope = tippingSlope(pc, speedFps * FT, c);
  return slope > 0 ? (axial * w) ** 2 / (4 * across * slope) : Infinity;
}

// ---------------------------------------------------------------- flight

/** The piece moving through the air, before any goal. */
function makeModel(input: FlightInput, drag: boolean) {
  const { piece: pc, launch, coefs: c } = input;
  const setup = launchSetup(input);
  const mass = Math.max(1e-4, pc.massLb * LB);
  const R = (pc.diaIn / 2) * IN;
  const hole = pc.shape === "ring" ? (pc.holeIn / 2) * IN : 0;
  const tumbling = isTumbling(pc.shape);
  const area = tumbling ? Math.max(1e-6, (surfaceAreaIn2(pc) / 4) * IN * IN) : Math.PI * Math.max(1e-6, R * R - hole * hole);
  /** Drag per speed squared per kilogram, rounded up: sizes the time step for very light, very big pieces. */
  const stiff = (0.5 * c.airDensity * area * 1.5) / mass;
  const speed0 = Math.max(0.1, len(setup.v0));

  let attitude: FlightAttitude = "none";
  let stability: number | null = null;
  /** Axis given directly as a function of time (tumbling and turning pieces). */
  let turn: ((t: number) => Vec3) | null = null;
  let follow = false;

  if (pc.shape === "football") {
    if (launch.footballThrow === "spiral") {
      stability = spiralStability(pc, speed0 / FT, launch.axisRpm, c);
      if (stability > 1) {
        attitude = "steady";
        follow = true;
      } else {
        attitude = "tumbles";
        turn = (t) => rotate(setup.axis, setup.left, -2 * Math.PI * c.footTumbleRps * t);
      }
    } else if (launch.footballThrow === "endover") {
      attitude = "turning";
      const w = setup.radS(launch.backRpm);
      turn = (t) => rotate(setup.axis, setup.left, -w * t);
    } else {
      attitude = "turning";
      turn = () => setup.axis;
    }
  } else if (tumbling) {
    attitude = "tumbles";
  } else if (isFlat(pc.shape)) {
    const ratio = (R * setup.radS(Math.abs(launch.axisRpm))) / speed0;
    if (ratio < c.discTumble) {
      attitude = "tumbles";
      const about = Math.abs(dot(setup.axis, setup.left)) > 0.9 ? setup.up : setup.left;
      turn = (t) => rotate(setup.axis, about, -2 * Math.PI * c.footTumbleRps * t);
    } else if (ratio < c.discWobble) {
      attitude = "wobbles";
      // a 15 degree cone, three times a second
      const tipped = rotate(setup.axis, setup.left, 15 * RAD);
      turn = (t) => rotate(tipped, setup.axis, 2 * Math.PI * 3 * t);
    } else attitude = "steady";
  }

  const spinW = len(setup.ballSpin);
  const spinAxis = unit(setup.ballSpin);
  /** The pose of a pipe, box or cone after turning for `t` seconds. It changes the picture only. */
  const bodyAt = (t: number): [Vec3, Vec3, Vec3] | undefined =>
    setup.body ? (setup.body.map((v) => (spinW > 0 ? rotate(v, spinAxis, spinW * t) : v)) as [Vec3, Vec3, Vec3]) : undefined;
  if (tumbling) turn = (t) => bodyAt(t)![0];

  const axisAt = (t: number, a: Vec3): Vec3 => (turn ? turn(t) : a);

  const deriv = (t: number, s: State): State => {
    const speed = len(s.v);
    let force: Vec3 = [0, 0, -mass * G];
    let da: Vec3 = [0, 0, 0];
    if (drag && speed > 1e-6) {
      const vh = mul(s.v, 1 / speed);
      const q = 0.5 * c.airDensity * speed * speed;
      const axis = axisAt(t, s.a);
      if (tumbling) {
        force = add(force, mul(vh, -q * area * c.tumbleCd));
      } else if (pc.shape === "ball") {
        force = add(force, mul(vh, -q * area * c.ballCd));
        force = add(force, magnus(setup.ballSpin, s.v, R, q * area, 1, c));
      } else if (pc.shape === "football") {
        const u = unit(axis);
        const along = dot(u, vh);
        const nose = along < 0 ? mul(u, -1) : u;
        const cos = Math.min(1, Math.abs(along));
        const sin2 = 1 - cos * cos;
        force = add(force, mul(vh, -q * area * (c.footCdNose + (c.footCdSide - c.footCdNose) * sin2)));
        force = add(force, mul(unit(sub(nose, mul(vh, cos))), q * area * c.footLift * sin2 * cos));
        if (launch.footballThrow !== "spiral") {
          force = add(force, magnus(setup.back, s.v, R, q * area, launch.footballThrow === "endover" ? c.footMagnusEnd : 1, c));
        }
        if (follow) {
          const w = setup.radS(Math.abs(launch.axisRpm));
          const rate = tippingSlope(pc, speed, c) / (footballInertia(pc).axial * w);
          // The spinning nose chases the path at the precession rate: fast enough and it follows, too slow and it holds.
          da = mul(sub(vh, mul(u, dot(u, vh))), rate);
        }
      } else {
        const n = unit(axis);
        const nv = dot(n, vh);
        const alpha = Math.asin(Math.max(-1, Math.min(1, -nv)));
        const { cl, cd } = discCoefs(alpha, pc.shape === "ring" ? "ring" : "disc", c);
        force = add(force, mul(vh, -q * area * cd));
        force = add(force, mul(unit(sub(n, mul(vh, nv))), q * area * cl));
      }
    }
    return { p: s.v, v: mul(force, 1 / mass), a: da };
  };

  const step = (t: number, s: State, dt: number): State => {
    const parts = Math.min(64, Math.max(1, Math.ceil((drag ? stiff * len(s.v) * dt : 0) / 0.25)));
    let out = s;
    for (let i = 0; i < parts; i += 1) out = rk4(t + (i * dt) / parts, out, dt / parts);
    return out;
  };

  const rk4 = (t: number, s: State, dt: number): State => {
    const shift = (d: State, h: number): State => ({ p: add(s.p, mul(d.p, h)), v: add(s.v, mul(d.v, h)), a: add(s.a, mul(d.a, h)) });
    const k1 = deriv(t, s);
    const k2 = deriv(t + dt / 2, shift(k1, dt / 2));
    const k3 = deriv(t + dt / 2, shift(k2, dt / 2));
    const k4 = deriv(t + dt, shift(k3, dt));
    const mix = (x: Vec3, y: Vec3, z: Vec3, w: Vec3, base: Vec3): Vec3 => add(base, mul(add(add(x, w), mul(add(y, z), 2)), dt / 6));
    const a = mix(k1.a, k2.a, k3.a, k4.a, s.a);
    return { p: mix(k1.p, k2.p, k3.p, k4.p, s.p), v: mix(k1.v, k2.v, k3.v, k4.v, s.v), a: follow ? unit(a) : a };
  };

  return { setup, axisAt, bodyAt, step, attitude, stability };
}

// ---------------------------------------------------------------- fit through an opening

/**
 * How far the piece reaches from its centre along `m` (metres when |m| = 1). `m` may be longer than 1: a slanted
 * arrival stretches the shape that has to pass through the opening.
 */
export function pieceReach(pc: FlightPiece, axis: Vec3, m: Vec3): number {
  const R = (pc.diaIn / 2) * IN;
  const mm = dot(m, m);
  const u = unit(axis);
  const along = dot(m, u);
  if (pc.shape === "ball") return R * Math.sqrt(mm);
  if (isTumbling(pc.shape)) return boundingRadiusIn(pc) * IN * Math.sqrt(mm);
  if (pc.shape === "football") {
    const a = (pc.lengthIn / 2) * IN;
    return Math.sqrt(R * R * mm + (a * a - R * R) * along * along);
  }
  return R * Math.sqrt(Math.max(0, mm - along * along)) + (pc.thickIn / 2) * IN * Math.abs(along);
}

/**
 * The reach seen on a plane (normal = axis `k`: 0 for a wall, 2 for a top opening) as the piece moves along `v`
 * while passing through it. `n` is a unit direction in that plane.
 */
function sweptReach(pc: FlightPiece, axis: Vec3, v: Vec3, k: 0 | 2, n: Vec3): number {
  const vk = v[k];
  const m: Vec3 = [n[0], n[1], n[2]];
  if (Math.abs(vk) > 1e-6) m[k] -= dot(n, v) / vk;
  return pieceReach(pc, axis, m);
}

interface Edge {
  n: Vec3;
  h: number;
}

function wallEdges(goal: FlightGoal): Edge[] {
  if (goal.shape === "rect") {
    const w = (goal.widthIn / 2) * IN;
    const h = (goal.heightIn / 2) * IN;
    return [
      { n: [0, 1, 0], h: w },
      { n: [0, -1, 0], h: w },
      { n: [0, 0, 1], h },
      { n: [0, 0, -1], h },
    ];
  }
  const apothem = (goal.widthIn / 2) * IN;
  return [30, 90, 150, 210, 270, 330].map((d) => ({ n: [0, Math.cos(d * RAD), Math.sin(d * RAD)] as Vec3, h: apothem }));
}

export type FitKind = "inside" | "rim" | "clear";

const ROUND_STEPS = 36;

/**
 * Does the piece, centred `rel` metres from the opening centre, fit through it? It is inside the circle when in every
 * direction its own reach plus the offset stays within the radius, and clear of it when some direction separates them.
 */
function fitRound(pc: FlightPiece, axis: Vec3, v: Vec3, k: 0 | 2, rel: Vec3, radiusM: number): FitKind {
  const dist = len(rel);
  const dirs: Vec3[] = Array.from({ length: ROUND_STEPS }, (_, i) => {
    const d = (i * 360 * RAD) / ROUND_STEPS;
    return k === 0 ? [0, Math.cos(d), Math.sin(d)] : [Math.cos(d), Math.sin(d), 0];
  });
  if (dist > 1e-6) dirs.push(mul(rel, 1 / dist));
  let inside = true;
  for (const n of dirs) {
    const reach = sweptReach(pc, axis, v, k, n);
    const d = dot(rel, n);
    if (d - reach >= radiusM) return "clear";
    if (d + reach > radiusM + 1e-9) inside = false;
  }
  return inside ? "inside" : "rim";
}

export function fitOpening(pc: FlightPiece, axis: Vec3, v: Vec3, goal: FlightGoal, rel: Vec3): FitKind {
  if (goal.shape === "circle") return fitRound(pc, axis, v, 0, rel, (goal.widthIn / 2) * IN);
  if (goal.shape === "top") return fitRound(pc, axis, v, 2, rel, (goal.widthIn / 2) * IN);
  let inside = true;
  for (const e of wallEdges(goal)) {
    const reach = sweptReach(pc, axis, v, 0, e.n);
    const d = dot(e.n, rel);
    if (d - reach >= e.h) return "clear";
    if (d + reach > e.h + 1e-9) inside = false;
  }
  return inside ? "inside" : "rim";
}

/** Smallest round or rectangular holes (width, height) the piece can be slid through in its best pose, inches. */
function crossSections(pc: FlightPiece): [number, number][] {
  const { diaIn: W, lengthIn: L, thickIn: H } = pc;
  if (pc.shape === "disc" || pc.shape === "ring") return [[W, H]];
  if (pc.shape === "pipe") return [[W, W], [L, W]];
  if (pc.shape === "box") return [[L, W], [L, H], [W, H]];
  if (pc.shape === "cone") return [[W, W], [L, W]];
  return [[W, W]];
}

/**
 * Can this piece go through an opening at all? "yes": the flight model can put it through. "lined-up": the real piece
 * would pass if held just right, but this model flies it tumbling. "no": it does not fit however it is held.
 */
export function passes(pc: FlightPiece, opening: FlightGoal): Passes {
  // an exact fit is no fit: ask for a little room
  const goal = { ...opening, widthIn: opening.widthIn - 0.05, heightIn: opening.heightIn - 0.05 };
  const top = goal.shape === "top";
  const v: Vec3 = top ? [0, 0, -1] : [1, 0, 0];
  const axes: Vec3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  if (axes.some((a) => fitOpening(pc, a, v, goal, [0, 0, 0]) === "inside")) return "yes";
  const eps = 1e-9;
  const fits = ([a, b]: [number, number]): boolean => {
    if (goal.shape === "rect") return (a <= goal.widthIn + eps && b <= goal.heightIn + eps) || (b <= goal.widthIn + eps && a <= goal.heightIn + eps);
    // a ball and a football end on are round; everything else needs its diagonal across the hole
    if (pc.shape === "ball" || pc.shape === "football" || (pc.shape === "pipe" && a === b)) return a <= goal.widthIn + eps;
    if (isFlat(pc.shape)) return a <= goal.widthIn + eps;
    return Math.hypot(a, b) <= goal.widthIn + eps;
  };
  return crossSections(pc).some(fits) ? "lined-up" : "no";
}

/** The inner goal as an opening of its own. */
export const innerOpening = (inner: NonNullable<FlightGoal["inner"]>): FlightGoal => ({ shape: "circle", widthIn: inner.diaIn, heightIn: inner.diaIn, centreIn: inner.centreIn, inner: null });

export function goalPasses(pc: FlightPiece, goal: FlightGoal): { outer: Passes; inner: Passes | null } {
  return { outer: passes(pc, goal), inner: goal.inner && goal.shape !== "top" ? passes(pc, innerOpening(goal.inner)) : null };
}

/**
 * The goal made big enough for this piece, with room to spare. Openings that are already fine are left alone, and so
 * is everything when the piece already goes through all of them.
 */
export function fitGoalToPiece(pc: FlightPiece, goal: FlightGoal): FlightGoal {
  const now = goalPasses(pc, goal);
  const across = 2 * boundingRadiusIn(pc);
  const up = (v: number) => Math.ceil(Math.min(200, v));
  let out = goal;
  if (now.outer !== "yes") {
    const need = up(across * 1.5);
    const widthIn = Math.max(goal.widthIn, need);
    const heightIn = Math.max(goal.heightIn, need);
    // keep a wall opening clear of the floor
    out = { ...out, widthIn, heightIn, centreIn: goal.shape === "top" ? goal.centreIn : Math.max(goal.centreIn, up(Math.max(widthIn, heightIn) / 2 + 12)) };
  }
  if (now.inner !== null && now.inner !== "yes" && out.inner) {
    const diaIn = up(across * 1.15);
    const widthIn = Math.max(out.widthIn, up(diaIn * 1.6));
    const centreIn = Math.max(out.centreIn, up(widthIn / 2 + 12));
    out = { ...out, widthIn, heightIn: Math.max(out.heightIn, widthIn), centreIn, inner: { ...out.inner, diaIn: Math.min(100, diaIn), centreIn } };
  } else if (out !== goal && out.inner) out = { ...out, inner: { ...out.inner, centreIn: out.centreIn } };
  return out;
}

function missSide(goal: FlightGoal, rel: Vec3): "short" | "long" | "wide" {
  if (goal.shape === "top") {
    if (Math.abs(rel[0]) >= Math.abs(rel[1])) return rel[0] < 0 ? "short" : "long";
    return "wide";
  }
  const halfH = ((goal.shape === "rect" ? goal.heightIn : goal.widthIn) / 2) * IN;
  const halfW = (goal.shape === "hexagon" ? goal.widthIn / Math.sqrt(3) : goal.widthIn / 2) * IN;
  if (Math.abs(rel[1]) - halfW > Math.abs(rel[2]) - halfH) return "wide";
  return rel[2] < 0 ? "short" : "long";
}

// ---------------------------------------------------------------- fly

interface Crossing {
  t: number;
  p: Vec3;
  v: Vec3;
  a: Vec3;
}

const lerp = (a: Vec3, b: Vec3, f: number): Vec3 => add(a, mul(sub(b, a), f));

export function flyShot(input: FlightInput, opts: FlightOptions = {}): FlightResult {
  const dt = opts.dt ?? 1 / 480;
  const keep = opts.frames ?? true;
  const { goal, place, piece: pc } = input;
  const model = makeModel(input, opts.drag ?? true);
  const D = place.distanceIn * IN;
  const yg = -place.offsetIn * IN;
  const centre = goal.centreIn * IN;
  const top = goal.shape === "top";
  const innerX = goal.inner && !top ? D + goal.inner.depthIn * IN : null;

  let s: State = { p: model.setup.p0, v: model.setup.v0, a: model.setup.axis };
  let t = 0;
  let apex = s.p[2];
  const frames: FlightFrame[] = [];
  let nextFrame = 0;
  const push = (at: number, p: Vec3, a: Vec3) => {
    if (keep) frames.push({ t: at, p: mul(p, 1 / IN), axis: unit(model.axisAt(at, a)), body: model.bodyAt(at) });
  };
  push(0, s.p, s.a);
  nextFrame = 1 / 120;

  let result: FlightResultKind | null = null;
  let at: Crossing | null = null;
  let hit: FlightHit | null = null;
  let innerHit: FlightHit | null = null;
  let innerDone = false;
  const endX = (innerX ?? D) + 0.3;

  while (t < 8) {
    const n = model.step(t, s, dt);
    const tn = t + dt;
    const cross_ = (f: number): Crossing => ({ t: t + f * dt, p: lerp(s.p, n.p, f), v: lerp(s.v, n.v, f), a: lerp(s.a, n.a, f) });

    if (result === null) {
      if (!top && s.p[0] < D && n.p[0] >= D) {
        at = cross_((D - s.p[0]) / (n.p[0] - s.p[0]));
        const rel: Vec3 = [0, at.p[1] - yg, at.p[2] - centre];
        hit = { left: rel[1] / IN, up: rel[2] / IN };
        const fit = fitOpening(pc, model.axisAt(at.t, at.a), at.v, goal, rel);
        result = fit === "inside" ? "outer" : fit === "rim" ? "rim" : missSide(goal, rel);
      } else if (top && (s.p[2] - centre) * (n.p[2] - centre) <= 0 && s.p[2] !== n.p[2]) {
        const c = cross_((centre - s.p[2]) / (n.p[2] - s.p[2]));
        const rel: Vec3 = [c.p[0] - D, c.p[1] - yg, 0];
        const fit = fitOpening(pc, model.axisAt(c.t, c.a), c.v, goal, rel);
        if (n.p[2] < s.p[2]) {
          at = c;
          hit = { left: rel[1] / IN, up: rel[0] / IN };
          result = fit === "inside" ? "outer" : fit === "rim" ? "rim" : missSide(goal, rel);
        } else if (fit !== "clear") {
          // coming up through the opening from below means it hit the goal itself
          at = c;
          hit = { left: rel[1] / IN, up: rel[0] / IN };
          result = "rim";
        }
      }
    }
    if (innerX !== null && goal.inner && !innerDone && s.p[0] < innerX && n.p[0] >= innerX) {
      innerDone = true;
      const c = cross_((innerX - s.p[0]) / (n.p[0] - s.p[0]));
      const rel: Vec3 = [0, c.p[1] - yg, c.p[2] - goal.inner.centreIn * IN];
      if (result === "outer") {
        innerHit = { left: rel[1] / IN, up: rel[2] / IN };
        if (fitRound(pc, model.axisAt(c.t, c.a), c.v, 0, rel, (goal.inner.diaIn / 2) * IN) === "inside") {
          result = "inner";
          at = c;
        }
      }
    }

    t = tn;
    s = n;
    apex = Math.max(apex, s.p[2]);
    if (t >= nextFrame - 1e-9) {
      push(t, s.p, s.a);
      nextFrame += 1 / 120;
    }
    if (s.p[2] <= 0) break;
    if (!top && s.p[0] > endX) break;
    if (top && result !== null && s.p[2] < centre - 0.3) break;
    if (s.p[0] > D + 8 || s.p[0] < -15) break;
  }

  const end: Crossing = at ?? { t, p: s.p, v: s.v, a: s.a };
  const speed = len(end.v);
  let noseOffDeg: number | null = null;
  if (pc.shape === "football" && input.launch.footballThrow === "spiral" && speed > 1e-6) {
    const c = Math.abs(dot(unit(model.axisAt(end.t, end.a)), mul(end.v, 1 / speed)));
    noseOffDeg = Math.acos(Math.min(1, c)) / RAD;
  }
  return {
    result: result ?? "short",
    frames,
    hit,
    innerHit,
    apexIn: apex / IN,
    arrivalDeg: speed > 1e-6 ? Math.asin(Math.max(-1, Math.min(1, -end.v[2] / speed))) / RAD : 0,
    timeS: end.t,
    arrivalFps: speed / FT,
    attitude: model.attitude,
    stability: model.stability,
    noseOffDeg,
  };
}

/**
 * Where the centre of the piece crosses a target plane, for aiming. Wall goals: the plane `xIn` from the release.
 * Top goals: the rim height on the way down. Null if it never gets there.
 */
export function crossTarget(input: FlightInput, plane: { xIn: number } | { zDownIn: number }, dt = 1 / 240): { x: number; y: number; z: number } | null {
  const model = makeModel(input, true);
  let s: State = { p: model.setup.p0, v: model.setup.v0, a: model.setup.axis };
  let t = 0;
  const k: 0 | 2 = "xIn" in plane ? 0 : 2;
  const target = ("xIn" in plane ? plane.xIn : plane.zDownIn) * IN;
  while (t < 8) {
    const n = model.step(t, s, dt);
    const crossed = k === 0 ? s.p[0] < target && n.p[0] >= target : s.p[2] > target && n.p[2] <= target;
    if (crossed) {
      const p = mul(lerp(s.p, n.p, (target - s.p[k]) / (n.p[k] - s.p[k])), 1 / IN);
      return { x: p[0], y: p[1], z: p[2] };
    }
    t += dt;
    s = n;
    if (s.p[2] <= 0 || s.p[0] < -15) break;
  }
  return null;
}
