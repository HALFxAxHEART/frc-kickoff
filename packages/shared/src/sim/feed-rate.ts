/** Hopper to goal: how many pieces a second each stage can pass, and what that means over a match. */
import { simulateFlywheel } from "./flywheel";
import { operatingPoint } from "./motor-compare";
import { getMotor } from "./motors";
import { shooterResult, surfaceSpeedMPerSec, type ShooterInput } from "./shooter";

export interface FeedInput {
  /** Pieces carried per cycle (a full hopper, or what you expect to collect). */
  hopperCount: number;
  /** Pieces per second the hopper or indexer delivers to the feeder. Measured or guessed. */
  supplyPerSec: number;
  /** Pieces side by side through the feeder and shooter. */
  lanes: number;
  /** Spacing between pieces in one lane, centre to centre. Cannot be less than the piece. */
  pitchIn: number;
  /** Feeder roller or belt surface speed, ft/s. */
  feedFps: number;
  /** driven: both sides move the piece at roller speed. still: it rolls on a fixed wall at half speed. */
  backing: "driven" | "still";
  /** Trigger to first piece leaving. */
  startDelayS: number;
  /** The rest of the cycle: driving and collecting, without the volley. */
  cycleS: number;
  /** Seconds of the match spent doing these cycles. */
  scoringS: number;
  /** The shooter may fire again once it is back within this % of target RPM. */
  tolerancePct: number;
  /** One piece's shooter. Its mass is multiplied by the lanes. */
  shooter: ShooterInput;
}

export type FeedStageId = "supply" | "feeder" | "shooter";

export interface FeedStage {
  id: FeedStageId;
  label: string;
  perSec: number;
}

export interface FeedResult {
  stages: FeedStage[];
  bottleneck: FeedStageId;
  /** Pieces per second: the slowest stage. */
  perSec: number;
  pieceSpeedFps: number;
  pitchIn: number;
  /** Time for the wheel to get back within tolerance after one volley across all lanes. */
  recoveryS: number;
  droopPct: number;
  emptyS: number;
  volleyS: number;
  fullCycleS: number;
  cycles: number;
  perMatch: number;
  warnings: string[];
}

/** Wheel recovery after `lanes` pieces hit it together, fired from the lowest allowed speed. */
export function shooterRecovery(shooter: ShooterInput, lanes: number, tolerancePct: number): { seconds: number; droopPct: number; reaches: boolean; warnings: string[] } {
  const one = shooterResult({ ...shooter, pieceMassLb: shooter.pieceMassLb * lanes });
  const rpm = Math.max(1, shooter.wheelRpm);
  const ready = rpm * (1 - Math.max(0, Math.min(50, tolerancePct)) / 100);
  // a slower wheel throws the piece slower, so the drop is the same share of its speed
  const after = (ready * one.rpmAfterShot) / rpm;
  const sim = simulateFlywheel({
    motorId: shooter.motorId,
    numMotors: Math.max(1, shooter.numMotors),
    gearRatio: Math.max(0.1, shooter.ratio),
    flywheelMassKg: 0,
    flywheelRadiusM: (shooter.wheelDiameterIn / 2) * 0.0254,
    inertiaKgM2: one.inertiaKgM2,
    currentLimitA: shooter.currentLimitA,
    targetRPM: ready,
    speedDropRPM: ready - after,
    voltage: 12,
    efficiency: Math.max(0.05, Math.min(1, shooter.efficiency)),
  });
  // spin-up from stopped may be slow (that is a warning); firing again only needs torque left at the ready speed
  const motorRad = ((ready * 2 * Math.PI) / 60) * Math.max(0.1, shooter.ratio);
  const seconds = sim.recoveryTimeSeconds ?? 0;
  const holds = operatingPoint(getMotor(shooter.motorId), motorRad, 12, shooter.currentLimitA).torqueNm > 0;
  return { seconds, droopPct: one.droopPct, reaches: holds && seconds < 10, warnings: one.warnings };
}

