import { describe, expect, test } from "bun:test";
import {
  analyzeArm,
  defaultSlapdown,
  FOOTBALL,
  FRAME_BOX,
  GAME_PIECE_PRESETS,
  simulateSlapdown,
  simulateStraightener,
  slapdownGeometry,
  simulateIntake,
} from "@frckickoff/shared";
import { activePiece, defaultLabState, intakeHeights, liftedLab, loadLabState, saveLabState, storedBar, storedBumper, toConfig, type LabState } from "../intake-lab/labState";
import { BALL_PRESETS, FOOTBALL_SIZE, labBall, resizeBall } from "./labBall";
import { defaultSlapState, slapConfig, slapSchema, storedArm, storedRoller } from "./slapState";
import { compressionIn, defaultStraightState, straightConfig, straightSchema, withCompression, withSpacing, pairSpacingIn } from "./straightState";

const store = new Map<string, string>();
globalThis.localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
  key: () => null,
  length: 0,
};

const KEY = "intake-lab-v1";
/** A save from before the football, frame height and bumper choice existed. */
function oldSave(change: (s: LabState) => Partial<LabState> = () => ({})): string {
  const s = defaultLabState();
  const { frameHeightIn: _h, bumpersMove: _b, footballAdded: _f, ...rest } = { ...s, pieces: s.pieces.filter((p) => p.id !== "football"), ...change(s) };
  return JSON.stringify(rest);
}

describe("the football is a built-in piece", () => {
  test("new labs have it, at the right size", () => {
    const f = defaultLabState().pieces.find((p) => p.id === "football")!;
    expect([f.name, f.lengthIn, f.diameterIn, f.weightLb, f.stiffnessNPerM, f.carpetMu]).toEqual(["Football (practice piece)", 11.42, 7.52, 1, 20000, 0.7]);
    expect(FOOTBALL.halfLengthIn * 2).toBeCloseTo(11.42, 9);
    expect(FOOTBALL.halfWidthIn * 2).toBeCloseTo(7.52, 9);
    expect(FOOTBALL.gripMu).toBe(0.9);
    expect(GAME_PIECE_PRESETS.map((p) => p.id)).toContain("football");
  });

  test("an old save gets it added and keeps its own numbers", () => {
    store.set(KEY, oldSave((s) => ({ driveSpeedFtPerSec: 11, bars: s.bars.slice(0, 2), pieceId: "cargo-2022" })));
    const s = loadLabState();
    expect(s.driveSpeedFtPerSec).toBe(11);
    expect(s.bars.length).toBe(2);
    expect(s.pieceId).toBe("cargo-2022");
    expect(s.pieces.map((p) => p.id)).toEqual(["coral-2025", "cargo-2022", "football"]);
    expect([s.frameHeightIn, s.bumpersMove]).toEqual([1, false]);
  });

  test("an old save pointing at the old ball selects the football", () => {
    store.set(KEY, oldSave(() => ({ pieceId: "preview-ball" })));
    const s = loadLabState();
    expect(s.pieceId).toBe("football");
    expect(activePiece(s).name).toBe("Football (practice piece)");
  });

  test("once offered, deleting it sticks, and a long ball of your own survives a reload", () => {
    const s = defaultLabState();
    const own = { id: "custom-1", name: "mine", diameterIn: 6, lengthIn: 9, weightLb: 1, shape: "ellipsoid" as const, stiffnessNPerM: 9000, carpetMu: 0.5 };
    saveLabState({ ...s, pieces: [...s.pieces.filter((p) => p.id !== "football"), own], pieceId: "custom-1" });
    const back = loadLabState();
    expect(back.pieces.some((p) => p.id === "football")).toBe(false);
    expect(activePiece(back)).toEqual(own);
  });
});

