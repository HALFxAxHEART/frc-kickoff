import { getMotor } from "./motors";
import { driveTorqueNm, limitedTorqueNm, motorConstants, profileMove, type MotionResult } from "./motion";
import { INCH_TO_M, LB_TO_KG, LB_TO_N, M_TO_INCH } from "./units";
import { GRAVITY } from "./drivetrain";

export type Rigging = "continuous" | "cascade";

export interface ElevatorInput {
  motorId: string;
  numMotors: number;
  /** Motor turns per spool/pulley turn. */
  ratio: number;
  /** Spool or drive pulley pitch diameter, in. */
  drumDiameterIn: number;
  rigging: Rigging;
  /** Moving stages above the fixed frame, NOT counting the carriage. A common "2-stage" elevator has 1. */
  movingStages: number;
  stageWeightLb: number;
  /** Carriage plus everything bolted to it plus the game piece. */
  carriageWeightLb: number;
  travelIn: number;
  currentLimitA: number;
  efficiency: number;
  voltage: number;
  /** Constant-force spring pull on the carriage, lb (0 = none). */
  springLb: number;
}

export interface ElevatorFeedforward {
  /** volts */
  kG: number;
  /** volts per (m/s) of carriage */
  kV: number;
  /** volts per (m/s²) of carriage */
  kA: number;
  /** volts per (motor rotation per second), for controllers that count rotor turns */
  kVRotor: number;
  /** volts per (motor rotation per second²) */
  kARotor: number;
}

export interface ElevatorResult {
  /** Carriage speed ÷ drive (rope or belt) speed. */
  speedMultiplier: number;
  /** Gravity on the carriage side after spring help, lb. */
  netLoadLb: number;
  /** Carriage travel per motor rotation, in. */
  inchesPerMotorTurn: number;
  up: MotionResult;
  down: MotionResult;
  maxSpeedInPerSec: number;
  holdCurrentA: number;
  holdVoltage: number;
  /** Most the motors can push on the carriage at the current limit, lb. */
  maxLiftLb: number;
  /** maxLiftLb ÷ netLoadLb (null when the spring carries the whole load). */
  safetyMargin: number | null;
  /** Pull in the drive rope or belt, lb: holding still, at the hardest acceleration, and driven into a hard stop. */
  tensionHoldLb: number;
  tensionAccelLb: number;
  tensionStallLb: number;
  feedforward: ElevatorFeedforward;
  warnings: string[];
}

interface Parts {
  multiplier: number;
  /** kg felt at the carriage */
  massKg: number;
  /** N of gravity felt at the carriage */
  gravityN: number;
  springN: number;
  /** motor rad per carriage metre */
  k: number;
}

/**
 * Virtual work: a part that moves f metres for every metre the carriage moves contributes f·weight of force and f²·mass of inertia.
 * Cascade with N moving parts: part k (carriage is k = N) moves k/N. Continuous: worst case, everything moves with the carriage.
 */
function parts(input: ElevatorInput): Parts {
  const stages = Math.max(0, Math.min(5, Math.round(input.movingStages)));
  const n = stages + 1;
  const multiplier = input.rigging === "cascade" ? n : 1;
  const stageKg = Math.max(0, input.stageWeightLb) * LB_TO_KG;
  const carriageKg = Math.max(0, input.carriageWeightLb) * LB_TO_KG;
  let massKg = carriageKg;
  let weighted = carriageKg;
  for (let i = 1; i <= stages; i++) {
    const f = input.rigging === "cascade" ? i / n : 1;
    massKg += f * f * stageKg;
    weighted += f * stageKg;
  }
  const radiusM = (Math.max(0.1, input.drumDiameterIn) / 2) * INCH_TO_M;
  return {
    multiplier,
    massKg: Math.max(massKg, 0.01),
    gravityN: weighted * GRAVITY,
    springN: Math.max(0, input.springLb) * LB_TO_N,
    k: Math.max(0.1, input.ratio) / (radiusM * multiplier),
  };
}

function move(input: ElevatorInput, p: Parts, direction: 1 | -1): MotionResult {
  const motor = getMotor(input.motorId);
  const n = Math.max(1, input.numMotors);
  const eff = Math.max(0.05, Math.min(1, input.efficiency));
  return profileMove({
    travel: Math.max(0, input.travelIn) * INCH_TO_M,
    mass: p.massKg,
    drive: (_x, v) => driveTorqueNm(motor, v * p.k, input.voltage, input.currentLimitA) * n * p.k * eff,
    // Losses help when slowing down, so braking is divided by the efficiency.
    brake: () => (limitedTorqueNm(motor, input.currentLimitA) * n * p.k) / eff,
    load: () => direction * (p.gravityN - p.springN),
  });
}

