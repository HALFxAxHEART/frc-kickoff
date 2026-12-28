import type { GamePiece } from "./game-pieces";
import { lieOf } from "./game-pieces";
import { squeezedIn } from "./flight3d";
import { simulateFlywheel, type FlywheelSimResult } from "./flywheel";
import { getMotor } from "./motors";
import { GRAVITY } from "./drivetrain";
import { INCH_TO_M, LB_TO_KG } from "./units";

export type ShooterStyle = "hood" | "two";
export type ShooterStiffness = "foam" | "inflated" | "hard";

export interface PiecePreset {
  id: string;
  label: string;
  /** The dimension that gets squeezed, in (ball diameter; a ring's thickness). */
  sizeIn: number;
  massLb: number;
  stiffness: ShooterStiffness;
  minPct: number;
  maxPct: number;
  source: string;
}

/** Past games, for practice. Sizes and weights: team knowledge base, shooter chapter section 2.1 (most weights unverified). */
export const PIECE_PRESETS: PiecePreset[] = [
  { id: "fuel-2026", label: "2026 Fuel (foam ball)", sizeIn: 5.91, massLb: 0.47, stiffness: "foam", minPct: 10, maxPct: 20, source: "Size and weight: 2026 manual 5.10.1. Team 4414 ran 14 to 15 %." },
  { id: "note-2024", label: "2024 Note (foam ring, squeeze on thickness)", sizeIn: 2, massLb: 0.52, stiffness: "foam", minPct: 18, maxPct: 31, source: "Team 1690 ran about 18 %, team 2056 31 % of thickness." },
  { id: "powercell-2020", label: "2020 Power Cell (foam ball)", sizeIn: 7, massLb: 0.31, stiffness: "foam", minPct: 21, maxPct: 36, source: "1.5 to 2.5 in, a community rule of thumb (unverified)." },
  { id: "cargo-2022", label: "2022 Cargo (inflated ball)", sizeIn: 9.5, massLb: 0.59, stiffness: "inflated", minPct: 10, maxPct: 21, source: "Typically 1 to 2 in; inflation changed the shot." },
];

export const STIFFNESS_WINDOW: Record<ShooterStiffness, { label: string; minPct: number; maxPct: number; note: string }> = {
  foam: { label: "Soft foam", minPct: 10, maxPct: 25, note: "Prototype at 10, 15, 20 and 25 % and pick from the data." },
  inflated: { label: "Medium (inflated or firm foam)", minPct: 10, maxPct: 20, note: "Test with the piece at both ends of its allowed pressure." },
  hard: { label: "Hard ball", minPct: 3, maxPct: 8, note: "Weak guidance: there is little data for hard pieces. Use soft wheels and test." },
};

// ---------------------------------------------------------------- any game piece

export function stiffnessClass(g: GamePiece): ShooterStiffness {
  if (g.stiffnessNPerM >= 25000) return "hard";
  return g.stiffnessNPerM >= 8000 || g.stiffnessNPerM <= 2500 || g.squeezeIn >= 0.9 ? "inflated" : "foam";
}

export interface PieceGrip {
  /** The size the wheels squeeze, in. */
  sizeIn: number;
  /** Diameter it rolls on, or null when it slides through flat-sided. */
  rollDiaIn: number | null;
  /** Spin inertia as a share of m r²: solid ball 0.4, solid disc or rod 0.5, more with a hole. */
  inertiaFactor: number;
}

/** "tb": wheel under the piece and a hood or wheel above. "lr": a wheel or rail on each side. */
export function pieceGrip(g: GamePiece, lie: string, grip: "tb" | "lr"): PieceGrip {
  const pose = lieOf(g, lie);
  const sizeIn = squeezedIn(g, lie, grip);
  const rolls = g.kind === "football" || (grip === "tb" ? pose.roundSide : pose.roundTop);
  const hole = g.holeIn > 0 ? g.holeIn / g.widthIn : 0;
  return { sizeIn, rollDiaIn: rolls ? sizeIn : null, inertiaFactor: g.kind === "ball" || g.kind === "football" ? 0.4 : 0.5 * (1 + hole * hole) };
}

export interface SqueezeWindow {
  minPct: number;
  maxPct: number;
  source: string;
  /** True when team reports or a manual are behind it. */
  sourced: boolean;
}

