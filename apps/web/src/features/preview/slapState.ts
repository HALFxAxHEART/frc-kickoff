import { z } from "zod";
import { DEFAULT_FRAME_HEIGHT_IN, defaultSlapdown, liftSlapdown, MOTOR_SPECS, ROLLER_SURFACES, type EllipsoidBall, type SlapArm, type SlapdownConfig, type SlapRoller } from "@frckickoff/shared";
import { ballSchema, FOOTBALL_SIZE, labBall } from "./labBall";

/** Changes to the built-in estimates for the ball. null = use the estimate. */
export const tuneSchema = z.object({
  gripMu: z.number().min(0.05).max(3).nullable(),
  carpetMu: z.number().min(0).max(3).nullable(),
  stiffnessNPerM: z.number().min(500).max(200000).nullable(),
});
export type BallTune = z.infer<typeof tuneSchema>;
export const NO_TUNE: BallTune = { gripMu: null, carpetMu: null, stiffnessNPerM: null };

export const tunedBall = (ball: EllipsoidBall, t: BallTune): EllipsoidBall => ({
  halfLengthIn: ball.halfLengthIn,
  halfWidthIn: ball.halfWidthIn,
  weightLb: ball.weightLb,
  gripMu: t.gripMu ?? ball.gripMu,
  carpetMu: t.carpetMu ?? ball.carpetMu,
  stiffnessNPerM: t.stiffnessNPerM ?? ball.stiffnessNPerM,
});

export const surfaceSchema = z.enum(ROLLER_SURFACES.map((s) => s.id) as [(typeof ROLLER_SURFACES)[number]["id"], ...(typeof ROLLER_SURFACES)[number]["id"][]]);
const motorSchema = z.string().refine((id) => MOTOR_SPECS.some((m) => m.id === id));
const num = (min: number, max: number) => z.number().min(min).max(max);

export const slapSchema = z.object({
  rollers: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      x: num(-30, 40),
      y: num(-20, 60),
      r: num(0.2, 6),
      surface: surfaceSchema,
      ratio: num(0.1, 20),
      spin: z.enum(["under", "over"]),
    }),
  ),
  arm: z.object({
    pivot: z.object({ x: num(-30, 30), y: num(-15, 60) }),
    motorId: motorSchema,
    ratio: num(1, 500),
    efficiency: num(0.1, 1),
    currentLimitA: num(1, 200),
    holdCurrentA: num(0, 100),
    massLb: num(0.5, 40),
    deployDeg: num(-45, 90),
    stowDeg: num(0, 200),
  }),
  rollerMotorId: motorSchema,
  rollerOutput: num(0, 1),
  bumper: z.object({ depthIn: num(0.5, 8), bottomIn: num(-10, 20), topIn: num(-9, 25) }),
  driveFtPerSec: num(0, 20),
  lie: z.enum(["side", "nose"]),
  tune: tuneSchema,
  ball: ballSchema.default(FOOTBALL_SIZE),
  /** underside of the frame above the carpet. Rollers and the pivot are STORED as drawn at the default height. */
  frameHeightIn: num(0.25, 10).default(DEFAULT_FRAME_HEIGHT_IN),
  bumpersMove: z.boolean().default(false),
});
export type SlapState = z.infer<typeof slapSchema>;

export function defaultSlapState(): SlapState {
  const d = defaultSlapdown(labBall(FOOTBALL_SIZE));
  return {
    rollers: d.rollers,
    arm: d.arm,
    rollerMotorId: d.rollerMotorId,
    rollerOutput: d.rollerOutput,
    bumper: d.bumper,
    driveFtPerSec: d.driveFtPerSec,
    lie: "side",
    tune: NO_TUNE,
    ball: FOOTBALL_SIZE,
    frameHeightIn: DEFAULT_FRAME_HEIGHT_IN,
    bumpersMove: false,
  };
}

export const liftIn = (state: Pick<SlapState, "frameHeightIn">): number => state.frameHeightIn - DEFAULT_FRAME_HEIGHT_IN;

/**
 * The layout as it sits on the real robot. The frame height is applied here and nowhere else: the simulator, the
 * picture, the number boxes and dragging all use these heights, and edits are stored with the lift taken off.
 */
export function slapConfig(state: SlapState): SlapdownConfig {
  const ball = labBall(state.ball);
  const d = defaultSlapdown(ball);
  const drawn: SlapdownConfig = {
    ball: tunedBall(ball, state.tune),
    rollers: state.rollers,
    arm: state.arm,
    rollerMotorId: state.rollerMotorId,
    rollerOutput: state.rollerOutput,
    bumper: state.bumper,
    ramp: d.ramp,
    driveFtPerSec: state.driveFtPerSec,
  };
  return liftSlapdown(drawn, liftIn(state), state.bumpersMove);
}

const round4 = (v: number) => Math.round(v * 10000) / 10000;

export function storedRoller(state: SlapState, patch: Partial<SlapRoller>): Partial<SlapRoller> {
  return patch.y === undefined ? patch : { ...patch, y: round4(patch.y - liftIn(state)) };
}

export function storedArm(state: SlapState, patch: Partial<SlapArm>): Partial<SlapArm> {
  return patch.pivot ? { ...patch, pivot: { x: patch.pivot.x, y: round4(patch.pivot.y - liftIn(state)) } } : patch;
}

export function storedBumper(state: SlapState, shown: SlapState["bumper"]): SlapState["bumper"] {
  const up = state.bumpersMove ? liftIn(state) : 0;
  return { depthIn: shown.depthIn, bottomIn: round4(shown.bottomIn - up), topIn: round4(shown.topIn - up) };
}
