import { describe, expect, test } from "bun:test";
import { chooseAim, crtInfo, crtReadings, crtSolve, encoderStepDeg, inertiaFromWeight, missIn, trackingRateDegPerSec, travelInfo, turretRatio, turretTopSpeedDegPerSec, turretTurn, type TurretInput } from "./turret";

const base: TurretInput = {
  inertiaKgM2: 0.086, motorId: "kraken-x44", numMotors: 1, gearboxRatio: 5, pinionTeeth: 10, ringTeeth: 100,
  currentLimitA: 40, frictionNm: 0, efficiency: 1, volts: 12, rotorKgM2: 0,
};

describe("turret", () => {
  test("ratio includes the ring stage: 5 × 100/10 = 50", () => expect(turretRatio(base)).toBe(50));

  test("inertia m·k²: 6 kg at 0.12 m is 0.0864 kg·m²", () => {
    expect(inertiaFromWeight(6 / 0.45359237, 0.12 / 0.0254)).toBeCloseTo(0.0864, 6);
  });

  test("no friction: top speed = (12 − R·I_free)·Kv ÷ 50 = 7758 rpm ÷ 50", () => {
    expect(turretTopSpeedDegPerSec(base)).toBeCloseTo((7758 / 50) * 6, 3);
  });

  test("a turn is close to the constant torque answer for a short move", () => {
    // short enough to stay current limited: t = 2·sqrt(θ/α), α = Kt·(40 − 2)·50 ÷ I for speeding up (braking also counts I_free, so it is a touch quicker)
    const alpha = ((4.113 / 279.1) * 38 * 50) / 0.086;
    const t = turretTurn(base, 10).timeS;
    const ideal = 2 * Math.sqrt((10 * Math.PI) / 180 / alpha);
    expect(t).toBeGreaterThan(ideal * 0.95);
    expect(t).toBeLessThan(ideal * 1.02);
  });

  test("friction above what the motors give means no motion", () => {
    expect(turretTopSpeedDegPerSec({ ...base, frictionNm: 100 })).toBe(0);
    expect(turretTurn({ ...base, frictionNm: 100 }, 90).reaches).toBe(false);
  });

  test("tracking: 180°/s spin plus 10 ft/s past a goal 10 ft away = 180 + 57.3", () => {
    expect(trackingRateDegPerSec(180, 10, 10)).toBeCloseTo(237.3, 1);
  });

  test("wrap logic", () => {
    expect(chooseAim(-170, 190, -200, 200)).toMatchObject({ angleDeg: 190, unwraps: false });
    expect(chooseAim(-150, 195, -200, 200)).toMatchObject({ angleDeg: -150, unwraps: true });
    expect(chooseAim(180, 100, -90, 90)).toMatchObject({ reachable: false, angleDeg: 90 });
    expect(travelInfo(-200, 200)).toEqual({ spanDeg: 400, deadDeg: 0, overlapDeg: 40, unwrapDeg: 360 });
    expect(travelInfo(-90, 90).unwrapDeg).toBe(180);
  });

  test("resolution and miss", () => {
    expect(encoderStepDeg(2048, 50)).toBeCloseTo(360 / 102400, 9);
    expect(missIn(1, 10)).toBeCloseTo(2.095, 3);
  });

  test("two encoder worked example from knowledge base 05 section 7.6", () => {
    expect(crtInfo(19, 21, 100)).toEqual({ rangeTurns: 3.99, errorBudgetDeg: 0.9, commonFactor: 1 });
    expect(crtInfo(13, 15, 200)!.rangeTurns).toBeCloseTo(0.975, 9);
    const r = crtReadings(0.7, 19, 21, 100);
    expect(r.a).toBeCloseTo(0.684, 3);
    expect(r.b).toBeCloseTo(0.333, 3);
    expect(crtSolve(r.a, r.b, 19, 21, 100)).toBeCloseTo(0.7, 9);
    expect(crtSolve(r.a, r.b + 0.02, 19, 21, 100)).toBeNull();
  });
});