/** The sourced window for the four pieces that have one (gripped the way the source gripped them), else the class guidance. */
export function squeezeWindow(pieceId: string, sizeIn: number, stiffness: ShooterStiffness): SqueezeWindow {
  const past = PIECE_PRESETS.find((p) => p.id === pieceId);
  if (past && past.stiffness === stiffness && Math.abs(sizeIn - past.sizeIn) <= past.sizeIn * 0.02) return { minPct: past.minPct, maxPct: past.maxPct, source: past.source, sourced: true };
  const w = STIFFNESS_WINDOW[stiffness];
  return { minPct: w.minPct, maxPct: w.maxPct, source: `No team data for this piece gripped this way. General ${w.label.toLowerCase()} guidance: ${w.note}`, sourced: false };
}

export const DEFAULT_SLIP: Record<ShooterStyle, number> = { hood: 0.4, two: 0.85 };

export interface ShooterInput {
  style: ShooterStyle;
  pieceSizeIn: number;
  pieceMassLb: number;
  gapIn: number;
  wheelDiameterIn: number;
  wheelRpm: number;
  /** Two wheels only: second wheel speed as a fraction of the first. */
  secondWheelFraction: number;
  /** Ball exit speed ÷ wheel surface speed (two wheels: ÷ the average surface speed). */
  slipFactor: number;
  motorId: string;
  numMotors: number;
  /** Motor turns per wheel turn. */
  ratio: number;
  currentLimitA: number;
  efficiency: number;
  /** All shooter wheels together, lb. */
  wheelsWeightLb: number;
  extraFlywheelLb: number;
  extraFlywheelDiameterIn: number;
  /** Diameter the piece rolls on. Left out: the squeezed size (a ball). null: it does not roll, so no spin. */
  rollDiaIn?: number | null;
  /** Spin inertia as a share of m r². Left out: solid ball, 0.4. */
  inertiaFactor?: number;
}

export interface ShooterResult {
  squishIn: number;
  squishPct: number;
  surfaceSpeedFtPerSec: number;
  exitSpeedFtPerSec: number;
  /** Estimated ball spin, RPM. Positive = backspin. */
  spinRpm: number;
  inertiaKgM2: number;
  /** Energy the ball leaves with, J. */
  ballEnergyJ: number;
  /** Wheel speed right after one shot, RPM. */
  rpmAfterShot: number;
  droopPct: number;
  spin: FlywheelSimResult;
  warnings: string[];
}

export function surfaceSpeedMPerSec(wheelRpm: number, wheelDiameterIn: number): number {
  return (wheelRpm * Math.PI * wheelDiameterIn * INCH_TO_M) / 60;
}

/** The surface speed the slip factor applies to. */
export function driveSurfaceSpeed(style: ShooterStyle, wheelRpm: number, wheelDiameterIn: number, secondFraction: number): number {
  const v = surfaceSpeedMPerSec(wheelRpm, wheelDiameterIn);
  return style === "two" ? (v * (1 + secondFraction)) / 2 : v;
}

