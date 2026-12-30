import { describe, expect, test } from "bun:test";
import { FEED_BENCHMARKS, feedRate, shooterRecovery, type FeedInput } from "./feed-rate";
import type { ShooterInput } from "./shooter";

const shooter: ShooterInput = {
  style: "hood", pieceSizeIn: 6, pieceMassLb: 0.474, gapIn: 5.1, wheelDiameterIn: 4, wheelRpm: 3000, secondWheelFraction: 1, slipFactor: 0.4,
  motorId: "kraken-x60", numMotors: 2, ratio: 1, currentLimitA: 40, efficiency: 0.9, wheelsWeightLb: 1, extraFlywheelLb: 3.09, extraFlywheelDiameterIn: 4,
};
const base: FeedInput = { hopperCount: 40, supplyPerSec: 100, lanes: 2, pitchIn: 6, feedFps: 10, backing: "driven", startDelayS: 0.5, cycleS: 8, scoringS: 100, tolerancePct: 2, shooter };

describe("feed rate", () => {
  test("feeder: lanes × speed ÷ spacing, then hopper and match sums", () => {
    // 2 lanes × 120 in/s ÷ 6 in = 40 per second
    const r = feedRate({ ...base, supplyPerSec: 10 });
    expect(r.stages.find((s) => s.id === "feeder")!.perSec).toBeCloseTo(40, 9);
    expect(r.bottleneck).toBe("supply");
    expect(r.emptyS).toBeCloseTo(4, 9);
    expect(r.volleyS).toBeCloseTo(4.5, 9);
    expect(r.fullCycleS).toBeCloseTo(12.5, 9);
    expect(r.cycles).toBe(8);
    expect(r.perMatch).toBe(320);
  });
  test("a still wall halves the piece speed; spacing cannot be under the piece", () => {
    const r = feedRate({ ...base, backing: "still", pitchIn: 2 });
    expect(r.pieceSpeedFps).toBe(5);
    expect(r.pitchIn).toBe(6);
    expect(r.stages.find((s) => s.id === "feeder")!.perSec).toBeCloseTo(20, 9);
  });
  test("shooter: a heavier wheel drops less, and a loose tolerance is faster to get back to", () => {
    const light = shooterRecovery({ ...shooter, extraFlywheelLb: 0 }, 1, 2);
    const heavy = shooterRecovery({ ...shooter, extraFlywheelLb: 8 }, 1, 2);
    expect(heavy.droopPct).toBeLessThan(light.droopPct);
    const r = shooterRecovery(shooter, 1, 2);
    expect(r.seconds).toBeGreaterThan(0.005);
    expect(r.seconds).toBeLessThan(0.2);
    expect(shooterRecovery({ ...shooter, numMotors: 4 }, 1, 2).seconds).toBeLessThan(r.seconds);
  });
  test("a looser tolerance is never slower", () => {
    const rates = [0, 2, 5, 10, 25, 50].map((tol) => 1 / shooterRecovery(shooter, 1, tol).seconds);
    rates.slice(1).forEach((v, k) => expect(v).toBeGreaterThanOrEqual(rates[k]! * 0.99));
  });
  test("a heavy wheel that spins up slowly still recovers; one past free speed does not", () => {
    const slow = feedRate({ ...base, shooter: { ...shooter, extraFlywheelLb: 60, extraFlywheelDiameterIn: 8, currentLimitA: 20 } });
    expect(slow.stages.find((s) => s.id === "shooter")!.perSec).toBeGreaterThan(5);
    expect(slow.warnings.some((w) => w.includes("within 10 seconds"))).toBe(true);
    const tooFast = feedRate({ ...base, tolerancePct: 0, shooter: { ...shooter, wheelRpm: 7000 } });
    expect(tooFast.stages.find((s) => s.id === "shooter")!.perSec).toBe(0);
  });
  test("nothing supplied means nothing scored, no crash", () => {
    const r = feedRate({ ...base, supplyPerSec: 0 });
    expect(r.perMatch).toBe(0);
    expect(r.emptyS).toBe(Infinity);
  });
  test("benchmarks are sorted fastest first", () => {
    const v = FEED_BENCHMARKS.map((b) => b.perSec);
    expect(v).toEqual([...v].sort((a, b) => b - a));
  });
});