export function feedRate(i: FeedInput): FeedResult {
  const lanes = Math.max(1, Math.round(i.lanes));
  const size = Math.max(0.1, i.shooter.pieceSizeIn);
  const pitch = Math.max(size, i.pitchIn);
  const pieceFps = Math.max(0, i.feedFps) * (i.backing === "still" ? 0.5 : 1);
  const rec = shooterRecovery(i.shooter, lanes, i.tolerancePct);
  const stages: FeedStage[] = [
    { id: "supply", label: "Hopper and indexer", perSec: Math.max(0, i.supplyPerSec) },
    { id: "feeder", label: "Feeder", perSec: (lanes * pieceFps * 12) / pitch },
    { id: "shooter", label: "Shooter recovery", perSec: rec.reaches && rec.seconds > 0 ? lanes / rec.seconds : 0 },
  ];
  const slow = stages.reduce((a, b) => (b.perSec < a.perSec ? b : a));
  const perSec = slow.perSec;
  const count = Math.max(0, Math.round(i.hopperCount));
  const emptyS = perSec > 0 ? count / perSec : Infinity;
  const volleyS = emptyS + Math.max(0, i.startDelayS);
  const fullCycleS = Math.max(0, i.cycleS) + volleyS;
  const cycles = fullCycleS > 0 && Number.isFinite(fullCycleS) ? Math.floor(Math.max(0, i.scoringS) / fullCycleS + 1e-9) : 0;

  const warnings = [...rec.warnings];
  if (i.pitchIn < size - 1e-9) warnings.push(`Spacing cannot be less than the piece: ${size.toFixed(2)} in is used.`);
  const wheelFps = surfaceSpeedMPerSec(i.shooter.wheelRpm, i.shooter.wheelDiameterIn) / 0.3048;
  if (wheelFps > 0 && (pieceFps < 0.4 * wheelFps || pieceFps > 0.7 * wheelFps))
    warnings.push(`The piece reaches the shooter at ${pieceFps.toFixed(0)} ft/s. The usual range is 40 to 70 % of wheel surface speed (${(0.4 * wheelFps).toFixed(0)} to ${(0.7 * wheelFps).toFixed(0)} ft/s).`);

  return {
    stages,
    bottleneck: slow.id,
    perSec,
    pieceSpeedFps: pieceFps,
    pitchIn: pitch,
    recoveryS: rec.seconds,
    droopPct: rec.droopPct,
    emptyS,
    volleyS,
    fullCycleS,
    cycles,
    perMatch: cycles * count,
    warnings,
  };
}

export interface FeedBenchmark {
  team: string;
  year: number;
  /** For the bar: the middle of a reported range. */
  perSec: number;
  shown: string;
  setup: string;
  source: string;
}

/** Reported fuel rates, 2026. Team knowledge base: shooter chapter sections 5 and 11.1, intake chapter section 11.2. Mostly claims, not independent counts. */
export const FEED_BENCHMARKS: FeedBenchmark[] = [
  { team: "2910", year: 2026, perSec: 34, shown: "34", setup: "4-wide drum", source: "Team's own release: sustained maximum over a full hopper" },
  { team: "254", year: 2026, perSec: 26.5, shown: "25 to 28", setup: "full-width drum, new balls", source: "Single source, from a video interview via a community dashboard" },
  { team: "2046", year: 2026, perSec: 24.5, shown: "24 to 25 (peaks 29 to 30)", setup: "drum", source: "Team release, via a community dashboard" },
  { team: "2481", year: 2026, perSec: 20, shown: "about 20", setup: "fixed 4-wide", source: "Community dashboard" },
  { team: "1987", year: 2026, perSec: 18, shown: "18 feed rate", setup: "dye-rotor turret", source: "Team technical book, via a community dashboard" },
  { team: "2056", year: 2026, perSec: 14, shown: "about 14", setup: "turret, first version, peak", source: "Team binder, via a community dashboard" },
  { team: "2231", year: 2026, perSec: 12, shown: "about 12", setup: "turret", source: "Team release, via a community dashboard" },
  { team: "6329", year: 2026, perSec: 8, shown: "about 8", setup: "turret", source: "Community dashboard" },
  { team: "1323", year: 2026, perSec: 7.5, shown: "about 7 to 8", setup: "sustained, counted by a forum poster", source: "Chief Delphi count" },
  { team: "1690", year: 2026, perSec: 6.5, shown: "about 6 to 7", setup: "sustained, counted by a forum poster", source: "Chief Delphi count" },
];
