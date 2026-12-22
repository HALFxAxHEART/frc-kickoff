import { describe, expect, test } from "bun:test";
import { profileMove, trapezoidTime, motorConstants, limitedTorqueNm } from "./motion";
import { elevatorResult, elevatorSweep, type ElevatorInput } from "./elevator";
import { simulateLinear } from "./linear";
import { getMotor } from "./motors";
import { INCH_TO_M, LB_TO_KG, LB_TO_N } from "./units";

describe("motion profile", () => {
  test("constant forces give the textbook triangle: t = 2·sqrt(d/a)", () => {
    const r = profileMove({ travel: 1, mass: 2, drive: () => 8, brake: () => 8, load: () => 0 });
    expect(r.timeS).toBeCloseTo(2 * Math.sqrt(1 / 4), 3);
    expect(r.peakVelocity).toBeCloseTo(2, 2); // sqrt(a·d)
  });

  test("gravity slows the speed-up and helps the braking", () => {
    // up: a = (12-4)/1 = 8, d = (12+4)/1 = 16; v² = 2·a·x1 = 2·d·(1-x1) -> x1 = 2/3, v = sqrt(32/3); t = v/8 + v/16
    const r = profileMove({ travel: 1, mass: 1, drive: () => 12, brake: () => 12, load: () => 4 });
    const v = Math.sqrt(32 / 3);
    expect(r.peakVelocity).toBeCloseTo(v, 2);
    expect(r.timeS).toBeCloseTo(v / 8 + v / 16, 3);
  });

  test("too weak to move", () => {
    expect(profileMove({ travel: 1, mass: 1, drive: () => 3, brake: () => 3, load: () => 4 }).reaches).toBe(false);
  });

  test("trapezoid time: cruise and triangle cases", () => {
    expect(trapezoidTime(10, 2, 4)).toBeCloseTo(10 / 2 + 2 / 4, 9);
    expect(trapezoidTime(0.5, 2, 4)).toBeCloseTo(2 * Math.sqrt(0.5 / 4), 9);
  });

  test("current limit torque = Kt · limit (Kraken X60: 7.09 N·m at 366 A)", () => {
    expect(limitedTorqueNm(getMotor("kraken-x60"), 40)).toBeCloseTo((7.09 / 366) * 40, 9);
    expect(limitedTorqueNm(getMotor("kraken-x60"), 9999)).toBeCloseTo(7.09, 9);
  });
});

const elevator: ElevatorInput = {
  motorId: "kraken-x60", numMotors: 2, ratio: 5, drumDiameterIn: 1.8, rigging: "continuous", movingStages: 1,
  stageWeightLb: 6, carriageWeightLb: 15, travelIn: 48, currentLimitA: 60, efficiency: 0.85, voltage: 12, springLb: 0,
};

describe("elevator", () => {
  test("team knowledge base worked example: cascade needs 36 lbf at the drive, continuous 21 lbf", () => {
    // frc-knowledge-base/topics/06, section 2.1: 6 lb stage + 15 lb carriage
    const cascade = elevatorResult({ ...elevator, rigging: "cascade" });
    const cont = elevatorResult(elevator);
    expect(cascade.tensionHoldLb).toBeCloseTo(36, 6);
    expect(cont.tensionHoldLb).toBeCloseTo(21, 6);
    expect(cascade.speedMultiplier).toBe(2);
    expect(cascade.netLoadLb).toBeCloseTo(18, 6);
  });

  test("holding current and kG by hand", () => {
    const r = elevatorResult(elevator);
    const m = getMotor("kraken-x60");
    const radius = 0.9 * INCH_TO_M;
    const torquePerMotor = (21 * LB_TO_N * radius) / (5 * 2 * 0.85);
    const current = torquePerMotor / (m.stallTorqueNm / m.stallCurrentA);
    expect(r.holdCurrentA).toBeCloseTo(current, 2); // 21 lb via LB_TO_KG·g matches 21 lbf
    expect(r.holdVoltage).toBeCloseTo(current * (12 / m.stallCurrentA), 3);
    expect(r.feedforward.kG).toBeCloseTo(r.holdVoltage, 9);
  });

  test("kV matches the carriage free speed; kA·a_stall + kG = 12 V", () => {
    const r = elevatorResult({ ...elevator, currentLimitA: 9999, efficiency: 1 });
    const c = motorConstants(getMotor("kraken-x60"));
    const radius = 0.9 * INCH_TO_M;
    expect(r.feedforward.kV).toBeCloseTo(5 / radius / c.kv, 9);
    const stallForce = (2 * 7.09 * 5) / radius;
    const mass = 21 * LB_TO_KG;
    const a = (stallForce - mass * 9.80665) / mass;
    expect(r.feedforward.kA * a + r.feedforward.kG).toBeCloseTo(12, 3);
  });

  test("full-power run agrees with the existing linear simulator when there is no current limit", () => {
    const i = { ...elevator, movingStages: 0, currentLimitA: 9999, travelIn: 48 };
    const r = elevatorResult(i);
    const sim = simulateLinear({
      motorId: i.motorId, numMotors: 2, gearRatio: 5, spoolRadiusM: 0.9 * INCH_TO_M, riggingMultiplier: 1,
      carriageMassKg: 15 * LB_TO_KG, travelM: 48 * INCH_TO_M, angleFromVerticalDeg: 0, voltage: 12, efficiency: 0.85,
      springForceN: 0, springEngagedTravelM: 0,
    });
    // the calculator also brakes to a stop, so it takes a little longer than driving flat out into the end
    expect(r.up.timeS).toBeGreaterThan(sim.timeSeconds);
    expect(r.up.timeS).toBeLessThan(sim.timeSeconds * 1.25);
    expect(r.up.trapezoid!.timeS).toBeGreaterThan(r.up.timeS);
  });

  test("a spring lowers holding current; too little motor warns", () => {
    const r = elevatorResult(elevator);
    expect(elevatorResult({ ...elevator, springLb: 10.5 }).holdCurrentA).toBeCloseTo(r.holdCurrentA / 2, 3);
    const weak = elevatorResult({ ...elevator, ratio: 0.5, currentLimitA: 10, numMotors: 1 });
    expect(weak.up.reaches).toBe(false);
    expect(weak.warnings.join(" ")).toContain("cannot lift");
  });

  test("sweep picks an interior best ratio with margin", () => {
    const s = elevatorSweep(elevator);
    expect(s.best).not.toBeNull();
    const times = s.points.filter((p) => p.timeS !== null).map((p) => p.timeS as number);
    expect(s.best!.timeS).toBe(Math.min(...times));
    expect(s.best!.ratio).toBeGreaterThan(1.5);
    expect(s.best!.ratio).toBeLessThan(40);
  });
});

