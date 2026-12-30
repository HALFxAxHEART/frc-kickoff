import { motorConstants, profileMove, type MotionResult } from "./motion";
import { operatingPoint } from "./motor-compare";
import { getMotor } from "./motors";
import { DEG_TO_RAD, INCH_TO_M, LB_TO_KG, RAD_TO_DEG } from "./units";

export interface TurretInput {
  /** Moment of inertia of everything that turns, about the turret axis (kg·m²). */
  inertiaKgM2: number;
  motorId: string;
  numMotors: number;
  /** Gearbox or belt reduction before the pinion. */
  gearboxRatio: number;
  pinionTeeth: number;
  ringTeeth: number;
  currentLimitA: number;
  /** Friction of the bearing and cable chain, at the turret (N·m). */
  frictionNm: number;
  efficiency: number;
  volts: number;
  /** Rotor inertia of one motor (kg·m²). Not published by vendors: an estimate. */
  rotorKgM2: number;
}

export const turretRatio = (i: Pick<TurretInput, "gearboxRatio" | "pinionTeeth" | "ringTeeth">): number =>
  i.pinionTeeth > 0 ? (i.gearboxRatio * i.ringTeeth) / i.pinionTeeth : 0;

/** I = m·k² from a weight and a radius of gyration. */
export const inertiaFromWeight = (weightLb: number, radiusIn: number): number => weightLb * LB_TO_KG * (radiusIn * INCH_TO_M) ** 2;

/** 1 lb·in² in kg·m². */
export const LBIN2_TO_KGM2 = LB_TO_KG * INCH_TO_M * INCH_TO_M;

/** Fastest rest-to-rest turn of `deg` degrees. */
export function turretTurn(i: TurretInput, deg: number): MotionResult {
  const motor = getMotor(i.motorId);
  const g = turretRatio(i);
  const { kt } = motorConstants(motor);
  const push = (_x: number, v: number) => operatingPoint(motor, v * g, i.volts, i.currentLimitA).torqueNm * i.numMotors * g * i.efficiency;
  const brakeNm = (kt * Math.min(i.currentLimitA, motor.stallCurrentA) * i.numMotors * g) / i.efficiency;
  return profileMove({
    travel: deg * DEG_TO_RAD,
    mass: i.inertiaKgM2 + i.numMotors * i.rotorKgM2 * g * g,
    drive: push,
    brake: () => brakeNm,
    load: () => i.frictionNm,
  });
}

/** Steady top speed against friction (deg/s). 0 when friction is more than the motors can push. */
export function turretTopSpeedDegPerSec(i: TurretInput): number {
  const motor = getMotor(i.motorId);
  const g = turretRatio(i);
  if (!(g > 0)) return 0;
  const { resistanceOhm, kt, kv } = motorConstants(motor);
  const needA = motor.freeCurrentA + i.frictionNm / (g * i.numMotors * i.efficiency * kt);
  if (needA > i.currentLimitA) return 0;
  return Math.max(0, (kv * (i.volts - needA * resistanceOhm)) / g) * RAD_TO_DEG;
}

/**
 * Turret speed needed to stay on a goal (deg/s): the robot's spin plus the rate the direction to the goal changes,
 * v ÷ distance when driving square across it (the worst case), with both adding.
 */
export function trackingRateDegPerSec(spinDegPerSec: number, driveFtPerSec: number, distanceFt: number): number {
  if (!(distanceFt > 0)) return Infinity;
  return Math.abs(spinDegPerSec) + (Math.abs(driveFtPerSec) / distanceFt) * RAD_TO_DEG;
}

/** Every turret angle inside the travel that points the same way as `targetDeg`. */
export function reachableAngles(targetDeg: number, minDeg: number, maxDeg: number): number[] {
  const out: number[] = [];
  for (let a = targetDeg + Math.ceil((minDeg - targetDeg - 1e-9) / 360) * 360; a <= maxDeg + 1e-9; a += 360) out.push(a);
  return out;
}

