import { z } from "zod";
import {
  FLIGHT_COEFS,
  FLIGHT_GOALS,
  decodeSetupParams,
  findPiece,
  flightPiece,
  gamePieceSchema,
  pieceLies,
  isFlat,
  isTumbling,
  squeezedIn,
  upgradeFlightPiece,
  encodeSetupParams,
  flightCoefs,
  wheelLaunch,
  type FlightGoalPreset,
  type FlightInput,
  type SetupParams,
  type WheelLaunch,
} from "@frckickoff/shared";

const num = (min: number, max: number) => z.number().min(min).max(max);

const shotShape = {
  pieceId: z.string().max(40),
  piece: gamePieceSchema,
  lie: z.string().max(20).default(""),
  power: z.enum(["speed", "wheels"]),
  speedFps: num(0, 150),
  angleDeg: num(-10, 89),
  aimDeg: num(-60, 60),
  releaseIn: num(0, 120),
  robotHeightIn: num(5, 80),
  backRpm: num(-20000, 20000),
  sideRpm: num(-20000, 20000),
  axisRpm: num(-20000, 20000),
  footballThrow: z.enum(["spiral", "endover", "sideways"]),
  noseDeg: num(-45, 45),
  rollDeg: num(-60, 60),
  robotFwdFps: num(-25, 25),
  robotLeftFps: num(-25, 25),
  wheels: z.object({
    mode: z.enum(["hood", "two", "tilted", "side"]),
    motorRpm: num(0, 30000),
    motorRpm2: num(0, 30000),
    ratio: num(0.1, 20),
    wheelIn: num(0.5, 16),
    tiltDeg: num(0, 60),
    slip: num(0, 1.2),
  }),
  goalId: z.string().max(40),
  goal: z.object({
    shape: z.enum(["hexagon", "rect", "circle", "top"]),
    tiltDeg: num(0, 90).optional(),
    outline: z.enum(["arch", "hexagon", "rect"]).optional(),
    widthIn: num(4, 200),
    heightIn: num(4, 200),
    centreIn: num(5, 300),
    inner: z.object({ diaIn: num(2, 100), depthIn: num(1, 150), centreIn: num(5, 300) }).nullable(),
  }),
  distanceIn: num(12, 900),
  offsetIn: num(-400, 400),
  innerPoints: num(0, 100),
  outerPoints: num(0, 100),
  coefs: z.record(z.string(), num(-90, 1000)),
  /** Air drag and spin lift. */
  air: z.boolean().default(true),
};

const oldPieceSchema = z.object({
  shape: z.enum(["ball", "football", "disc", "ring"]),
  diaIn: num(1, 40),
  lengthIn: num(1, 60),
  thickIn: num(0.1, 12),
  holeIn: num(0, 38),
  massLb: num(0.02, 20),
});

/** Links, saved copies and kept shots made before the shared piece list stored a smaller piece: convert it. */
function upgrade(value: unknown): unknown {
  if (typeof value !== "object" || value === null || !("piece" in value)) return value;
  const old = oldPieceSchema.safeParse(value.piece);
  if (!old.success) return value;
  const piece = upgradeFlightPiece("pieceId" in value && typeof value.pieceId === "string" ? value.pieceId : "own", old.data);
  return { ...value, piece, pieceId: piece.id, lie: "" };
}

const shotSchema = z.preprocess(upgrade, z.object(shotShape));
export type ShotSettings = z.infer<typeof shotSchema>;

const stateShape = z.object({
  ...shotShape,
  spread: z.object({ speedPct: num(0, 30), angleDeg: num(0, 20), aimDeg: num(0, 20), spinPct: num(0, 60) }),
  seed: num(0, 1_000_000),
  /** How far off the error shots are. */
  errAngleDeg: num(0, 10).default(1),
  errSpeedFps: num(0, 5).default(0.5),
  compare: z.array(shotSchema).max(3),
});
export const flightSchema = z.preprocess(upgrade, stateShape);
export type FlightState = z.infer<typeof flightSchema>;

export function defaultFlightState(): FlightState {
  const p = findPiece("powercell-2020")!;
  const g = FLIGHT_GOALS[0]!;
  return {
    pieceId: p.id,
    piece: p,
    lie: "ball",
    power: "speed",
    speedFps: 36,
    angleDeg: 29.5,
    aimDeg: 0,
    releaseIn: 30,
    robotHeightIn: 28,
    backRpm: 2000,
    sideRpm: 0,
    axisRpm: 600,
    footballThrow: "spiral",
    noseDeg: 0,
    rollDeg: 0,
    robotFwdFps: 0,
    robotLeftFps: 0,
    wheels: { mode: "hood", motorRpm: 5800, motorRpm2: 5800, ratio: 1, wheelIn: 4, tiltDeg: 15, slip: 0 },
    goalId: g.id,
    goal: g.goal,
    distanceIn: 180,
    offsetIn: 0,
    innerPoints: g.innerPoints,
    outerPoints: g.outerPoints,
    coefs: {},
    air: true,
    errAngleDeg: 1,
    errSpeedFps: 0.5,
    spread: { speedPct: 2, angleDeg: 1, aimDeg: 1.5, spinPct: 5 },
    seed: 1,
    compare: [],
  };
}

