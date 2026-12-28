import { describe, expect, test } from "bun:test";
import { GAME_PIECES, pieceLies } from "./game-pieces";
import { PIECE_PRESETS, pieceGrip, squeezeWindow, stiffnessClass, fitSlipFactor, requiredSpeedMPerSec, shooterResult, shotWindows, surfaceSpeedMPerSec, wilsonLower, type ShooterInput, type ShotLog } from "./shooter";
import { simulateFlywheel } from "./flywheel";
import { flyPiece } from "./trajectory";
import { INCH_TO_M, LB_TO_KG } from "./units";

const base: ShooterInput = {
  style: "hood", pieceSizeIn: 5.91, pieceMassLb: 0.474, gapIn: 5.11, wheelDiameterIn: 4, wheelRpm: 3000, secondWheelFraction: 1,
  slipFactor: 0.5, motorId: "kraken-x60", numMotors: 2, ratio: 1, currentLimitA: 40, efficiency: 1,
  wheelsWeightLb: 0, extraFlywheelLb: 0, extraFlywheelDiameterIn: 4,
};

describe("shooter", () => {
  test("team knowledge base table: a 4 in wheel at 3000 RPM is 16.0 m/s, 8.0 m/s out of a perfect hood", () => {
    expect(surfaceSpeedMPerSec(3000, 4)).toBeCloseTo(16.0, 1);
    const r = shooterResult(base);
    expect(r.exitSpeedFtPerSec * 0.3048).toBeCloseTo(7.98, 1);
    expect(r.squishIn).toBeCloseTo(0.8, 9);
    expect(r.squishPct).toBeCloseTo(13.54, 1);
  });

  test("team knowledge base worked example A: ball 8 J, a 0.002 kg·m² wheel keeps about 91 %", () => {
    // I = ½ m R² with R = 2 in: 0.002 kg·m² is 1.55 kg (3.42 lb) of disc
    const lb = 0.002 / (0.5 * (2 * INCH_TO_M) ** 2) / LB_TO_KG;
    const r = shooterResult({ ...base, pieceMassLb: 0.215 / LB_TO_KG, extraFlywheelLb: lb });
    expect(r.inertiaKgM2).toBeCloseTo(0.002, 6);
    // The chapter works the ball at the drooped speed (7.27 m/s -> 8.0 J). This tool uses the speed before the shot,
    // 7.98 m/s, so 1.4·½·m·v² = 9.6 J: a slightly pessimistic droop.
    expect(r.ballEnergyJ).toBeCloseTo(1.4 * 0.5 * 0.215 * (r.exitSpeedFtPerSec * 0.3048) ** 2, 6);
    expect(1.4 * 0.5 * 0.215 * 7.27 ** 2).toBeCloseTo(8.0, 1);
    expect(r.rpmAfterShot / 3000).toBeGreaterThan(0.89);
    expect(r.rpmAfterShot / 3000).toBeLessThan(0.915);
    expect(r.spin.recoveryTimeSeconds!).toBeLessThan(r.spin.spinUpTimeSeconds);
  });

  test("more flywheel: slower spin-up, smaller droop", () => {
    const light = shooterResult({ ...base, wheelsWeightLb: 1 });
    const heavy = shooterResult({ ...base, wheelsWeightLb: 1, extraFlywheelLb: 3 });
    expect(heavy.spin.spinUpTimeSeconds).toBeGreaterThan(light.spin.spinUpTimeSeconds);
    expect(heavy.droopPct).toBeLessThan(light.droopPct);
  });

  test("current-limited spin-up matches constant torque: t = I·ω/τ while far below free speed", () => {
    const r = simulateFlywheel({ motorId: "kraken-x60", numMotors: 1, gearRatio: 1, flywheelMassKg: 0, flywheelRadiusM: 0.05, inertiaKgM2: 0.01, currentLimitA: 20, targetRPM: 1000, speedDropRPM: 0, voltage: 12, efficiency: 1 });
    const torque = (7.09 / 366) * 20;
    expect(r.spinUpTimeSeconds).toBeCloseTo((0.01 * ((1000 - 5) * 2 * Math.PI)) / 60 / torque, 2);
    expect(r.reachesTarget).toBe(true);
  });

  test("unreachable speed is flagged", () => {
    expect(shooterResult({ ...base, wheelRpm: 6500 }).warnings.join(" ")).toContain("cannot hold");
  });

  test("required speed goes through the target in the trajectory model", () => {
    const v = requiredSpeedMPerSec(3, 1.2, 60, true)!;
    const f = flyPiece({ launchSpeedMPerSec: v, launchAngleDeg: 60, releaseHeightM: 0.6, targetDistanceM: 3, targetHeightM: 1.8, targetKind: "horizontal", openingM: 0.6, pieceDiameterM: 0.15, dragOn: false, dragCoeff: 0.47, pieceMassKg: 0.2 });
    expect(f.crossing!.x).toBeCloseTo(3, 2);
    expect(f.scores).toBe(true);
    expect(requiredSpeedMPerSec(1, 2, 45, false)).toBeNull();
  });

  test("fit recovers the factor the shots were made with", () => {
    const ctx = { style: "hood" as const, wheelDiameterIn: 4, secondWheelFraction: 1, releaseIn: 22, targetIn: 72, hoop: true };
    const shots: ShotLog[] = [8, 10, 12, 14].map((distFt) => {
      const v = requiredSpeedMPerSec(distFt * 0.3048, 50 * INCH_TO_M, 62, true)!;
      const rpm = (v / 0.42 / (Math.PI * 4 * INCH_TO_M)) * 60;
      return { gapIn: 5.1, rpm, distFt, angleDeg: 62, scored: true, measuredFps: 0, notes: "" };
    });
    const fit = fitSlipFactor(shots, ctx)!;
    expect(fit.factor).toBeCloseTo(0.42, 6);
    expect(fit.used).toBe(4);
    expect(fitSlipFactor(shots.slice(0, 2), ctx)).toBeNull();
    expect(fitSlipFactor(shots.map((s) => ({ ...s, scored: false })), ctx)).toBeNull();
  });

  test("best window: needs 3 shots and prefers many good shots over one lucky group", () => {
    const shot = (gapIn: number, rpm: number, scored: boolean): ShotLog => ({ gapIn, rpm, distFt: 10, angleDeg: 60, scored, measuredFps: 0, notes: "" });
    const log = [
      ...Array.from({ length: 10 }, (_, i) => shot(5.1, 3100, i < 9)), // 9 of 10
      shot(5.4, 3600, true), shot(5.4, 3600, true), shot(5.4, 3600, true), // 3 of 3
      shot(4.5, 2000, true), // alone: ignored
    ];
    const w = shotWindows(log, 5.91);
    expect(w).toHaveLength(2);
    expect(w[0]!.rpmLo).toBe(3000);
    expect(w[0]!.scored).toBe(9);
    expect(wilsonLower(3, 3)).toBeLessThan(wilsonLower(9, 10));
  });

  test("presets have sane windows", () => {
    for (const p of PIECE_PRESETS) expect(p.minPct).toBeLessThan(p.maxPct);
  });
});