export interface AimChoice {
  /** Where the turret should go. In the dead zone this is the nearest end of travel. */
  angleDeg: number;
  reachable: boolean;
  /** Signed turn from the current angle. */
  moveDeg: number;
  /** True when the turret has to go the long way round because the short way passes the end of travel. */
  unwraps: boolean;
}

/** Wrap logic: the reachable angle closest to where the turret is now (ties: closest to the middle of travel). */
export function chooseAim(targetDeg: number, currentDeg: number, minDeg: number, maxDeg: number): AimChoice {
  const options = reachableAngles(targetDeg, minDeg, maxDeg);
  const mid = (minDeg + maxDeg) / 2;
  const short = ((((targetDeg - currentDeg) % 360) + 540) % 360) - 180;
  if (options.length === 0) {
    const gap = (a: number) => Math.abs(((((targetDeg - a) % 360) + 540) % 360) - 180);
    const end = gap(minDeg) < gap(maxDeg) ? minDeg : maxDeg;
    return { angleDeg: end, reachable: false, moveDeg: end - currentDeg, unwraps: false };
  }
  const best = options.reduce((b, a) => {
    const d = Math.abs(a - currentDeg) - Math.abs(b - currentDeg);
    return d < -1e-9 || (Math.abs(d) <= 1e-9 && Math.abs(a - mid) < Math.abs(b - mid)) ? a : b;
  });
  return { angleDeg: best, reachable: true, moveDeg: best - currentDeg, unwraps: Math.abs(best - currentDeg) > Math.abs(short) + 1e-6 };
}

export interface TravelInfo {
  spanDeg: number;
  /** Directions the turret cannot point at all. */
  deadDeg: number;
  /** Directions reachable at two different turret angles. */
  overlapDeg: number;
  /** How far it has to swing when the target walks past one end. */
  unwrapDeg: number;
}

export function travelInfo(minDeg: number, maxDeg: number): TravelInfo {
  const spanDeg = Math.max(0, maxDeg - minDeg);
  return { spanDeg, deadDeg: Math.max(0, 360 - spanDeg), overlapDeg: Math.max(0, spanDeg - 360), unwrapDeg: Math.min(spanDeg, 360) };
}

/** Smallest step the motor encoder can see, at the turret (deg). */
export const encoderStepDeg = (countsPerRotorRev: number, ratio: number): number => (countsPerRotorRev > 0 && ratio > 0 ? 360 / (countsPerRotorRev * ratio) : 0);

/** Sideways miss at a distance for an aim error (inches). */
export const missIn = (errorDeg: number, distanceFt: number): number => distanceFt * 12 * Math.tan(errorDeg * DEG_TO_RAD);

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
const frac = (v: number) => v - Math.floor(v);

export interface CrtInfo {
  /** Turret turns before the pair of readings repeats. */
  rangeTurns: number;
  /** Total error allowed between the two readings, at the turret (deg). */
  errorBudgetDeg: number;
  commonFactor: number;
}

/** Two absolute encoders on pinions of a and b teeth, both on a gear of n teeth. */
export function crtInfo(a: number, b: number, n: number): CrtInfo | null {
  if (![a, b, n].every((v) => Number.isInteger(v) && v > 0)) return null;
  const g = gcd(a, b);
  return { rangeTurns: (a * b) / g / n, errorBudgetDeg: (90 * g) / n, commonFactor: g };
}

/** Encoder readings (0 to 1 rev) with the turret at this many turns from zero. */
export const crtReadings = (turns: number, a: number, b: number, n: number): { a: number; b: number } => ({ a: frac((turns * n) / a), b: frac((turns * n) / b) });

/** Turret position in turns from the two readings, or null when nothing fits. */
export function crtSolve(readA: number, readB: number, a: number, b: number, n: number): number | null {
  const info = crtInfo(a, b, n);
  if (!info) return null;
  let best: number | null = null;
  let bestErr = info.commonFactor / b / 4;
  for (let k = 0; ((k + readA) * a) / n < info.rangeTurns - 1e-9; k++) {
    const turns = ((k + readA) * a) / n;
    const d = frac((turns * n) / b - readB);
    const err = Math.min(d, 1 - d);
    if (err < bestErr) {
      bestErr = err;
      best = turns;
    }
  }
  return best;
}
