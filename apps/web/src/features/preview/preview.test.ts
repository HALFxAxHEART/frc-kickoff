import { describe, expect, test } from "bun:test";
import {
  analyzeArm,
  DEFAULT_PIECE,
  defaultSlapdown,
  GAME_PIECES,
  FRAME_BOX,
  pieceLies,
  simulateSlapdown,
  straightLies,
  slapdownGeometry,
  simulateIntake,
} from "@frckickoff/shared";
import { defaultLabState, intakeHeights, liftedLab, loadLabState, saveLabState, storedBar, storedBumper, toConfig, type LabState } from "../intake-lab/labState";
import { pieceFromBall } from "./labPiece";
import { defaultSlapState, slapConfig, slapSchema, storedArm, storedRoller } from "./slapState";
import { compressionIn, defaultStraightState, straightSchema, withCompression, withSpacing, pairSpacingIn } from "./straightState";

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
/** A save from before the shared game piece list, frame height and bumper choice existed. */
function oldSave(extra: Record<string, unknown> = {}): string {
  const { frameHeightIn: _h, bumpersMove: _b, piece: _p, lie: _l, myPieces: _m, ...rest } = defaultLabState();
  const pieces = [
    { id: "coral-2025", name: "Coral (2025)", diameterIn: 4.5, weightLb: 1.5, shape: "tube", stiffnessNPerM: 200000, carpetMu: 0.4, lengthIn: 11.875 },
    { id: "cargo-2022", name: "Cargo (2022)", diameterIn: 9.5, weightLb: 0.6, shape: "ball", stiffnessNPerM: 6000, carpetMu: 0.6 },
  ];
  return JSON.stringify({ ...rest, pieces, pieceId: "coral-2025", ...extra });
}

describe("intake lab saves and the shared game pieces", () => {
  test("new labs start on coral lying sideways", () => {
    const s = defaultLabState();
    expect([s.piece.id, s.lie, s.myPieces.length]).toEqual(["coral-2025", "across", 0]);
  });

  test("an old save keeps its settings and gets the list's piece", () => {
    store.set(KEY, oldSave({ driveSpeedFtPerSec: 11, pieceId: "cargo-2022", orientation: "sideways" }));
    const s = loadLabState();
    expect(s.driveSpeedFtPerSec).toBe(11);
    expect([s.piece.id, s.lie]).toEqual(["cargo-2022", "ball"]);
    expect(s.myPieces).toEqual([]);
    expect([s.frameHeightIn, s.bumpersMove]).toEqual([1, false]);
  });

  test("an old save pointing at the old ball selects the football", () => {
    store.set(KEY, oldSave({ pieceId: "preview-ball", orientation: "end-on" }));
    const s = loadLabState();
    expect([s.piece.id, s.lie]).toEqual(["football", "nose"]);
  });

  test("the user's own and edited pieces are kept, and survive another reload", () => {
    const own = { id: "custom-1", name: "mine", diameterIn: 6, lengthIn: 9, weightLb: 1, shape: "ellipsoid", stiffnessNPerM: 9000, carpetMu: 0.5 };
    const edited = { id: "coral-2025", name: "Coral (2025)", diameterIn: 4.5, weightLb: 1.8, shape: "tube", stiffnessNPerM: 200000, carpetMu: 0.4, lengthIn: 11.875 };
    store.set(KEY, oldSave({ pieces: [edited, own], pieceId: "custom-1", orientation: "standing" }));
    const s = loadLabState();
    expect([s.piece.id, s.piece.name, s.piece.kind, s.piece.lengthIn, s.piece.widthIn, s.lie]).toEqual(["own", "mine", "football", 9, 6, "standing"]);
    expect(s.myPieces.map((p) => [p.name, p.weightLb])).toEqual([["Coral (2025)", 1.8], ["mine", 1]]);
    expect(toConfig(s).piece).toEqual(s.piece);
    saveLabState(s);
    expect(loadLabState()).toEqual(s);
  });
});