describe("frame height", () => {
  test("default height changes nothing at all", () => {
    const s = defaultLabState();
    expect(liftedLab(s)).toBe(s);
    const slap = defaultSlapState();
    const cfg = slapConfig(slap);
    const plain = defaultSlapdown(labBall(FOOTBALL_SIZE));
    expect(cfg.rollers).toEqual(plain.rollers);
    expect(cfg.arm).toEqual(plain.arm);
    expect(cfg.bumper).toEqual(plain.bumper);
    expect(cfg.ramp).toEqual(plain.ramp);
    expect(cfg.frame).toEqual(FRAME_BOX);
    expect(simulateSlapdown(cfg, "nose", { frames: false })).toEqual(simulateSlapdown({ ...plain, ball: cfg.ball }, "nose", { frames: false }));
  });

  test("roller lab: bars and joints rise, bumpers only when asked, and the linkage keeps its shape", () => {
    const s = { ...defaultLabState(), frameHeightIn: 3.5 };
    const v = liftedLab(s);
    for (const b of v.bars) expect(b.yIn - s.bars.find((x) => x.id === b.id)!.yIn).toBeCloseTo(2.5, 9);
    expect(v.linkage.a.y - s.linkage.a.y).toBeCloseTo(2.5, 9);
    expect(v.bumper).toEqual(s.bumper);
    expect(liftedLab({ ...s, bumpersMove: true }).bumper).toEqual({ depthIn: 3.5, bottomIn: 3.5, topIn: 8.5 });
    const arm = (x: LabState) => analyzeArm(x.linkage, x.armDrive, x.bars, x.bumper, x.surfaces);
    expect(arm(v).lengths.driver).toBeCloseTo(arm(s).lengths.driver, 9);
    expect(intakeHeights(v, arm(v)).foldedIn! - intakeHeights(s, arm(s)).foldedIn!).toBeCloseTo(2.5, 6);
    // a number typed or dragged in true height is stored without the lift
    expect(storedBar(s, { yIn: 9 }).yIn).toBe(6.5);
    expect(storedBumper({ ...s, bumpersMove: true }, { depthIn: 3, bottomIn: 4, topIn: 9 })).toEqual({ depthIn: 3, bottomIn: 1.5, topIn: 6.5 });
    expect(simulateIntake(toConfig(v)).frames.length).toBeGreaterThan(1);
  });

  test("slap-down: the whole robot rises together, folded height by exactly the lift", () => {
    const s = defaultSlapState();
    const low = slapdownGeometry(slapConfig(s));
    const high = slapdownGeometry(slapConfig({ ...s, frameHeightIn: 3, bumpersMove: true }));
    expect(high.stowedTopIn - low.stowedTopIn).toBeCloseTo(2, 9);
    expect(high.bumper.gapIn).toBeCloseTo(low.bumper.gapIn, 9);
    expect(high.frame.gapIn).toBeCloseTo(low.frame.gapIn, 9);
    const up = { ...s, frameHeightIn: 3 };
    expect(storedRoller(up, { y: 10 }).y).toBe(8);
    expect(storedArm(up, { pivot: { x: 1, y: 18 } }).pivot).toEqual({ x: 1, y: 16 });
    // a big lift still passes the saved-setup checks, so nothing gets thrown away
    expect(slapSchema.safeParse({ ...up, frameHeightIn: 10, rollers: s.rollers.map((r) => ({ ...r, ...storedRoller({ ...s, frameHeightIn: 10 }, { y: 0.8 }) })) }).success).toBe(true);
  });
});

describe("ball shapes", () => {
  test("every preset, and a round ball, runs in both engines without bad numbers", () => {
    for (const preset of BALL_PRESETS) {
      const slap = slapConfig({ ...defaultSlapState(), ball: preset.size });
      for (const lie of ["side", "nose"] as const) {
        const r = simulateSlapdown(slap, lie);
        expect(r.frames.every((f) => [f.xIn, f.yIn, f.angleRad, f.energyJ, f.armDeg].every(Number.isFinite))).toBe(true);
      }
      const straight = straightConfig({ ...defaultStraightState(), ball: preset.size });
      const r = simulateStraightener(straight, 35, 1.5);
      expect([r.errorDeg, r.angleDeg, r.offsetIn, r.timeS, r.peakWheelForceN].every(Number.isFinite)).toBe(true);
      expect(r.frames.every((f) => [f.xIn, f.yIn, f.angleRad, f.energyJ].every(Number.isFinite))).toBe(true);
    }
  });

  test("a round ball lies the same either way", () => {
    const cfg = slapConfig({ ...defaultSlapState(), ball: { lengthIn: 7, widthIn: 7, weightLb: 0.31 } });
    expect(simulateSlapdown(cfg, "nose", { frames: false })).toEqual(simulateSlapdown(cfg, "side", { frames: false }));
  });

  test("a ball is never wider than it is long", () => {
    expect(resizeBall(FOOTBALL_SIZE, { widthIn: 13 })).toEqual({ lengthIn: 13, widthIn: 13, weightLb: 1 });
    expect(resizeBall(FOOTBALL_SIZE, { lengthIn: 5 })).toEqual({ lengthIn: 5, widthIn: 5, weightLb: 1 });
  });
});

describe("saved lab states", () => {
  test("the defaults pass their own checks, and states without the new fields get them", () => {
    const slap = defaultSlapState();
    const straight = defaultStraightState();
    expect(slapSchema.safeParse(slap).success).toBe(true);
    expect(straightSchema.safeParse(straight).success).toBe(true);
    const { ball: _b, frameHeightIn: _h, bumpersMove: _m, ...old } = slap;
    expect(slapSchema.parse(old)).toEqual(slap);
    expect(slapConfig(slap).ball.gripMu).toBe(0.9);
    expect(slapConfig({ ...slap, tune: { ...slap.tune, gripMu: 0.5 } }).ball.gripMu).toBe(0.5);
  });

  test("squeeze and spacing controls move the wheels to the value asked for", () => {
    const { pairs } = defaultStraightState();
    const squeezed = withCompression(pairs, 3, 3.76, 0.8);
    expect(compressionIn(squeezed, 3, 3.76)).toBeCloseTo(0.8, 1);
    // the wide entrance pair stays wide
    expect(squeezed[0]).toEqual(pairs[0]!);
    expect(pairSpacingIn(withSpacing(pairs, 3))).toBe(3);
  });
});
