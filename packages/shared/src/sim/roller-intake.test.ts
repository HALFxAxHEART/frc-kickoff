import { describe, expect, test } from "bun:test";
import { findPiece, GAME_PIECES, pieceLies } from "./game-pieces";
import { analyzeIntake, fitRollers, rollerLies, simulateIntake, type IntakeBar, type IntakeLabConfig } from "./roller-intake";

const bar = (id: string, xIn: number, yIn: number, passes: IntakeBar["passes"]): IntakeBar => ({ id, xIn, yIn, tubeOdIn: 2, tubeSurface: "poly-grip", wheelOdIn: 0, wheelSurface: "flex-wheel", ratio: 2, passes });
const base = (piece: IntakeLabConfig["piece"], lie?: string): IntakeLabConfig => ({
  piece,
  lie,
  pieceStartXIn: 22,
  bars: [bar("B1", 13, 5, "under"), bar("B2", 6.5, 1.6, "over"), bar("B3", 7.5, 11, "under"), bar("B4", 3.3, 7.2, "over"), bar("B5", -1, 11.5, "under")],
  driveSpeedFtPerSec: 8,
  rollerMotorId: "kraken-x60",
  rollerOutput: 0.8,
  bumper: { depthIn: 3.5, bottomIn: 1, topIn: 6 },
});

describe("roller lab with the shared game pieces", () => {
  test("balls and the football behave exactly as the old pieces did", () => {
    for (const [id, lie, orientation] of [["football", "across", "sideways"], ["football", "nose", "end-on"], ["cargo-2022", "ball", "sideways"]] as const) {
      const p = findPiece(id)!;
      const weightLb = id === "cargo-2022" ? 0.6 : p.weightLb;
      const old = { id, name: id, diameterIn: p.widthIn, lengthIn: p.lengthIn, weightLb, shape: id === "football" ? ("ellipsoid" as const) : ("ball" as const), stiffnessNPerM: p.stiffnessNPerM, carpetMu: p.carpetMu };
      const a = simulateIntake({ ...base(old), orientation });
      const b = simulateIntake(base({ ...p, weightLb }, lie));
      expect(b.outcome).toEqual(a.outcome);
      expect(b.peakBarForceN).toBeCloseTo(a.peakBarForceN, 6);
    }
  });

  test("a sideways coral still comes in on the starting layout", () => {
    expect(simulateIntake(base(findPiece("coral-2025")!, "across")).outcome.kind).toBe("in");
  });

  test("first touch on a flat face is zero, on a round piece it matches the formula", () => {
    const end = analyzeIntake({ ...base(findPiece("coral-2025")!, "end"), bars: [bar("B1", 13, 3, "under")] });
    expect(end.bars[0]!.firstTouchAngleDeg).toBe(0);
    const ball = analyzeIntake(base(findPiece("fuel-2026")!, "ball"));
    expect(ball.bars[0]!.firstTouchAngleDeg).toBeCloseTo((Math.asin((5 - 5.91 / 2) / (5.91 / 2 + 1)) * 180) / Math.PI, 6);
  });

  test("every piece, every way it lies: finite numbers, and a fit or a reason", () => {
    const report: string[] = [];
    for (const p of GAME_PIECES) {
      expect(rollerLies(p).length).toBeGreaterThanOrEqual(pieceLies(p).length);
      for (const lie of rollerLies(p)) {
        const cfg = base(p, lie.id);
        const run = simulateIntake(cfg);
        for (const f of run.frames) expect([f.xIn, f.yIn, f.angleRad].every(Number.isFinite)).toBe(true);
        expect(Number.isFinite(run.peakBarForceN)).toBe(true);
        for (const b of analyzeIntake(cfg).bars) expect(b.firstTouchAngleDeg === null || Number.isFinite(b.firstTouchAngleDeg)).toBe(true);
        let how = run.outcome.kind === "in" ? "starting layout" : "";
        if (!how) {
          const fit = fitRollers(cfg, p.squeezeIn);
          how = fit.ok ? `fitted (${fit.tried} tries)` : "NOT PICKED UP";
          if (fit.ok) expect(simulateIntake({ ...cfg, bars: fit.bars, pieceStartXIn: fit.pieceStartXIn }).outcome.kind).toBe("in");
          else expect(fit.reason.length).toBeGreaterThan(20);
        }
        report.push(`${p.id}/${lie.id}: ${how}`);
      }
    }
    console.log(report.join("\n"));
    // only the thin hatch panel (lying flat or face first) is beyond rollers
    expect(report.filter((r) => r.includes("NOT")).map((r) => r.split(":")[0])).toEqual(["hatch-2019/flat", "hatch-2019/edge"]);
  }, 60000);
});