describe("frame height", () => {
  test("default height changes nothing at all", () => {
    const s = defaultLabState();
    expect(liftedLab(s)).toBe(s);
    const slap = defaultSlapState();
    const cfg = slapConfig(slap);
    const plain = defaultSlapdown(DEFAULT_PIECE);
    expect(cfg.rollers).toEqual(plain.rollers);
    expect(cfg.arm).toEqual(plain.arm);
    expect(cfg.bumper).toEqual(plain.bumper);
    expect(cfg.ramp).toEqual(plain.ramp);
    expect(cfg.frame).toEqual(FRAME_BOX);
    expect(simulateSlapdown(cfg, "nose", { frames: false })).toEqual(simulateSlapdown({ ...plain, piece: cfg.piece }, "nose", { frames: false }));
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

const OLD_TUNE = { gripMu: null, carpetMu: null, stiffnessNPerM: null };

/** What an older version of each lab saved. */
function oldShape(state: { piece: unknown; lie: unknown }, extra: Record<string, unknown>) {
  const { piece: _p, lie: _l, ...rest } = state;
  return { ...rest, tune: OLD_TUNE, ...extra };
}

describe("game pieces in the two labs", () => {
  test("every piece and way of lying passes the saved-setup checks", () => {
    for (const piece of GAME_PIECES) {
      for (const lie of pieceLies(piece)) expect(slapSchema.parse({ ...defaultSlapState(), piece, lie: lie.id }).piece).toEqual(piece);
      for (const lie of straightLies(piece)) expect(straightSchema.parse({ ...defaultStraightState(), piece, lie: lie.id }).piece).toEqual(piece);
    }
  });
});

describe("saved lab states", () => {
  test("the defaults pass their own checks", () => {
    expect(slapSchema.parse(defaultSlapState())).toEqual(defaultSlapState());
    expect(straightSchema.parse(defaultStraightState())).toEqual(defaultStraightState());
  });

  test("an old football setup opens as the built-in football, lying the same way", () => {
    const football = { lengthIn: 11.42, widthIn: 7.52, weightLb: 1 };
    expect(slapSchema.parse(oldShape(defaultSlapState(), { lie: "side", ball: football }))).toEqual(defaultSlapState());
    expect(slapSchema.parse(oldShape(defaultSlapState(), { lie: "nose", ball: football }))).toEqual({ ...defaultSlapState(), lie: "nose" });
    expect(straightSchema.parse(oldShape(defaultStraightState(), { ball: football }))).toEqual(defaultStraightState());
    // saved before the labs had ball, frame height or bumper fields at all
    const { frameHeightIn: _h, bumpersMove: _m, ...older } = oldShape(defaultSlapState(), { lie: "side" }) as Record<string, unknown>;
    expect(slapSchema.parse(older)).toEqual(defaultSlapState());
  });

  test("an old ball and its tuning keep their exact numbers", () => {
    const old = oldShape(defaultSlapState(), { lie: "side", ball: { lengthIn: 7, widthIn: 7, weightLb: 0.31 }, tune: { gripMu: 0.5, carpetMu: null, stiffnessNPerM: 6000 } });
    const s = slapSchema.parse(old);
    expect([s.piece.kind, s.piece.lengthIn, s.piece.widthIn, s.piece.weightLb, s.piece.gripMu, s.piece.carpetMu, s.piece.stiffnessNPerM]).toEqual(["ball", 7, 7, 0.31, 0.5, 0.7, 6000]);
    expect(pieceFromBall({ lengthIn: 9, widthIn: 6, weightLb: 1 }, OLD_TUNE).kind).toBe("football");
    // and survives being saved again in the new shape
    expect(slapSchema.parse(s)).toEqual(s);
    expect(straightSchema.safeParse(oldShape(defaultStraightState(), { ball: { lengthIn: 7, widthIn: 7, weightLb: 0.31 } })).success).toBe(true);
    expect(slapSchema.safeParse({ junk: 1 }).success).toBe(false);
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
