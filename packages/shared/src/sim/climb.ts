import { motorConstants, profileMove, type MotionResult } from "./motion";
import { operatingPoint } from "./motor-compare";
import { getMotor } from "./motors";
import { DEG_TO_RAD, INCH_TO_M, LB_TO_KG, LB_TO_N } from "./units";

/** Rotor inertia of one motor, kg·m². Our estimate for a Kraken-size rotor; at high ratios it is what limits acceleration. */
const ROTOR_KGM2 = 0.5e-4;

export type ClimbKind = "winch" | "arm";

export interface ClimbInput {
  kind: ClimbKind;
  robotLb: number;
  partnerLb: number;
  motorId: string;
  numMotors: number;
  ratio: number;
  currentLimitA: number;
  efficiency: number;
  volts: number;
  /** Winch: bare drum diameter, rope diameter, drum width between flanges, wraps left on when fully extended, lift height. */
  drumDiaIn: number;
  ropeDiaIn: number;
  drumWidthIn: number;
  deadWraps: number;
  heightIn: number;
  /** Arm: pivot to robot centre of gravity, and the swing measured from level. */
  armIn: number;
  startDeg: number;
  endDeg: number;
}

/**
 * Radius at the middle of the rope after `ropeIn` inches have wound on top of the dead wraps.
 * Layers stack straight on each other (rope nests a little in real life, so this is slightly large).
 */
export function drumRadiusIn(i: Pick<ClimbInput, "drumDiaIn" | "ropeDiaIn" | "drumWidthIn" | "deadWraps">, ropeIn: number): number {
  const rope = Math.max(0, i.ropeDiaIn);
  const bare = i.drumDiaIn / 2;
  if (rope === 0) return bare;
  const perLayer = Math.max(1, Math.floor(i.drumWidthIn / rope + 1e-9));
  let wraps = Math.max(0, Math.round(i.deadWraps));
  let layer = Math.floor(wraps / perLayer);
  let left = Math.max(0, ropeIn);
  // walk up the layers until the length is used
  for (;;) {
    const radius = bare + rope / 2 + layer * rope;
    const room = ((layer + 1) * perLayer - wraps) * 2 * Math.PI * radius;
    if (left <= room || layer > 50) return radius;
    left -= room;
    wraps = (layer + 1) * perLayer;
    layer++;
  }
}

export interface ClimbResult {
  totalLb: number;
  /** Winch: rope tension. Arm: the weight being swung. */
  linePullLb: number;
  /** Winch only: most the motors can pull at the current limit, at the fullest drum. */
  pullAvailableLb: number;
  /** Worst torque at the drum or pivot (N·m). */
  loadNm: number;
  /** Torque at the drum or pivot the motors can give at the current limit (N·m). */
  availableNm: number;
  /** available ÷ load */
  margin: number;
  move: MotionResult;
  liftIn: number;
  /** Winch drum diameter to the middle of the rope at the start and end. */
  startDiaIn: number;
  endDiaIn: number;
  /** Worst steady stator amps per motor while lifting. */
  statorA: number;
  /** Peak battery amps, all motors, at that load and the peak speed. */
  batteryA: number;
  /** Energy taken from the battery (J), at least the lifting energy ÷ efficiency. */
  energyJ: number;
  /** Weight × height (J). */
  usefulJ: number;
  heatPerMotorJ: number;
  holdCurrentA: number;
  holdHeatW: number;
  /** Torque the load puts back into the motor side, per motor (N·m). Gearbox friction helps. */
  backDriveMotorNm: number;
  /** Brake mode with power: how fast it creeps down (in/s). */
  brakeSinkInPerSec: number;
}

