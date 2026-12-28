import { getMotor, freeSpeedRadPerSec } from "./motors";
import { limitedTorqueNm } from "./motion";
import { INCH_TO_M, LB_TO_N } from "./units";
import { lieOf, type GamePiece } from "./game-pieces";
import { outlineExtent } from "./outline";

export interface RollerInput {
  motorId: string;
  numMotors: number;
  /** Motor turns per roller turn. */
  ratio: number;
  rollerDiameterIn: number;
  currentLimitA: number;
  efficiency: number;
  robotSpeedFtPerSec: number;
}

export interface RollerResult {
  rollerRpm: number;
  /** No-load surface speed, ft/s. */
  freeSurfaceFtPerSec: number;
  /** 80 % of free: the planning number for a working roller. */
  workingSurfaceFtPerSec: number;
  /** working surface speed ÷ robot speed */
  speedRatio: number | null;
  /** Force at the roller surface at the current limit, lb. */
  pullForceLb: number;
  /** Ratio that would give exactly 2× robot speed. */
  ratioFor2x: number | null;
  warnings: string[];
}

const WORKING_SPEED_FACTOR = 0.8;

export function rollerResult(input: RollerInput): RollerResult {
  const motor = getMotor(input.motorId);
  const ratio = Math.max(0.1, input.ratio);
  const D = Math.max(0.25, input.rollerDiameterIn);
  const rollerRadPerSec = freeSpeedRadPerSec(motor) / ratio;
  const free = (rollerRadPerSec * (D / 2)) / 12;
  const working = free * WORKING_SPEED_FACTOR;
  const v = input.robotSpeedFtPerSec;
  const speedRatio = v > 0 ? working / v : null;
  const torque = limitedTorqueNm(motor, input.currentLimitA) * Math.max(1, input.numMotors) * ratio * Math.max(0.05, Math.min(1, input.efficiency));
  const pullForceLb = torque / ((D / 2) * INCH_TO_M) / LB_TO_N;
  const warnings: string[] = [];
  if (speedRatio !== null && speedRatio < 2) warnings.push(`Rollers run at ${speedRatio.toFixed(1)}× robot speed. Under 2× the intake tends to push pieces away when you drive at them.`);
  if (speedRatio !== null && speedRatio > 4) warnings.push("Over 4× robot speed: pieces can bounce off, and you are giving up pull force you could have.");
  if (pullForceLb < 5) warnings.push("Less than about 5 lb of pull at the roller. A jam or a heavy piece can stall it.");
  if (input.currentLimitA > 60) warnings.push("Roller intakes stall often; a limit above 60 A cooks motors. 20 to 40 A is typical.");
  if (D < 0.75 || D > 6) warnings.push("Intake rollers and wheels are usually 1 to 4 in.");
  if (v > 20) warnings.push("Robot speed above 20 ft/s is faster than current swerve drives.");
  return {
    rollerRpm: (rollerRadPerSec * 60) / (2 * Math.PI),
    freeSurfaceFtPerSec: free,
    workingSurfaceFtPerSec: working,
    speedRatio,
    pullForceLb,
    ratioFor2x: v > 0 ? (freeSpeedRadPerSec(motor) * (D / 2) * WORKING_SPEED_FACTOR) / (2 * v * 12) : null,
    warnings,
  };
}

export type PieceStiffness = "foam" | "rigid" | "inflated";

export interface CompressionRange {
  label: string;
  minIn: number;
  maxIn: number;
  note: string;
}

/** Starting ranges for INTAKE squeeze, from the team knowledge base (intake chapter). Prototype around them. */
export const INTAKE_COMPRESSION: Record<PieceStiffness, CompressionRange> = {
  foam: { label: "Soft foam (notes, foam balls)", minIn: 0.25, maxIn: 0.5, note: "The piece gives, so use a hard roller and let the piece squish." },
  rigid: { label: "Hard (PVC pipe, plastic)", minIn: 0.5, maxIn: 0.75, note: "The piece will not give, so the wheels must: use compliant or flex wheels, or a sprung roller." },
  inflated: { label: "Inflated balls and cubes", minIn: 1, maxIn: 2, note: "Inflation changes; test at both ends of the allowed pressure." },
};

/** What the calculator starts from for a shared game piece: the size the rollers squeeze (its thinner side view size) and how hard it is. */
export function compressionStart(piece: GamePiece, lie: string): { sizeIn: number; stiffness: PieceStiffness } {
  const e = outlineExtent(lieOf(piece, lie).side, 0);
  const sizeIn = Math.round(Math.min(e.left + e.right, e.up + e.down) * 100) / 100;
  // inflated pieces are the ones that like about an inch of squeeze
  const stiffness: PieceStiffness = piece.squeezeIn >= 1 ? "inflated" : piece.stiffnessNPerM >= 10000 ? "rigid" : "foam";
  return { sizeIn, stiffness };
}

export interface CompressionResult {
  squishIn: number;
  percent: number;
  verdict: "none" | "low" | "ok" | "high";
}

export function compressionResult(pieceIn: number, gapIn: number, range: { minIn: number; maxIn: number }): CompressionResult {
  const size = Math.max(0.01, pieceIn);
  const squishIn = size - gapIn;
  const verdict = squishIn <= 0 ? "none" : squishIn < range.minIn - 1e-9 ? "low" : squishIn > range.maxIn + 1e-9 ? "high" : "ok";
  return { squishIn, percent: (squishIn / size) * 100, verdict };
}
