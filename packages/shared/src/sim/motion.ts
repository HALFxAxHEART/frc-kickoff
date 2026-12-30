import { freeSpeedRadPerSec, motorTorqueNm, type MotorSpec } from "./motors";

/** Electrical constants of one motor, the same model motorTorqueNm uses. */
export interface MotorConstants {
  resistanceOhm: number;
  /** N·m per amp */
  kt: number;
  /** rad/s per volt */
  kv: number;
}

export function motorConstants(motor: MotorSpec): MotorConstants {
  const resistanceOhm = 12 / motor.stallCurrentA;
  return {
    resistanceOhm,
    kt: motor.stallTorqueNm / motor.stallCurrentA,
    kv: freeSpeedRadPerSec(motor) / (12 - resistanceOhm * motor.freeCurrentA),
  };
}

/** Largest torque one motor makes with a stator current limit (N·m). */
export function limitedTorqueNm(motor: MotorSpec, currentLimitA: number): number {
  return motorConstants(motor).kt * Math.max(0, Math.min(currentLimitA, motor.stallCurrentA));
}

/** Torque of one motor driving forward at this rotor speed, held inside ± the current limit (N·m). */
export function driveTorqueNm(motor: MotorSpec, rotorRadPerSec: number, voltage: number, currentLimitA: number): number {
  const cap = limitedTorqueNm(motor, currentLimitA);
  return Math.max(-cap, Math.min(cap, motorTorqueNm(motor, rotorRadPerSec, voltage, 1)));
}

/**
 * One moving thing on one axis. Linear: x in m, mass in kg, forces in N. Rotating: x in rad, inertia in kg·m², torques in N·m.
 * Forces are along the direction of travel.
 */
export interface MotionModel {
  travel: number;
  mass: number;
  /** Force the motors can push forward with at this position and speed. */
  drive: (x: number, v: number) => number;
  /** Force the motors can brake with at this position and speed (a positive number). */
  brake: (x: number, v: number) => number;
  /** Force resisting the motion at this position (gravity minus spring). Negative = it helps. */
  load: (x: number) => number;
}

export interface Trapezoid {
  cruiseVelocity: number;
  acceleration: number;
  timeS: number;
}

export interface MotionResult {
  /** False when the motors cannot get it to the end. */
  reaches: boolean;
  /** False when the motors cannot brake hard enough to stop at the end without hitting the hard stop. */
  canStop: boolean;
  timeS: number;
  peakVelocity: number;
  peakAcceleration: number;
  /** position and velocity against time. */
  trace: { tSeconds: number; position: number; velocity: number }[];
  /** A gentler constant-acceleration profile (80 % of what is available) that is safe to put in code. Null when there is none. */
  trapezoid: Trapezoid | null;
}

const STEPS = 4000;
const NO_MOVE: MotionResult = { reaches: false, canStop: true, timeS: 0, peakVelocity: 0, peakAcceleration: 0, trace: [], trapezoid: null };

/** Time for a plain trapezoid (or triangle) profile. */
export function trapezoidTime(travel: number, cruiseVelocity: number, acceleration: number): number {
  if (travel <= 0) return 0;
  if (travel >= (cruiseVelocity * cruiseVelocity) / acceleration) return travel / cruiseVelocity + cruiseVelocity / acceleration;
  return 2 * Math.sqrt(travel / acceleration);
}

/**
 * Fastest rest-to-rest move: speed up as hard as the motors allow, then brake as hard as they allow, arriving stopped.
 * Worked in position steps: v² grows by 2·a·dx from the start, and (backwards) from the end; the lower of the two wins.
 */
export function profileMove(m: MotionModel): MotionResult {
  if (!(m.travel > 0) || !(m.mass > 0)) return NO_MOVE;
  const dx = m.travel / STEPS;
  const up = new Array<number>(STEPS + 1).fill(0);
  for (let i = 0; i < STEPS; i++) {
    const v = up[i]!;
    const x = i * dx;
    const a = (m.drive(x, v) - m.load(x)) / m.mass;
    let next = Math.sqrt(Math.max(0, v * v + 2 * a * dx));
    // One step must not jump past the speed where the drive only just carries the load.
    const pull = (speed: number) => m.drive(x, speed) - m.load(x);
    if (pull(v) > 0 !== pull(next) > 0) {
      let faster = Math.max(v, next);
      let slower = Math.min(v, next);
      for (let k = 0; k < 40; k++) {
        const mid = (faster + slower) / 2;
        if (pull(mid) > 0) slower = mid;
        else faster = mid;
      }
      next = slower;
    }
    if (next <= 1e-9) return NO_MOVE;
    up[i + 1] = next;
  }
  const down = new Array<number>(STEPS + 1).fill(0);
  let canStop = true;
  for (let i = STEPS; i > 0; i--) {
    const v = down[i]!;
    const x = i * dx;
    const d = (m.brake(x, v) + m.load(x)) / m.mass;
    if (d <= 0) canStop = false;
    down[i - 1] = Math.sqrt(Math.max(0, v * v + 2 * d * dx));
  }
  // If it cannot brake at all somewhere, report the accelerate-only run into the hard stop.
  const v = up.map((u, i) => (canStop ? Math.min(u, down[i]!) : u));
  const trace = [{ tSeconds: 0, position: 0, velocity: 0 }];
  let t = 0;
  let peakVelocity = 0;
  let peakAcceleration = 0;
  for (let i = 0; i < STEPS; i++) {
    const a = v[i]!;
    const b = v[i + 1]!;
    const sum = a + b;
    if (sum <= 1e-12) return NO_MOVE;
    const dt = (2 * dx) / sum;
    t += dt;
    peakVelocity = Math.max(peakVelocity, b);
    // speeding up only: this is what loads the belt or rope; braking is helped by gravity on the way up
    peakAcceleration = Math.max(peakAcceleration, (b - a) / dt);
    if ((i + 1) % 20 === 0) trace.push({ tSeconds: t, position: (i + 1) * dx, velocity: b });
  }

  let trapezoid: Trapezoid | null = null;
  const cruise = 0.8 * Math.max(...up);
  let accel = Infinity;
  for (let i = 0; i <= 100; i++) {
    const x = (i / 100) * m.travel;
    const load = m.load(x);
    // the same profile has to work in both directions, so gravity counts against both speeding up and braking
    accel = Math.min(accel, (m.drive(x, cruise) - Math.abs(load)) / m.mass, (m.brake(x, cruise) - Math.abs(load)) / m.mass);
  }
  accel *= 0.8;
  if (accel > 0 && cruise > 0) trapezoid = { cruiseVelocity: cruise, acceleration: accel, timeS: trapezoidTime(m.travel, cruise, accel) };

  return { reaches: true, canStop, timeS: t, peakVelocity, peakAcceleration, trace, trapezoid };
}
