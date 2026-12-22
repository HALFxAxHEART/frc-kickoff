import { describe, expect, test } from "bun:test";
import { rollerResult, compressionResult, INTAKE_COMPRESSION } from "./intake-calc";
import { INCH_TO_M, LB_TO_N } from "./units";

describe("intake", () => {
  const roller = { motorId: "kraken-x60", numMotors: 1, ratio: 3, rollerDiameterIn: 2, currentLimitA: 40, efficiency: 0.9, robotSpeedFtPerSec: 14 };
  test("surface speed, pull force and 2× ratio by hand", () => {
    const r = rollerResult(roller);
    // 6000 rpm / 3 = 2000 rpm; pi·2 in·2000/60 = 209.4 in/s = 17.45 ft/s
    expect(r.freeSurfaceFtPerSec).toBeCloseTo(17.453, 2);
    expect(r.speedRatio).toBeCloseTo((17.453 * 0.8) / 14, 3);
    const tau = (7.09 / 366) * 40 * 3 * 0.9;
    expect(r.pullForceLb).toBeCloseTo(tau / INCH_TO_M / LB_TO_N, 6);
    expect(rollerResult({ ...roller, ratio: r.ratioFor2x! }).speedRatio).toBeCloseTo(2, 9);
  });

  test("compression verdicts", () => {
    const range = INTAKE_COMPRESSION.foam;
    expect(compressionResult(5.91, 6, range).verdict).toBe("none");
    expect(compressionResult(5.91, 5.81, range).verdict).toBe("low");
    expect(compressionResult(5.91, 5.5, range).verdict).toBe("ok");
    expect(compressionResult(5.91, 4.9, range).verdict).toBe("high");
    expect(compressionResult(10, 9, range).percent).toBeCloseTo(10, 9);
  });
});