export function elevatorResult(input: ElevatorInput): ElevatorResult {
  const motor = getMotor(input.motorId);
  const c = motorConstants(motor);
  const p = parts(input);
  const n = Math.max(1, input.numMotors);
  const eff = Math.max(0.05, Math.min(1, input.efficiency));
  const net = p.gravityN - p.springN;
  const perNewton = 1 / (p.k * n * eff); // motor torque needed per N at the carriage
  const holdCurrentA = (Math.abs(net) * perNewton) / c.kt;
  const kG = (net * perNewton * c.resistanceOhm) / c.kt;
  const kA = (p.massKg * perNewton * c.resistanceOhm) / c.kt;
  const kV = p.k / c.kv;
  const rotorPerMetre = p.k / (2 * Math.PI);
  const maxLiftN = limitedTorqueNm(motor, input.currentLimitA) * n * p.k * eff;
  const up = move(input, p, 1);
  const down = move(input, p, -1);
  const tensionAccelN = (Math.max(0, net) + p.massKg * up.peakAcceleration) * p.multiplier;
  const margin = net > 0 ? maxLiftN / net : null;

  const warnings: string[] = [];
  if (!up.reaches) warnings.push("The motors cannot lift this load. Use more reduction, a smaller pulley, more motors or a higher current limit.");
  else if (margin !== null && margin < 2) warnings.push(`Only ${margin.toFixed(1)}× the force needed to hold it. Aim for at least 2× so it still moves with a low battery and friction.`);
  if (holdCurrentA > 20) warnings.push(`Holding takes ${holdCurrentA.toFixed(0)} A per motor. Above about 20 A the motor heats up: add reduction or a constant-force spring.`);
  if (net < 0) warnings.push("The spring pulls harder than gravity, so the carriage will creep up when the motors are off.");
  if (!up.canStop || !down.canStop) warnings.push("The motors cannot brake this before the end of travel: it will hit the hard stop.");
  if (up.reaches && up.peakVelocity * M_TO_INCH > 120) warnings.push("Faster than 120 in/s. That is beyond typical competition elevators: check belt, bearing and hard stop strength.");
  if (input.efficiency > 0.9) warnings.push("Efficiency above 90 % is optimistic for a sliding elevator.");
  if (input.currentLimitA > 80) warnings.push("A current limit above 80 A will trip breakers or brown out the robot in a long move.");
  if (input.voltage > 12) warnings.push("The motor model is for a 12 V battery; more than 12 V is not realistic.");
  if (input.drumDiameterIn < 0.75 || input.drumDiameterIn > 3) warnings.push("Spool and pulley diameters on FRC elevators are usually between 0.75 and 3 in.");
  if (input.carriageWeightLb > 60) warnings.push("More than 60 lb on the carriage is very heavy for a 115 lb robot.");
  if (input.travelIn > 90) warnings.push("Travel over 90 in is unusual: check the height limit in the game manual.");

  return {
    speedMultiplier: p.multiplier,
    netLoadLb: net / LB_TO_N,
    inchesPerMotorTurn: ((2 * Math.PI) / p.k) * M_TO_INCH,
    up,
    down,
    maxSpeedInPerSec: up.peakVelocity * M_TO_INCH,
    holdCurrentA,
    holdVoltage: kG,
    maxLiftLb: maxLiftN / LB_TO_N,
    safetyMargin: margin,
    tensionHoldLb: (Math.max(0, net) * p.multiplier) / LB_TO_N,
    tensionAccelLb: tensionAccelN / LB_TO_N,
    tensionStallLb: (maxLiftN * p.multiplier) / LB_TO_N,
    feedforward: { kG, kV, kA, kVRotor: kV / rotorPerMetre, kARotor: kA / rotorPerMetre },
    warnings,
  };
}

export interface SweepPoint {
  ratio: number;
  /** null = cannot lift, or holding margin under 1.5× */
  timeS: number | null;
}

export interface RatioSweep {
  points: SweepPoint[];
  best: SweepPoint | null;
}

/** Time to travel for a spread of ratios. "Best" = fastest that still has at least 1.5× the force needed to hold. */
export function ratioSweep(ratios: number[], run: (ratio: number) => { reaches: boolean; timeS: number; margin: number | null }): RatioSweep {
  const points = ratios.map((ratio) => {
    const r = run(ratio);
    const ok = r.reaches && (r.margin === null || r.margin >= 1.5);
    return { ratio, timeS: ok ? r.timeS : null };
  });
  const best = points.reduce<SweepPoint | null>((b, p) => (p.timeS !== null && (b === null || p.timeS < (b.timeS as number)) ? p : b), null);
  return { points, best };
}

/** Ratios from lo to hi, evenly spaced on a log scale, rounded to something a gearbox could be. */
export function sweepRatios(lo: number, hi: number, count = 48): number[] {
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const r = lo * (hi / lo) ** (i / (count - 1));
    const rounded = r < 10 ? Math.round(r * 4) / 4 : r < 40 ? Math.round(r * 2) / 2 : Math.round(r);
    if (out[out.length - 1] !== rounded) out.push(rounded);
  }
  return out;
}

export function elevatorSweep(input: ElevatorInput, ratios: number[] = sweepRatios(1.5, 40)): RatioSweep {
  return ratioSweep(ratios, (ratio) => {
    const i = { ...input, ratio };
    const p = parts(i);
    const up = move(i, p, 1);
    const net = p.gravityN - p.springN;
    const maxN = limitedTorqueNm(getMotor(i.motorId), i.currentLimitA) * Math.max(1, i.numMotors) * p.k * Math.max(0.05, Math.min(1, i.efficiency));
    return { reaches: up.reaches, timeS: up.timeS, margin: net > 0 ? maxN / net : null };
  });
}
