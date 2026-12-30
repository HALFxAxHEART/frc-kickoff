import { describe, expect, test } from "bun:test";
import { FLIGHT_GOALS } from "./flight3d";
import { findPiece } from "./game-pieces";
import { distanceSteps, lookupShot, shotMapCsv, shotMapJava, solveShot, solveShotMap, spinFromWheels, wheelRpmFor, wheelsFromSpin, type ShotMapInput, type ShotRow } from "./shot-map";

const base: ShotMapInput = {
  piece: findPiece("fuel-2026")!,
  goal: FLIGHT_GOALS.find((g) => g.id === "2026")!.goal,
  wheels: { mode: "hood", wheelIn: 4, exitFactor: 0.4, secondRatio: 0.6, motorId: "kraken-x60", ratio: 1 },
  hood: { adjustable: false, angleDeg: 62, minDeg: 45, maxDeg: 75, pick: "forgiving" },
  releaseIn: 24,
};

describe("wheel speed", () => {
  test("hooded 4 in wheel: 6.4 m/s at 40 % is 3000 RPM (shooter chapter 2.5 table)", () => {
    const r = wheelRpmFor(6.4 / 0.3048, base.wheels);
    expect(r.wheelRpm).toBeCloseTo(3008, -1);
    expect(r.wheel2Rpm).toBeNull();
  });
  test("two wheels: speed and spin go both ways", () => {
    const s = { wheelIn: 4, pieceIn: 6, exitFactor: 1 };
    // equal wheels: exit = surface speed (3000 RPM × π × 4 in = 52.36 ft/s), no spin
    const even = spinFromWheels(3000, 3000, s);
    expect(even.exitFps).toBeCloseTo(52.36, 2);
    expect(even.spinRpm).toBe(0);
    // bottom 3000, top 1500: average 39.27 ft/s; 26.18 ft/s difference over a 0.5 ft piece = 52.36 rad/s = 500 RPM
    const back = spinFromWheels(3000, 1500, s);
    expect(back.exitFps).toBeCloseTo(39.27, 2);
    expect(back.spinRpm).toBeCloseTo(500, 6);
    expect(back.spinRatio).toBeCloseTo(1 / 3, 6);
    const rpm = wheelsFromSpin(back.exitFps, back.spinRpm, s);
    expect(rpm.bottomRpm).toBeCloseTo(3000, 6);
    expect(rpm.topRpm).toBeCloseTo(1500, 6);
  });
});

describe("solving", () => {
  test("2026 hub at 10 ft and 62°: about the Shooter Lab's starting shot", () => {
    const row = solveShot(base, 120);
    expect(row.ok).toBe(true);
    expect(row.exitFps).toBeGreaterThan(21);
    expect(row.exitFps).toBeLessThan(26);
    expect(row.wheelRpm).toBeCloseTo(wheelRpmFor(row.exitFps, base.wheels).wheelRpm, 6);
    expect(row.spinRpm).toBeGreaterThan(0);
    expect(row.entryDeg).toBeGreaterThan(20);
    expect(row.lowPct).toBeGreaterThan(0.5);
    expect(row.highPct).toBeGreaterThan(0.5);
    expect(row.overMotor).toBe(false);
  });
  test("RPM rises with distance", () => {
    const rows = solveShotMap(base, distanceSteps(72, 192, 6));
    expect(rows.every((r) => r.ok)).toBe(true);
    rows.slice(1).forEach((r, i) => expect(r.wheelRpm).toBeGreaterThan(rows[i]!.wheelRpm));
  });
  test("adjustable hood stays in its range, both ways of picking", () => {
    for (const pick of ["forgiving", "slowest"] as const) {
      const rows = solveShotMap({ ...base, hood: { ...base.hood, adjustable: true, pick } }, distanceSteps(72, 192, 4));
      expect(rows.every((r) => r.ok)).toBe(true);
      for (const r of rows) {
        expect(r.angleDeg).toBeGreaterThanOrEqual(45);
        expect(r.angleDeg).toBeLessThanOrEqual(75);
      }
    }
  }, 30_000);
  test("out of reach and past the motor", () => {
    expect(solveShot({ ...base, hood: { ...base.hood, angleDeg: 10 } }, 240).ok).toBe(false);
    const weak = solveShot({ ...base, wheels: { ...base.wheels, ratio: 2 } }, 120);
    expect(weak.overMotor).toBe(true);
  });
});

const row = (distanceIn: number, wheelRpm: number): ShotRow => ({ distanceIn, ok: true, why: null, angleDeg: 60, exitFps: 20, wheelRpm, wheel2Rpm: null, motorRpm: wheelRpm, spinRpm: 1000, timeS: 1, entryDeg: 40, lowPct: 2, highPct: 2, lowCapped: false, highCapped: false, overMotor: false });

describe("table and export", () => {
  const rows = [row(100, 3000), row(200, 4000)];
  test("interpolates and holds the ends", () => {
    expect(lookupShot(rows, 150)!.wheelRpm).toBe(3500);
    expect(lookupShot(rows, 50)).toMatchObject({ wheelRpm: 3000, outside: true });
    expect(lookupShot(rows, 250)).toMatchObject({ wheelRpm: 4000, outside: true });
    expect(lookupShot([], 100)).toBeNull();
  });
  test("Java keys are metres; unusable rows are left out", () => {
    const java = shotMapJava([...rows, { ...row(300, 9000), overMotor: true }], false, true);
    expect(java).toContain("WHEEL_RPM.put(2.540, 3000);");
    expect(java).toContain("LAUNCH_ANGLE_DEG.put(5.080, 60.0);");
    expect(java).not.toContain("7.620");
  });
  test("CSV has one line per row", () => {
    expect(shotMapCsv(rows).trim().split("\n")).toHaveLength(3);
  });
});
