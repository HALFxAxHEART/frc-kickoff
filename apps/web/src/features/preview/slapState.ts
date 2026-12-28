import { z } from "zod";
import { defaultSlapdown, MOTOR_SPECS, ROLLER_SURFACES, type EllipsoidBall, type SlapdownConfig } from "@frckickoff/shared";

/** Changes to the server's estimates for the ball. null = use the estimate. */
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
      y: num(-5, 45),
      r: num(0.2, 6),
      surface: surfaceSchema,
      ratio: num(0.1, 20),
      spin: z.enum(["under", "over"]),
    }),
  ),
  arm: z.object({
    pivot: z.object({ x: num(-30, 30), y: num(0, 45) }),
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
  bumper: z.object({ depthIn: num(0.5, 8), bottomIn: num(0, 8), topIn: num(1, 12) }),
  driveFtPerSec: num(0, 20),
  lie: z.enum(["side", "nose"]),
  tune: tuneSchema,
});
export type SlapState = z.infer<typeof slapSchema>;

export function defaultSlapState(ball: EllipsoidBall): SlapState {
  const d = defaultSlapdown(ball);
  return {
    rollers: d.rollers,
    arm: d.arm,
    rollerMotorId: d.rollerMotorId,
    rollerOutput: d.rollerOutput,
    bumper: d.bumper,
    driveFtPerSec: d.driveFtPerSec,
    lie: "side",
    tune: NO_TUNE,
  };
}

export function slapConfig(state: SlapState, ball: EllipsoidBall): SlapdownConfig {
  const d = defaultSlapdown(ball);
  return {
    ball: tunedBall(ball, state.tune),
    rollers: state.rollers,
    arm: state.arm,
    rollerMotorId: state.rollerMotorId,
    rollerOutput: state.rollerOutput,
    bumper: state.bumper,
    ramp: d.ramp,
    driveFtPerSec: state.driveFtPerSec,
  };
}
