import { describe, expect, test } from "bun:test";
import { bestRatioForJob, freeSpeedAt, motorSummary, operatingPoint } from "./motor-compare";
import { getMotor } from "./motors";

const x60 = getMotor("kraken-x60");

describe("motor compare", () => {
  test("free speed at 12 V is the nameplate speed", () => {
    expect(motorSummary("kraken-x60", 12, 40).freeRpm).toBeCloseTo(6000, 6);
  });

  test("40 A stall: Kt × (40 − 2) = 0.736 N·m, heat 40² × 12/366 = 52.5 W", () => {
    const p = operatingPoint(x60, 0, 12, 40);
    expect(p.torqueNm).toBeCloseTo((7.09 / 366) * 38, 6);
    expect(p.heatW).toBeCloseTo((1600 * 12) / 366, 6);
    expect(p.powerW).toBe(0);
  });

  test("power at the knee under 40 A matches knowledge base chapter 08 (about 409 W)", () => {
    const s = motorSummary("kraken-x60", 12, 40);
    expect(s.peakPowerW).toBeGreaterThan(395);
    expect(s.peakPowerW).toBeLessThan(420);
    expect(s.peakPowerRpm).toBeCloseTo(s.kneeRpm, -2);
  });

  test("no torque at free speed", () => {
    expect(operatingPoint(x60, freeSpeedAt(x60, 12), 12, 40).torqueNm).toBeCloseTo(0, 9);
  });

  test("job: the best ratio does the load and draws the current the load needs", () => {
    const r = bestRatioForJob({ motorId: "kraken-x60", numMotors: 1, loadNm: 20, loadRpm: 100, efficiency: 1, volts: 12, limitA: 40 })!;
    // knee near 5400 rpm, so about 54:1 and 0.736 × 54 ÷ 20 ≈ 2× to spare
    expect(r.ratio).toBeGreaterThan(50);
    expect(r.ratio).toBeLessThan(58);
    expect(r.margin).toBeCloseTo((0.736 * r.ratio) / 20, 1);
    expect(r.statorA).toBeCloseTo(2 + 20 / (r.ratio * (7.09 / 366)), 6);
  });

  test("an impossible job reports a margin below 1", () => {
    expect(bestRatioForJob({ motorId: "bag", numMotors: 1, loadNm: 200, loadRpm: 200, efficiency: 0.8, volts: 12, limitA: 40 })!.margin).toBeLessThan(1);
  });
});