export function shooterResult(input: ShooterInput): ShooterResult {
  const size = Math.max(0.1, input.pieceSizeIn);
  const rpm = Math.max(1, input.wheelRpm);
  const D = Math.max(0.5, input.wheelDiameterIn);
  const second = Math.max(0, Math.min(1.5, input.secondWheelFraction));
  const squishIn = size - input.gapIn;
  const v = driveSurfaceSpeed(input.style, rpm, D, second);
  const exit = v * Math.max(0, input.slipFactor);
  const rolls = input.rollDiaIn !== null;
  const d = Math.max(0.1, input.rollDiaIn ?? size) * INCH_TO_M;
  // Hood: the ball rolls on the still hood, so it spins at 2·v_exit / d. Two wheels: the speed difference turns it.
  const spinRad = !rolls
    ? 0
    : input.style === "hood" ? (2 * exit) / d : (surfaceSpeedMPerSec(rpm, D) * (1 - second) * Math.max(0, input.slipFactor)) / d;
  const m = Math.max(0.01, input.pieceMassLb) * LB_TO_KG;
  const r = d / 2;
  const Ib = (input.inertiaFactor ?? 0.4) * m * r * r; // left out: solid ball
  const ballEnergyJ = 0.5 * m * exit * exit + 0.5 * Ib * spinRad * spinRad;
  const wheelR = (D / 2) * INCH_TO_M;
  const flyR = (Math.max(0, input.extraFlywheelDiameterIn) / 2) * INCH_TO_M;
  const inertiaKgM2 = Math.max(
    1e-5,
    0.5 * Math.max(0, input.wheelsWeightLb) * LB_TO_KG * wheelR * wheelR + 0.5 * Math.max(0, input.extraFlywheelLb) * LB_TO_KG * flyR * flyR,
  );
  const omega = (rpm * 2 * Math.PI) / 60;
  // About half of what the wheel gives up ends up in the ball; the rest is slip heat (team knowledge base, shooter chapter).
  const omegaAfter = Math.sqrt(Math.max(0, omega * omega - (2 * (2 * ballEnergyJ)) / inertiaKgM2));
  const rpmAfterShot = (omegaAfter * 60) / (2 * Math.PI);
  const ratio = Math.max(0.1, input.ratio);
  const spin = simulateFlywheel({
    motorId: input.motorId,
    numMotors: Math.max(1, input.numMotors),
    gearRatio: ratio,
    flywheelMassKg: 0,
    flywheelRadiusM: wheelR,
    inertiaKgM2,
    currentLimitA: input.currentLimitA,
    targetRPM: rpm,
    speedDropRPM: rpm - rpmAfterShot,
    voltage: 12,
    efficiency: Math.max(0.05, Math.min(1, input.efficiency)),
  });

  const warnings: string[] = [];
  const free = getMotor(input.motorId).freeSpeedRPM / ratio;
  if (rpm > free * 0.9) warnings.push(`The motor cannot hold ${rpm.toFixed(0)} RPM with control to spare: free speed at the wheel is ${free.toFixed(0)} RPM. Gear for less reduction or lower the target.`);
  else if (!spin.reachesTarget) warnings.push("The wheel does not get to the target speed within 10 seconds.");
  if (squishIn <= 0) warnings.push("The gap is bigger than the piece: it will not be gripped.");
  const droop = ((rpm - rpmAfterShot) / rpm) * 100;
  if (droop > 15) warnings.push(`Each shot drops the wheel speed by about ${droop.toFixed(0)} %. Add flywheel weight or wait between shots.`);
  if (input.style === "hood" && input.slipFactor > 0.5) warnings.push("A single wheel against a fixed hood cannot pass 50 % of surface speed. Check the factor or the measurement.");
  if (input.slipFactor > 1) warnings.push("Exit speed above wheel surface speed is not possible.");
  if (rpm > 8000) warnings.push("DANGER: above 8000 RPM. Check the wheel's rated speed and put a guard around it.");
  else if (surfaceSpeedMPerSec(rpm, D) > 30) warnings.push("DANGER: wheel surface speed is over 100 ft/s. Guard it, wear eye protection and stand out of line.");
  if (D < 2 || D > 8) warnings.push("Shooter wheels are usually 3 to 6 in.");

  return {
    squishIn,
    squishPct: (squishIn / size) * 100,
    surfaceSpeedFtPerSec: surfaceSpeedMPerSec(rpm, D) / 0.3048,
    exitSpeedFtPerSec: exit / 0.3048,
    spinRpm: (spinRad * 60) / (2 * Math.PI),
    inertiaKgM2,
    ballEnergyJ,
    rpmAfterShot,
    droopPct: droop,
    spin,
    warnings,
  };
}

export type ShotLog = {
  gapIn: number;
  rpm: number;
  distFt: number;
  /** Launch angle above level for this shot, degrees. */
  angleDeg: number;
  scored: boolean;
  /** Exit speed measured from slow-motion video, ft/s. 0 = not measured. */
  measuredFps: number;
  notes: string;
};

export interface WindowBin {
  pctLo: number;
  pctHi: number;
  rpmLo: number;
  rpmHi: number;
  shots: number;
  scored: number;
  /** Score rate marked down for small samples (Wilson score interval, lower end, z = 1.28). */
  confidence: number;
}