describe("flywheel simulator", () => {
  test("a very light wheel stops at the target instead of running past it", () => {
    const r = simulateFlywheel({ motorId: "kraken-x60", numMotors: 2, gearRatio: 1, flywheelMassKg: 0.2, flywheelRadiusM: 0.05, targetRPM: 3000, speedDropRPM: 0, voltage: 12, efficiency: 1 });
    expect(r.spinUpTimeSeconds).toBeLessThan(0.05);
    expect(r.reachesTarget).toBe(true);
  });
});

describe("any game piece on the wheels", () => {
  const input = (over: Partial<ShooterInput>): ShooterInput => ({
    style: "hood", pieceSizeIn: 5.91, pieceMassLb: 0.47, gapIn: 5.05, wheelDiameterIn: 4, wheelRpm: 3500, secondWheelFraction: 1, slipFactor: 0.4,
    motorId: "kraken-x60", numMotors: 2, ratio: 1, currentLimitA: 40, efficiency: 0.9, wheelsWeightLb: 1.5, extraFlywheelLb: 1.5, extraFlywheelDiameterIn: 4, ...over,
  });

  test("a round piece gives the same numbers as before", () => {
    const g = GAME_PIECES.find((p) => p.id === "fuel-2026")!;
    const grip = pieceGrip(g, "ball", "tb");
    expect(shooterResult(input({ rollDiaIn: grip.rollDiaIn, inertiaFactor: grip.inertiaFactor }))).toEqual(shooterResult(input({})));
  });

  test("what gets squeezed depends on the lie", () => {
    const size = (id: string, lie: string, grip: "tb" | "lr") => pieceGrip(GAME_PIECES.find((p) => p.id === id)!, lie, grip).sizeIn;
    expect(size("note-2024", "flat", "tb")).toBeCloseTo(2, 3);
    expect(size("note-2024", "flat", "lr")).toBeCloseTo(14, 3);
    expect(size("coral-2025", "across", "tb")).toBeCloseTo(4.5, 3);
    expect(size("cube-2018", "flat", "tb")).toBeCloseTo(11, 3);
    expect(size("cube-2018", "flat", "lr")).toBeCloseTo(13, 3);
    expect(size("cone-2023", "standing", "tb")).toBeCloseTo(12.81, 2);
  });

  test("sourced windows for the four past pieces, class guidance otherwise", () => {
    for (const p of PIECE_PRESETS) {
      const g = GAME_PIECES.find((x) => x.id === p.id)!;
      const lie = pieceLies(g)[0]!.id;
      const w = squeezeWindow(g.id, pieceGrip(g, lie, "tb").sizeIn, stiffnessClass(g));
      expect([w.sourced, w.minPct, w.maxPct]).toEqual([true, p.minPct, p.maxPct]);
    }
    const hatch = GAME_PIECES.find((x) => x.id === "hatch-2019")!;
    expect(squeezeWindow(hatch.id, 0.1875, stiffnessClass(hatch)).sourced).toBe(false);
    expect(squeezeWindow("note-2024", 14, "foam").source).toContain("No team data");
  });

  test("every piece, lie and grip gives finite numbers; a flat side does not spin", () => {
    for (const g of GAME_PIECES)
      for (const lie of pieceLies(g))
        for (const grip of ["tb", "lr"] as const) {
          const p = pieceGrip(g, lie.id, grip);
          const r = shooterResult(input({ pieceSizeIn: p.sizeIn, pieceMassLb: g.weightLb, gapIn: p.sizeIn * 0.85, rollDiaIn: p.rollDiaIn, inertiaFactor: p.inertiaFactor }));
          expect([r.spinRpm, r.ballEnergyJ, r.squishPct, r.rpmAfterShot, r.exitSpeedFtPerSec].every(Number.isFinite)).toBe(true);
          if (p.rollDiaIn === null) expect(r.spinRpm).toBe(0);
        }
  });
});
