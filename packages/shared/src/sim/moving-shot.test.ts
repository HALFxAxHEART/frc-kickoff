import { describe, expect, test } from "bun:test";
import { dragLeadTime, solveMovingShot, twoPointShot, type MovingShotInput } from "./moving-shot";

const still: MovingShotInput = { distanceIn: 160, bearingDeg: 0, headingDeg: 0, offsetForwardIn: 0, offsetLeftIn: 0, vxFps: 0, vyFps: 0, omegaDps: 0, delayS: 0, dragK: 0 };
const flat = (timeS: number) => () => ({ timeS, rpm: 3000 });
const M = 39.3700787;

describe("moving shot", () => {
  test("standing still: no lead, no miss, no turret rate", () => {
    const r = solveMovingShot({ ...still, delayS: 0.1, dragK: 0.375 }, flat(1));
    expect(r.leadDeg).toBeCloseTo(0, 9);
    expect(r.missIn).toBeCloseTo(0, 9);
    expect(r.turretRateDps).toBeCloseTo(0, 9);
    expect(r.virtualDistanceIn).toBeCloseTo(160, 9);
  });
  test("purely tangential, no drag: lead = atan(v T / d), miss = v T", () => {
    const r = solveMovingShot({ ...still, vyFps: 5 }, flat(1));
    expect(r.leadDeg).toBeCloseTo((-Math.atan2(60, 160) * 180) / Math.PI, 6);
    expect(r.virtualDistanceIn).toBeCloseTo(Math.hypot(160, 60), 6);
    expect(r.missIn).toBeCloseTo(60, 6);
    expect(r.missLeftIn).toBeCloseTo(60, 6);
    expect(r.missLongIn).toBeCloseTo(0, 6);
  });
  test("the knowledge base worked example: 4 m, 2 m/s across, 1.18 s, k 0.375", () => {
    expect(dragLeadTime(1.18, 0.375)).toBeCloseTo(0.954, 3);
    const r = solveMovingShot({ ...still, distanceIn: 4 * M, vyFps: (2 * M) / 12, dragK: 0.375 }, flat(1.18));
    expect(r.virtualDistanceIn / M).toBeCloseTo(4.43, 2);
    expect(Math.abs(r.leadDeg)).toBeCloseTo(25.5, 1);
    expect(r.missIn / M).toBeCloseTo(1.91, 2);
  });
  test("driving straight at the goal: no lead, shorter virtual distance, long miss", () => {
    const r = solveMovingShot({ ...still, vxFps: 5 }, flat(1));
    expect(r.leadDeg).toBeCloseTo(0, 9);
    expect(r.virtualDistanceIn).toBeCloseTo(100, 6);
    expect(r.missLongIn).toBeCloseTo(60, 6);
    expect(r.turretRateDps).toBeCloseTo(0, 9);
  });
  test("turning on the spot with a centred shooter: the turret turns the other way", () => {
    const r = solveMovingShot({ ...still, omegaDps: 90 }, flat(1));
    expect(r.turretRateDps).toBeCloseTo(-90, 6);
    expect(r.leadDeg).toBeCloseTo(0, 9);
  });
  test("turning with the shooter 12 in forward moves it sideways at ω r", () => {
    const r = solveMovingShot({ ...still, offsetForwardIn: 12, omegaDps: 90 }, flat(1));
    expect(r.velocity.y).toBeCloseTo((12 * Math.PI) / 2, 6);
    expect(r.velocity.x).toBeCloseTo(0, 9);
  });
  test("flight time that depends on distance still converges and hits", () => {
    const shot = twoPointShot({ distanceIn: 60, timeS: 0.8, rpm: 2500 }, { distanceIn: 200, timeS: 1.3, rpm: 3500 });
    const i = { ...still, vxFps: -3, vyFps: 6, delayS: 0.05, dragK: 0.375 };
    const r = solveMovingShot(i, shot);
    expect(r.converged).toBe(true);
    const te = dragLeadTime(shot(r.virtualDistanceIn).timeS, i.dragK);
    expect(r.virtualGoal.x + r.velocity.x * te).toBeCloseTo(r.goal.x, 1);
    expect(r.virtualGoal.y + r.velocity.y * te).toBeCloseTo(r.goal.y, 1);
  });
});
