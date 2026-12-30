import { motorConstants } from "./motion";
import { getMotor, type MotorSpec } from "./motors";

/**
 * One motor under a stator current limit, with free current counted as lost torque:
 * I = min(limit, (V − ω/Kv) ÷ R), shaft torque = Kt × (I − I_free). No supply limit, no battery sag, trapezoidal losses only.
 */
export interface OperatingPoint {
  statorA: number;
  /** Battery-side amps, assuming a lossless controller: stator × (motor volts ÷ supply volts). */
  supplyA: number;
  torqueNm: number;
  powerW: number;
  /** 0 to 1 */
  efficiency: number;
  /** I²R in the winding */
  heatW: number;
}

/** What one motor does at this rotor speed (rad/s) with the throttle wide open. */
export function operatingPoint(motor: MotorSpec, radPerSec: number, volts: number, limitA: number): OperatingPoint {
  const { resistanceOhm: r, kt, kv } = motorConstants(motor);
  const statorA = Math.max(0, Math.min(limitA, motor.stallCurrentA, (volts - radPerSec / kv) / r));
  const torqueNm = kt * Math.max(0, statorA - motor.freeCurrentA);
  const motorVolts = statorA * r + radPerSec / kv;
  const powerW = torqueNm * radPerSec;
  const electricalW = motorVolts * statorA;
  return {
    statorA,
    supplyA: volts > 0 ? (statorA * motorVolts) / volts : 0,
    torqueNm,
    powerW,
    efficiency: electricalW > 0 ? powerW / electricalW : 0,
    heatW: statorA * statorA * r,
  };
}

/** Rotor speed with no load at this voltage (rad/s). */
export function freeSpeedAt(motor: MotorSpec, volts: number): number {
  const { resistanceOhm, kv } = motorConstants(motor);
  return Math.max(0, kv * (volts - motor.freeCurrentA * resistanceOhm));
}

export interface MotorSummary {
  freeRpm: number;
  /** Torque with the rotor stopped, at the current limit (N·m). */
  torqueAtLimitNm: number;
  /** Speed above which the limit no longer matters and voltage sets the torque (rpm). */
  kneeRpm: number;
  peakPowerW: number;
  peakPowerRpm: number;
  peakEfficiency: number;
  /** Heat while held at the limit (W). */
  heatAtLimitW: number;
}

export interface CurvePoint extends OperatingPoint {
  rpm: number;
}

const RAD_PER_RPM = (2 * Math.PI) / 60;

/** Curves on a shared speed grid from 0 to maxRpm. Points above the motor's free speed are left out. */
export function motorCurve(motorId: string, volts: number, limitA: number, maxRpm: number, steps = 120): (CurvePoint | null)[] {
  const motor = getMotor(motorId);
  const free = freeSpeedAt(motor, volts);
  return Array.from({ length: steps + 1 }, (_, i) => {
    const rpm = (maxRpm * i) / steps;
    const w = rpm * RAD_PER_RPM;
    return w > free + 1e-9 ? null : { rpm, ...operatingPoint(motor, w, volts, limitA) };
  });
}

export function motorSummary(motorId: string, volts: number, limitA: number): MotorSummary {
  const motor = getMotor(motorId);
  const { resistanceOhm, kv } = motorConstants(motor);
  const free = freeSpeedAt(motor, volts);
  const stall = operatingPoint(motor, 0, volts, limitA);
  let peakPowerW = 0;
  let peakPowerW_w = 0;
  let peakEfficiency = 0;
  for (let i = 0; i <= 2000; i++) {
    const w = (free * i) / 2000;
    const p = operatingPoint(motor, w, volts, limitA);
    if (p.powerW > peakPowerW) {
      peakPowerW = p.powerW;
      peakPowerW_w = w;
    }
    peakEfficiency = Math.max(peakEfficiency, p.efficiency);
  }
  return {
    freeRpm: free / RAD_PER_RPM,
    torqueAtLimitNm: stall.torqueNm,
    kneeRpm: Math.max(0, kv * (volts - stall.statorA * resistanceOhm)) / RAD_PER_RPM,
    peakPowerW,
    peakPowerRpm: peakPowerW_w / RAD_PER_RPM,
    peakEfficiency,
    heatAtLimitW: stall.heatW,
  };
}

export interface JobInput {
  motorId: string;
  numMotors: number;
  /** What the mechanism needs at its own shaft. */
  loadNm: number;
  loadRpm: number;
  efficiency: number;
  volts: number;
  limitA: number;
}

export interface JobResult {
  /** The ratio (motor turns per mechanism turn) that leaves the most torque to spare. */
  ratio: number;
  /** Torque available ÷ torque needed, at the required speed. Below 1 the job cannot be done. */
  margin: number;
  motorRpm: number;
  freeFraction: number;
  /** Per motor, while doing the job (not flat out). */
  statorA: number;
  supplyA: number;
  heatW: number;
  /** Mechanism speed with no load at this ratio (rpm). */
  noLoadRpm: number;
}

/** Best single ratio (1:1 to 500:1) for one motor type doing a steady load at a steady speed. */
export function bestRatioForJob(input: JobInput): JobResult | null {
  const { numMotors, loadNm, loadRpm, efficiency, volts, limitA } = input;
  if (!(loadNm > 0) || !(loadRpm > 0) || !(efficiency > 0) || !(numMotors >= 1)) return null;
  const motor = getMotor(input.motorId);
  const { resistanceOhm, kt, kv } = motorConstants(motor);
  let ratio = 1;
  let margin = 0;
  for (let i = 0; i <= 1500; i++) {
    const g = Math.round(500 ** (i / 1500) * 100) / 100;
    const w = loadRpm * RAD_PER_RPM * g;
    const m = (operatingPoint(motor, w, volts, limitA).torqueNm * g * numMotors * efficiency) / loadNm;
    if (m > margin) {
      margin = m;
      ratio = g;
    }
  }
  if (margin <= 0) return null;
  const w = loadRpm * RAD_PER_RPM * ratio;
  const max = operatingPoint(motor, w, volts, limitA);
  const needA = motor.freeCurrentA + loadNm / (ratio * numMotors * efficiency * kt);
  const statorA = margin >= 1 ? needA : max.statorA;
  const motorVolts = statorA * resistanceOhm + w / kv;
  return {
    ratio,
    margin,
    motorRpm: w / RAD_PER_RPM,
    freeFraction: w / freeSpeedAt(motor, volts),
    statorA,
    supplyA: (statorA * motorVolts) / volts,
    heatW: statorA * statorA * resistanceOhm,
    noLoadRpm: freeSpeedAt(motor, volts) / RAD_PER_RPM / ratio,
  };
}
