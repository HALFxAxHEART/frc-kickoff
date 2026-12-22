import { getMotor } from "./motors";
import { driveTorqueNm, limitedTorqueNm, motorConstants, profileMove, type MotionResult } from "./motion";
import { DEG_TO_RAD, INCH_TO_M, LB_TO_KG, LB_TO_N, RAD_TO_DEG } from "./units";
import { GRAVITY } from "./drivetrain";
import { ratioSweep, sweepRatios, type RatioSweep } from "./elevator";

export type ArmMass = {
  name: string;
  weightLb: number;
  /** Distance of this part's centre from the pivot along the arm, in. Negative = behind the pivot (a counterweight). */
  distIn: number;
  /** How long the part is along the arm, in (0 = a lump). Only changes the inertia. */
  lengthIn: number;
};

export type Counterbalance =
  | { kind: "none" }
  /** A steady helping torque at the pivot (spring on a cam, constant-force spring on a drum), lbf·in. */
  | { kind: "torque"; lbIn: number }
  /** A gas spring (constant push) from a frame anchor to a point on the arm. Positions in inches from the pivot, x forward, y up. */
  | { kind: "gas"; forceLb: number; anchorXIn: number; anchorYIn: number; armAttachIn: number; armOffsetIn: number };

export interface ArmCalcInput {
  motorId: string;
  numMotors: number;
  /** Total reduction, motor turns per arm turn. */
  ratio: number;
  masses: ArmMass[];
  /** Pivot to the furthest tip, in. */
  armLengthIn: number;
  /** 0 = level, 90 = straight up. */
  startDeg: number;
  endDeg: number;
  currentLimitA: number;
  efficiency: number;
  voltage: number;
  counterbalance: Counterbalance;
}

export function armInertiaKgM2(masses: ArmMass[]): number {
  return masses.reduce((s, m) => {
    const kg = Math.max(0, m.weightLb) * LB_TO_KG;
    const d = m.distIn * INCH_TO_M;
    const L = Math.max(0, m.lengthIn) * INCH_TO_M;
    return s + kg * (d * d + (L * L) / 12);
  }, 0);
}

/** Gravity torque at an angle, N·m. Positive = gravity pulls the arm toward smaller angles. */
export function armGravityNm(masses: ArmMass[], angleDeg: number): number {
  const moment = masses.reduce((s, m) => s + Math.max(0, m.weightLb) * LB_TO_KG * GRAVITY * m.distIn * INCH_TO_M, 0);
  return moment * Math.cos(angleDeg * DEG_TO_RAD);
}

/** Helping torque from the counterbalance, N·m. Positive = pushes toward larger angles (lifts). */
export function counterbalanceNm(cb: Counterbalance, angleDeg: number): number {
  if (cb.kind === "none") return 0;
  if (cb.kind === "torque") return cb.lbIn * LB_TO_N * INCH_TO_M;
  const a = angleDeg * DEG_TO_RAD;
  // Attach point on the arm: along the arm, plus a perpendicular offset (positive = above a level arm).
  const bx = cb.armAttachIn * Math.cos(a) - cb.armOffsetIn * Math.sin(a);
  const by = cb.armAttachIn * Math.sin(a) + cb.armOffsetIn * Math.cos(a);
  const dx = bx - cb.anchorXIn;
  const dy = by - cb.anchorYIn;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return 0;
  const F = cb.forceLb * LB_TO_N;
  // Torque about the pivot of a force along anchor -> attach, applied at the attach point: r x F.
  return (bx * INCH_TO_M * dy - by * INCH_TO_M * dx) * (F / len);
}

export interface ArmAngleSample {
  angleDeg: number;
  gravityNm: number;
  helpNm: number;
  /** gravity − help: what the motor has to hold. */
  netNm: number;
}

export interface ArmCalcResult {
  samples: ArmAngleSample[];
  worst: ArmAngleSample;
  inertiaKgM2: number;
  forward: MotionResult;
  back: MotionResult;
  holdCurrentA: number;
  holdVoltage: number;
  /** Most torque the motors give at the arm at the current limit, N·m. */
  maxTorqueNm: number;
  safetyMargin: number | null;
  maxSpeedDegPerSec: number;
  tipSpeedFtPerSec: number;
  /** Energy in the moving arm at top speed, J. */
  energyJ: number;
  feedforward: { kG: number; kV: number; kA: number; kVRot: number; kARot: number };
  warnings: string[];
}

