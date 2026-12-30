import { describe, expect, test } from "bun:test";
import { climbResult, climbSweep, drumRadiusIn, type ClimbInput } from "./climb";

// knowledge base 07 A5.3: 150 lb, 1 in drum, one Kraken X60, 25:1, efficiency 0.8, no rope build-up
const base: ClimbInput = {
  kind: "winch", robotLb: 150, partnerLb: 0, motorId: "kraken-x60", numMotors: 1, ratio: 25, currentLimitA: 40, efficiency: 0.8, volts: 12,
  drumDiaIn: 1, ropeDiaIn: 0, drumWidthIn: 1, deadWraps: 0, heightIn: 24, armIn: 10, startDeg: -45, endDeg: 45,
};

describe("climb", () => {
  test("worked example: about 24 A while lifting and about 2 s for 24 in", () => {
    const r = climbResult(base);
    expect(r.loadNm).toBeCloseTo(150 * 4.4482216152605 * 0.0127, 6);
    expect(r.statorA).toBeCloseTo(2 + r.loadNm / (25 * 0.8 * (7.09 / 366)), 6);
    expect(r.statorA).toBeGreaterThan(23);
    expect(r.statorA).toBeLessThan(25);
    expect(r.move.timeS).toBeGreaterThan(1.7);
    expect(r.move.timeS).toBeLessThan(2.3);
    expect(r.usefulJ).toBeCloseTo(406.8, 0);
    expect(r.energyJ).toBeGreaterThan(r.usefulJ / 0.8);
  });

  test("brake mode sink matches A6.1: about 0.5 in/s at 25:1", () => {
    expect(climbResult(base).brakeSinkInPerSec).toBeGreaterThan(0.4);
    expect(climbResult(base).brakeSinkInPerSec).toBeLessThan(0.55);
  });

  test("rope build-up: 1/8 rope, 8 wraps a layer", () => {
    const d = { drumDiaIn: 1, ropeDiaIn: 0.125, drumWidthIn: 1, deadWraps: 3 };
    expect(drumRadiusIn(d, 0)).toBeCloseTo(0.5625, 9);
    // 5 wraps of room left in layer one = 5 × 2π × 0.5625 = 17.7 in, after that the second layer
    expect(drumRadiusIn(d, 17)).toBeCloseTo(0.5625, 9);
    expect(drumRadiusIn(d, 19)).toBeCloseTo(0.6875, 9);
  });

  test("never faster than the motors can turn at that load, at any ratio", () => {
    for (const numMotors of [1, 2])
      for (const ratio of [20, 30, 60, 100, 150, 300]) {
        const r = climbResult({ ...base, numMotors, ratio });
        // kv·(V − I·R) at the steady lifting current; Kraken X60: 6000 rpm free, 2 A, 366 A stall
        const ohm = 12 / 366;
        const rotor = ((6000 * 2 * Math.PI) / 60 / (12 - 2 * ohm)) * (12 - r.statorA * ohm);
        const fastest = (24 * 0.0254) / ((rotor / ratio) * 0.0127);
        expect(r.move.timeS).toBeGreaterThanOrEqual(fastest * 0.999);
        expect(r.move.timeS).toBeLessThan(fastest * 1.3);
      }
  });

  test("too little ratio cannot climb", () => {
    const r = climbResult({ ...base, ratio: 5 });
    expect(r.margin).toBeLessThan(1);
    expect(r.move.reaches).toBe(false);
  });

  test("arm: worst torque is W × arm at level", () => {
    const r = climbResult({ ...base, kind: "arm", ratio: 300 });
    expect(r.loadNm).toBeCloseTo(150 * 4.4482216152605 * 0.254, 3);
    expect(r.liftIn).toBeCloseTo(10 * Math.SQRT2, 6);
    expect(r.move.reaches).toBe(true);
  });

  test("sweep leaves stalled ratios blank", () => {
    const s = climbSweep(base);
    expect(s.filter((p) => p.margin < 1).every((p) => p.timeS === null)).toBe(true);
    expect(s.some((p) => p.timeS !== null)).toBe(true);
  });
});
