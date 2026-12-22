import { describe, expect, test } from "bun:test";
import { armCalcResult, armGravityNm, armInertiaKgM2, counterbalanceNm, type ArmCalcInput } from "./arm-calc";
import { getMotor, freeSpeedRadPerSec } from "./motors";
import { INCH_TO_M, LB_TO_KG, LB_TO_N } from "./units";

const arm: ArmCalcInput = {
  motorId: "kraken-x60", numMotors: 1, ratio: 60, armLengthIn: 24, startDeg: -20, endDeg: 90, currentLimitA: 60, efficiency: 0.85,
  voltage: 12, counterbalance: { kind: "none" }, masses: [{ name: "tube", weightLb: 5, distIn: 12, lengthIn: 24 }, { name: "gripper", weightLb: 4, distIn: 24, lengthIn: 0 }],
};

describe("arm", () => {
  test("a spread part is a uniform rod: I = m·L²/3; gravity = m·g·d·cos", () => {
    const rod = [{ name: "r", weightLb: 5, distIn: 12, lengthIn: 24 }];
    expect(armInertiaKgM2(rod)).toBeCloseTo((5 * LB_TO_KG * (24 * INCH_TO_M) ** 2) / 3, 9);
    expect(armGravityNm(rod, 60)).toBeCloseTo(5 * LB_TO_KG * 9.80665 * 12 * INCH_TO_M * 0.5, 9);
  });

  test("worst angle is level; holding current and kG by hand", () => {
    const r = armCalcResult(arm);
    const tau = armGravityNm(arm.masses, 0);
    expect(r.worst.angleDeg).toBeCloseTo(0, 0);
    const amps = tau / (60 * 0.85) / (7.09 / 366);
    expect(r.holdCurrentA).toBeCloseTo(amps, 1);
    expect(r.feedforward.kG).toBeCloseTo(amps * (12 / 366), 3);
    expect(r.forward.reaches && r.back.reaches).toBe(true);
    // lifting is slower than lowering only through gravity; both take real time
    expect(r.forward.timeS).toBeGreaterThan(0.1);
    expect(r.tipSpeedFtPerSec).toBeLessThanOrEqual(((freeSpeedRadPerSec(getMotor("kraken-x60")) / 60) * 2) * 1.1); // gravity can push it a little past free speed on the way down
  });

  test("counterbalances lift the arm", () => {
    expect(counterbalanceNm({ kind: "torque", lbIn: 100 }, 10)).toBeCloseTo(100 * LB_TO_N * INCH_TO_M, 9);
    // gas spring anchored 6 in under the pivot, pushing on a point 6 in out on a level arm: line at 45°, arm of 6·sin45
    const nm = counterbalanceNm({ kind: "gas", forceLb: 50, anchorXIn: 0, anchorYIn: -6, armAttachIn: 6, armOffsetIn: 0 }, 0);
    expect(nm).toBeCloseTo(50 * LB_TO_N * 6 * INCH_TO_M * Math.SQRT1_2, 6);
    const helped = armCalcResult({ ...arm, counterbalance: { kind: "torque", lbIn: 100 } });
    expect(helped.holdCurrentA).toBeLessThan(armCalcResult(arm).holdCurrentA);
  });

  test("a fast long arm is flagged as dangerous", () => {
    const r = armCalcResult({ ...arm, ratio: 15, numMotors: 2, armLengthIn: 40, masses: [{ name: "a", weightLb: 3, distIn: 10, lengthIn: 0 }] });
    expect(r.tipSpeedFtPerSec).toBeGreaterThan(8);
    expect(r.warnings.join(" ")).toContain("DANGER");
  });
});