export function armCalcResult(input: ArmCalcInput): ArmCalcResult {
  const motor = getMotor(input.motorId);
  const c = motorConstants(motor);
  const n = Math.max(1, input.numMotors);
  const ratio = Math.max(0.1, input.ratio);
  const eff = Math.max(0.05, Math.min(1, input.efficiency));
  const I = Math.max(armInertiaKgM2(input.masses), 1e-4);
  const lo = Math.min(input.startDeg, input.endDeg);
  const hi = Math.max(input.startDeg, input.endDeg);
  const sample = (angleDeg: number): ArmAngleSample => {
    const gravityNm = armGravityNm(input.masses, angleDeg);
    const helpNm = counterbalanceNm(input.counterbalance, angleDeg);
    return { angleDeg, gravityNm, helpNm, netNm: gravityNm - helpNm };
  };
  const samples = Array.from({ length: 121 }, (_, i) => sample(lo + ((hi - lo) * i) / 120));
  const worst = samples.reduce((w, s) => (Math.abs(s.netNm) > Math.abs(w.netNm) ? s : w), samples[0]!);
  const perNm = 1 / (ratio * n * eff);
  const maxTorqueNm = limitedTorqueNm(motor, input.currentLimitA) * n * ratio * eff;
  const worstAbs = Math.abs(worst.netNm);
  const margin = worstAbs > 1e-6 ? maxTorqueNm / worstAbs : null;

  const move = (fromDeg: number, toDeg: number) => {
    const dir = Math.sign(toDeg - fromDeg) || 1;
    return profileMove({
      travel: Math.abs(toDeg - fromDeg) * DEG_TO_RAD,
      mass: I,
      drive: (_x, v) => driveTorqueNm(motor, v * ratio, input.voltage, input.currentLimitA) * n * ratio * eff,
      brake: () => (limitedTorqueNm(motor, input.currentLimitA) * n * ratio) / eff,
      load: (x) => dir * sample(fromDeg + dir * x * RAD_TO_DEG).netNm,
    });
  };
  const forward = move(input.startDeg, input.endDeg);
  const back = move(input.endDeg, input.startDeg);

  const top = Math.max(forward.peakVelocity, back.peakVelocity);
  const tipSpeedFtPerSec = (top * Math.max(0, input.armLengthIn)) / 12;
  const atLevel = armGravityNm(input.masses, 0);
  const kG = (atLevel * perNm * c.resistanceOhm) / c.kt;
  const kV = ratio / c.kv;
  const kA = (I * perNm * c.resistanceOhm) / c.kt;
  const holdCurrentA = (worstAbs * perNm) / c.kt;

  const warnings: string[] = [];
  if (!forward.reaches || !back.reaches) warnings.push("The motors cannot move the arm through the whole range. Use more reduction, more motors, a higher current limit or a counterbalance.");
  else if (margin !== null && margin < 2) warnings.push(`Only ${margin.toFixed(1)}× the torque needed at the worst angle. Aim for at least 2×.`);
  if (holdCurrentA > 20) warnings.push(`Holding at the worst angle takes ${holdCurrentA.toFixed(0)} A per motor. Above about 20 A the motor heats up: add reduction or a counterbalance.`);
  if (!forward.canStop || !back.canStop) warnings.push("The motors cannot brake the arm before the end: it will slam the hard stop.");
  if (tipSpeedFtPerSec > 15) warnings.push(`DANGER in the shop: the tip can reach ${tipSpeedFtPerSec.toFixed(0)} ft/s. Test slowly first, keep people out of the swing, and limit speed in code.`);
  else if (tipSpeedFtPerSec > 8) warnings.push(`The tip can reach ${tipSpeedFtPerSec.toFixed(0)} ft/s. Keep people out of the swing and limit speed while testing.`);
  if (ratio < 20 && input.armLengthIn > 15) warnings.push("Less than 20:1 on a long arm is unusual; expect poor position control.");
  if (input.efficiency > 0.9) warnings.push("Efficiency above 90 % is optimistic for a multi-stage arm reduction.");
  if (input.currentLimitA > 80) warnings.push("A current limit above 80 A will trip breakers or brown out the robot.");
  if (input.armLengthIn > 48) warnings.push("An arm over 48 in long: check the extension limit in the game manual and the structure.");
  if (input.masses.some((m) => Math.abs(m.distIn) > input.armLengthIn + 0.01)) warnings.push("One of the masses is further from the pivot than the arm is long.");
  if (hi - lo > 360) warnings.push("The range is more than a full turn.");

  return {
    samples,
    worst,
    inertiaKgM2: I,
    forward,
    back,
    holdCurrentA,
    holdVoltage: (Math.abs(worst.netNm) * perNm * c.resistanceOhm) / c.kt,
    maxTorqueNm,
    safetyMargin: margin,
    maxSpeedDegPerSec: top * RAD_TO_DEG,
    tipSpeedFtPerSec,
    energyJ: 0.5 * I * top * top,
    feedforward: { kG, kV, kA, kVRot: kV * 2 * Math.PI, kARot: kA * 2 * Math.PI },
    warnings,
  };
}

export function armSweep(input: ArmCalcInput, ratios: number[] = sweepRatios(8, 250)): RatioSweep {
  return ratioSweep(ratios, (ratio) => {
    const r = armCalcResult({ ...input, ratio });
    return { reaches: r.forward.reaches && r.back.reaches, timeS: Math.max(r.forward.timeS, r.back.timeS), margin: r.safetyMargin };
  });
}