export function climbResult(i: ClimbInput): ClimbResult {
  const motor = getMotor(i.motorId);
  const { resistanceOhm, kt, kv } = motorConstants(motor);
  const totalLb = i.robotLb + i.partnerLb;
  const weightN = totalLb * LB_TO_N;
  const massKg = totalLb * LB_TO_KG;
  const g = i.ratio;
  const winch = i.kind === "winch";

  const armM = i.armIn * INCH_TO_M;
  const sweep = Math.max(0, (i.endDeg - i.startDeg) * DEG_TO_RAD);
  const travel = winch ? i.heightIn * INCH_TO_M : sweep;
  /** metres per radian of the drum, at position x */
  const radiusM = (x: number) => drumRadiusIn(i, x / INCH_TO_M) * INCH_TO_M;
  /** torque at the output shaft needed at position x */
  const loadAt = (x: number) => (winch ? weightN * radiusM(x) : weightN * armM * Math.cos(i.startDeg * DEG_TO_RAD + x));
  /** output speed (rad/s) for a position speed v */
  const outSpeed = (x: number, v: number) => (winch ? v / radiusM(x) : v);
  const outTorque = (w: number) => operatingPoint(motor, w * g, i.volts, i.currentLimitA).torqueNm * i.numMotors * g * i.efficiency;
  const availableNm = outTorque(0);
  const brakeNm = (kt * Math.min(i.currentLimitA, motor.stallCurrentA) * i.numMotors * g) / i.efficiency;

  // the spinning rotors act like extra mass on the rope (or extra inertia at the pivot)
  const rotor = i.numMotors * ROTOR_KGM2 * g * g;
  const move = profileMove({
    travel,
    mass: winch ? massKg + rotor / radiusM(0) ** 2 : massKg * armM * armM + rotor,
    drive: (x, v) => outTorque(outSpeed(x, v)) / (winch ? radiusM(x) : 1),
    brake: (x) => brakeNm / (winch ? radiusM(x) : 1),
    load: (x) => (winch ? weightN : loadAt(x)),
  });

  const samples = 200;
  let loadNm = 0;
  let worstX = 0;
  for (let k = 0; k <= samples; k++) {
    const x = (travel * k) / samples;
    if (Math.abs(loadAt(x)) > loadNm) {
      loadNm = Math.abs(loadAt(x));
      worstX = x;
    }
  }
  const ampsFor = (torqueNm: number) => motor.freeCurrentA + Math.max(0, torqueNm) / (g * i.numMotors * i.efficiency * kt);
  const statorA = ampsFor(loadNm);
  const peakMotorRad = outSpeed(worstX, move.peakVelocity) * g;
  const batteryA = move.reaches ? (i.numMotors * statorA * (statorA * resistanceOhm + peakMotorRad / kv)) / i.volts : 0;

  // energy: integrate the recorded move, using the current the load needs plus the current that accelerates it
  let energyJ = 0;
  let heatPerMotorJ = 0;
  for (let k = 1; k < move.trace.length; k++) {
    const a = move.trace[k - 1]!;
    const b = move.trace[k]!;
    const dt = b.tSeconds - a.tSeconds;
    const x = (a.position + b.position) / 2;
    const w = outSpeed(x, (a.velocity + b.velocity) / 2) * g;
    const amps = ampsFor(loadAt(x));
    energyJ += i.numMotors * amps * (amps * resistanceOhm + w / kv) * dt;
    heatPerMotorJ += amps * amps * resistanceOhm * dt;
  }

  const holdCurrentA = loadNm / (g * i.numMotors * kt);
  const backDriveMotorNm = (loadNm * i.efficiency) / (g * i.numMotors);
  // a shorted brushless motor is a damper: torque = Kt²/R × speed
  const creepRad = backDriveMotorNm / ((kt * kt) / resistanceOhm);
  const holdRadiusIn = winch ? drumRadiusIn(i, i.heightIn) : i.armIn;

  return {
    totalLb,
    linePullLb: totalLb,
    pullAvailableLb: winch ? availableNm / radiusM(travel) / LB_TO_N : 0,
    loadNm,
    availableNm,
    margin: loadNm > 0 ? availableNm / loadNm : Infinity,
    move,
    liftIn: winch ? i.heightIn : i.armIn * (Math.sin(i.endDeg * DEG_TO_RAD) - Math.sin(i.startDeg * DEG_TO_RAD)),
    startDiaIn: 2 * drumRadiusIn(i, 0),
    endDiaIn: 2 * drumRadiusIn(i, i.heightIn),
    statorA,
    batteryA,
    energyJ: move.reaches ? energyJ : 0,
    usefulJ: winch ? weightN * travel : weightN * armM * (Math.sin(i.endDeg * DEG_TO_RAD) - Math.sin(i.startDeg * DEG_TO_RAD)),
    heatPerMotorJ: move.reaches ? heatPerMotorJ : 0,
    holdCurrentA,
    holdHeatW: holdCurrentA * holdCurrentA * resistanceOhm,
    backDriveMotorNm,
    brakeSinkInPerSec: (creepRad / g) * holdRadiusIn,
  };
}

export interface RatioPoint {
  ratio: number;
  timeS: number | null;
  margin: number;
}

/** Climb time against ratio, for the chart. */
export function climbSweep(input: ClimbInput): RatioPoint[] {
  const top = Math.max(100, input.ratio * 2);
  const points: RatioPoint[] = [];
  for (let k = 0; k <= 60; k++) {
    const ratio = Math.round(4 * (top / 4) ** (k / 60) * 10) / 10;
    const r = climbResult({ ...input, ratio });
    points.push({ ratio, margin: r.margin, timeS: r.move.reaches && r.margin >= 1 && r.move.timeS < 30 ? r.move.timeS : null });
  }
  return points;
}