export const PCT_BIN = 4;
export const RPM_BIN = 250;
export const MIN_BIN_SHOTS = 3;

export function wilsonLower(successes: number, n: number, z = 1.28): number {
  if (n <= 0) return 0;
  const p = successes / n;
  const z2 = z * z;
  return (p + z2 / (2 * n) - z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / (1 + z2 / n);
}

/** Groups shots by squeeze and wheel speed. Best first; only groups with enough shots. */
export function shotWindows(shots: ShotLog[], pieceSizeIn: number): WindowBin[] {
  const bins = new Map<string, WindowBin>();
  const size = Math.max(0.1, pieceSizeIn);
  for (const s of shots) {
    if (!(s.rpm > 0)) continue;
    const pct = ((size - s.gapIn) / size) * 100;
    const pctLo = Math.floor(pct / PCT_BIN + 1e-9) * PCT_BIN;
    const rpmLo = Math.floor(s.rpm / RPM_BIN) * RPM_BIN;
    const k = `${pctLo}:${rpmLo}`;
    const b = bins.get(k) ?? { pctLo, pctHi: pctLo + PCT_BIN, rpmLo, rpmHi: rpmLo + RPM_BIN, shots: 0, scored: 0, confidence: 0 };
    b.shots += 1;
    if (s.scored) b.scored += 1;
    bins.set(k, b);
  }
  return [...bins.values()]
    .filter((b) => b.shots >= MIN_BIN_SHOTS)
    .map((b) => ({ ...b, confidence: wilsonLower(b.scored, b.shots) }))
    .sort((a, b) => b.confidence - a.confidence || b.shots - a.shots);
}

/** Speed needed to pass through a point `distM` away and `riseM` higher, launched at this angle, no drag. Null if it cannot. */
export function requiredSpeedMPerSec(distM: number, riseM: number, angleDeg: number, mustBeFalling: boolean): number | null {
  const a = (angleDeg * Math.PI) / 180;
  const below = distM * Math.tan(a) - riseM;
  if (!(distM > 0) || !(below > 0) || !(Math.cos(a) > 1e-6)) return null;
  const v = Math.sqrt((GRAVITY * distM * distM) / (2 * Math.cos(a) ** 2 * below));
  if (mustBeFalling && v * Math.sin(a) - (GRAVITY * distM) / (v * Math.cos(a)) >= 0) return null;
  return v;
}

export interface FitContext {
  style: ShooterStyle;
  wheelDiameterIn: number;
  secondWheelFraction: number;
  releaseIn: number;
  targetIn: number;
  /** A hoop is entered from above, so the piece must be on the way down. */
  hoop: boolean;
}

export interface SlipFit {
  factor: number;
  low: number;
  high: number;
  used: number;
  fromVideo: number;
}

/**
 * Fits exit speed ÷ surface speed from the log. A measured speed is used directly. Otherwise only shots that SCORED are
 * used: the speed that puts the piece through the target centre at that distance and angle.
 */
export function fitSlipFactor(shots: ShotLog[], ctx: FitContext): SlipFit | null {
  const values: number[] = [];
  let fromVideo = 0;
  for (const s of shots) {
    const surface = driveSurfaceSpeed(ctx.style, s.rpm, ctx.wheelDiameterIn, ctx.secondWheelFraction);
    if (!(surface > 0)) continue;
    let exit: number | null = null;
    if (s.measuredFps > 0) {
      exit = s.measuredFps * 0.3048;
      fromVideo += 1;
    } else if (s.scored) {
      exit = requiredSpeedMPerSec(s.distFt * 0.3048, (ctx.targetIn - ctx.releaseIn) * INCH_TO_M, s.angleDeg, ctx.hoop);
    }
    if (exit === null) continue;
    const f = exit / surface;
    if (f > 0.05 && f < 1.2) values.push(f);
  }
  if (values.length < 3) return null;
  values.sort((a, b) => a - b);
  const at = (q: number) => {
    const i = q * (values.length - 1);
    const lo = Math.floor(i);
    return values[lo]! + (values[Math.min(lo + 1, values.length - 1)]! - values[lo]!) * (i - lo);
  };
  return { factor: at(0.5), low: at(0.1), high: at(0.9), used: values.length, fromVideo };
}
