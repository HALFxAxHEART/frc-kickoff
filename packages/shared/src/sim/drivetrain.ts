import { getMotor, freeSpeedRadPerSec } from "./motors";

export const GRAVITY = 9.80665;

export interface DrivetrainInput {
  motorId: string;
  /** Total drive motors on the robot (swerve: 4 drive motors; tank: 4 or 6). */
  numMotors: number;
  /** Motor-to-wheel reduction, e.g. 6.75 means the motor turns 6.75 times per wheel turn. */
  gearRatio: number;
  wheelDiameterM: number;
  robotMassKg: number;
  voltage: number;
  /** Fraction (0-1) of motor torque that reaches the floor after gearbox/belt/bevel losses. */
  efficiency: number;
  /** Stator current limit per motor in amps. */
  currentLimitA: number;
  /** Coefficient of friction between wheel and carpet. */
  frictionCoeff: number;
  /** Fraction (0-1) of the robot weight that sits on driven wheels. 1 = every wheel is driven. */
  drivenWeightFraction: number;
  /** Distance for the sprint-time answer. */
  distanceM: number;
}

export type LimitingFactor = "traction" | "current" | "motor";

export interface DrivetrainResult {
  /** Wheel speed with no load, motor free speed scaled by voltage (m/s). */
  freeSpeedMPerSec: number;
  /** Force at the floor if the motors were pinned at the current limit (N). */
  currentLimitedForceN: number;
  /** Most force the tyres can put into the carpet before they slip (N). */
  tractionLimitForceN: number;
  /** Acceleration at the moment of launch (m/s^2). */
  launchAccelMPerSec2: number;
  launchLimit: LimitingFactor;
  /** Stator current per motor at launch (A). */
  launchCurrentPerMotorA: number;
  /** Per-motor current if the motors were pinned at stall voltage (no limit). */
  unlimitedLaunchCurrentPerMotorA: number;
  /** Time to cover `distanceM` starting from rest (s); null if it never gets there within 30 s. */
  timeToDistanceS: number | null;
  speedAtDistanceMPerSec: number | null;
  /** Time to reach 90% of the free speed (s); null if never in 30 s. */
  timeTo90PctS: number | null;
  /** Time spent traction-limited at the start (s). */
  tractionLimitedTimeS: number;
  trace: { tSeconds: number; position: number; velocity: number }[];
}

/**
 * Straight-line launch of a robot from rest. Each step: motor torque from the signed DC model
 * (same equations as motorTorqueNm), clipped at the stator current limit, turned into wheel force
 * through ratio and efficiency, then clipped at the traction limit mu*m*g*drivenFraction.
 * Euler steps of 1 ms.
 */
export function simulateDrivetrain(input: DrivetrainInput): DrivetrainResult {
  const motor = getMotor(input.motorId);
  const r = input.wheelDiameterM / 2;
  const R = 12 / motor.stallCurrentA;
  const Kt = motor.stallTorqueNm / motor.stallCurrentA;
  const Kv = freeSpeedRadPerSec(motor) / (12 - R * motor.freeCurrentA);
  const noLoadMotorRad = Kv * input.voltage;
  const freeSpeed = (noLoadMotorRad / input.gearRatio) * r;

  const tractionForce = input.frictionCoeff * input.robotMassKg * GRAVITY * input.drivenWeightFraction;
  const forceAtCurrent = (currentPerMotor: number) => (input.numMotors * Kt * currentPerMotor * input.gearRatio * input.efficiency) / r;
  const currentLimitedForce = forceAtCurrent(input.currentLimitA);

  const step = (v: number) => {
    const motorRad = (v / r) * input.gearRatio;
    const modelCurrent = Math.max(0, (input.voltage - motorRad / Kv) / R);
    const current = Math.min(modelCurrent, input.currentLimitA);
    const motorForce = forceAtCurrent(current);
    const force = Math.min(motorForce, tractionForce);
    const limit: LimitingFactor = motorForce > tractionForce ? "traction" : modelCurrent > input.currentLimitA ? "current" : "motor";
    return { force, current, limit };
  };

  const launch = step(0);
  const dt = 0.001;
  const maxT = 30;
  let t = 0;
  let v = 0;
  let x = 0;
  let timeToDistance: number | null = null;
  let speedAtDistance: number | null = null;
  let timeTo90: number | null = null;
  let tractionTime = 0;
  const trace: DrivetrainResult["trace"] = [{ tSeconds: 0, position: 0, velocity: 0 }];
  while (t < maxT) {
    const s = step(v);
    if (s.limit === "traction") tractionTime += dt;
    const a = s.force / input.robotMassKg;
    const vNew = v + a * dt;
    const xNew = x + 0.5 * (v + vNew) * dt;
    t += dt;
    if (timeToDistance === null && xNew >= input.distanceM && input.distanceM > 0) {
      const frac = (input.distanceM - x) / Math.max(xNew - x, 1e-12);
      timeToDistance = t - dt + frac * dt;
      speedAtDistance = v + frac * (vNew - v);
    }
    if (timeTo90 === null && vNew >= 0.9 * freeSpeed) timeTo90 = t;
    v = vNew;
    x = xNew;
    if (Math.round(t / dt) % 20 === 0) trace.push({ tSeconds: t, position: x, velocity: v });
    if (timeToDistance !== null && timeTo90 !== null && t > (timeToDistance ?? 0) + 0.5) break;
    if (a * dt < 1e-9 && s.force <= 0) break;
  }

  return {
    freeSpeedMPerSec: freeSpeed,
    currentLimitedForceN: currentLimitedForce,
    tractionLimitForceN: tractionForce,
    launchAccelMPerSec2: launch.force / input.robotMassKg,
    launchLimit: launch.limit,
    launchCurrentPerMotorA: launch.limit === "traction" ? (launch.force * r) / (input.numMotors * Kt * input.gearRatio * input.efficiency) : launch.current,
    unlimitedLaunchCurrentPerMotorA: input.voltage / R,
    timeToDistanceS: timeToDistance,
    speedAtDistanceMPerSec: speedAtDistance,
    timeTo90PctS: timeTo90,
    tractionLimitedTimeS: tractionTime,
    trace,
  };
}

/** Wheel speed (m/s) from motor RPM, reduction and wheel diameter. */
export function wheelSpeedMPerSec(motorRPM: number, gearRatio: number, wheelDiameterM: number): number {
  return ((motorRPM / 60) * Math.PI * wheelDiameterM) / gearRatio;
}

/** Total force each motor must share to push with `forceN` at the floor, as stator amps per motor. */
export function currentForPushForce(motorId: string, numMotors: number, gearRatio: number, wheelDiameterM: number, efficiency: number, forceN: number): number {
  const motor = getMotor(motorId);
  const Kt = motor.stallTorqueNm / motor.stallCurrentA;
  return (forceN * (wheelDiameterM / 2)) / (numMotors * Kt * gearRatio * efficiency);
}