/** The engine's input for one set of settings. With wheels, speed and spin come from the wheels. */
export function toShot(s: ShotSettings): { input: FlightInput; wheel: WheelLaunch | null } {
  const piece = flightPiece(s.piece);
  const flat = isFlat(piece.shape);
  const tumbling = isTumbling(piece.shape);
  // side wheels, and the wheel and rail beside a flat disc, squeeze it from left and right
  const grip = s.wheels.mode === "side" || s.wheels.mode === "tilted" || (flat && s.lie !== "rolling" && s.lie !== "edge") ? "lr" : "tb";
  const wheel = s.power === "wheels" ? wheelLaunch(s.wheels, piece.shape, squeezedIn(s.piece, s.lie, grip), s.footballThrow, s.lie) : null;
  const spins = wheel ?? { speedFps: s.speedFps, backRpm: s.backRpm, sideRpm: tumbling ? 0 : s.sideRpm, axisRpm: s.axisRpm };
  const sided = piece.shape === "ball" || tumbling;
  const spiral = piece.shape === "football" && s.footballThrow === "spiral";
  return {
    wheel,
    input: {
      piece,
      goal: s.goal,
      place: { distanceIn: s.distanceIn, offsetIn: s.offsetIn },
      coefs: flightCoefs(s.coefs),
      noAir: !s.air,
      launch: {
        speedFps: spins.speedFps,
        angleDeg: s.angleDeg,
        aimDeg: s.aimDeg,
        releaseIn: s.releaseIn,
        backRpm: flat || spiral ? 0 : spins.backRpm,
        sideRpm: sided ? spins.sideRpm : 0,
        lie: s.lie,
        axisRpm: flat || spiral ? spins.axisRpm : 0,
        footballThrow: s.footballThrow,
        noseDeg: s.noseDeg,
        rollDeg: s.rollDeg,
        robotFwdFps: s.robotFwdFps,
        robotLeftFps: s.robotLeftFps,
      },
    },
  };
}

/** Pick a goal. With its own game piece in hand, its starting shot comes too; any other piece keeps your shot. */
export function goalPatch(preset: FlightGoalPreset, pieceId: string): Partial<FlightState> {
  const patch: Partial<FlightState> = { goalId: preset.id, goal: preset.goal, innerPoints: preset.innerPoints, outerPoints: preset.outerPoints };
  return pieceId === preset.start.pieceId ? { ...patch, ...startPatch(preset) } : patch;
}

/** A game button: its piece, its goal and a shot that scores, straight on and standing still. */
export function gamePatch(preset: FlightGoalPreset): Partial<FlightState> {
  const piece = findPiece(preset.start.pieceId)!;
  return { ...goalPatch(preset, piece.id), piece, pieceId: piece.id };
}

function startPatch(preset: FlightGoalPreset): Partial<FlightState> {
  const { start } = preset;
  const piece = findPiece(start.pieceId)!;
  const spinsOnAxis = piece.kind === "disc" || piece.kind === "football";
  return {
    lie: pieceLies(piece)[0]!.id,
    power: "speed",
    distanceIn: start.distanceFt * 12,
    releaseIn: start.releaseIn,
    angleDeg: start.angleDeg,
    speedFps: start.speedFps,
    ...(spinsOnAxis ? { axisRpm: start.spinRpm } : { backRpm: start.spinRpm }),
    footballThrow: "spiral",
    sideRpm: 0,
    aimDeg: 0,
    offsetIn: 0,
    noseDeg: 0,
    rollDeg: 0,
    robotFwdFps: 0,
    robotLeftFps: 0,
  };
}

export const isCoefKey = (key: string): boolean => key in FLIGHT_COEFS;

const STORE = "frckickoff.flight.v1";

function read(params: SetupParams | null): FlightState | null {
  const parsed = flightSchema.safeParse(params?.["lab"]);
  return parsed.success ? parsed.data : null;
}

/** A link wins over the copy kept in this browser; anything that no longer fits opens as the default. */
export function loadFlightState(linkValue: string | null): FlightState {
  const linked = linkValue ? read(decodeSetupParams(linkValue)) : null;
  if (linked) return linked;
  try {
    const raw = window.localStorage.getItem(STORE);
    const stored = raw ? flightSchema.safeParse(JSON.parse(raw)) : null;
    if (stored?.success) return stored.data;
  } catch (error) {
    console.warn("Could not read the saved shooting lab settings:", error);
  }
  return defaultFlightState();
}

export function saveFlightState(state: FlightState): void {
  try {
    window.localStorage.setItem(STORE, JSON.stringify(state));
  } catch (error) {
    console.warn("Could not keep the shooting lab settings in this browser:", error);
  }
}

export function flightLink(state: FlightState): string {
  const url = new URL(window.location.href);
  url.search = "";
  url.searchParams.set("tab", "flight");
  url.searchParams.set("f", encodeSetupParams({ lab: JSON.parse(JSON.stringify(state)) }));
  return url.toString();
}
