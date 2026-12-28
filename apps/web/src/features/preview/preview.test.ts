import { describe, expect, test } from "bun:test";
import { NAV_GROUPS } from "../../nav";
import { activePiece, defaultLabState, PREVIEW_PIECE_ID, previewGamePiece } from "../intake-lab/labState";
import { PREVIEW_NAV_GROUP } from "./access";
import { defaultSlapState, slapConfig, slapSchema } from "./slapState";
import { compressionIn, defaultStraightState, straightSchema, withCompression, withSpacing, pairSpacingIn } from "./straightState";

const ball = { name: "practice ball", halfLengthIn: 5.7, halfWidthIn: 3.75, weightLb: 1, stiffnessNPerM: 20000, gripMu: 0.9, carpetMu: 0.7 };

describe("preview stays out of the public menu and data", () => {
  test("the normal menu has no preview entry, and the preview entries say nothing about the piece", () => {
    expect(NAV_GROUPS.flatMap((g) => g.items).some((i) => i.to.startsWith("/preview"))).toBe(false);
    expect(JSON.stringify(PREVIEW_NAV_GROUP).toLowerCase()).not.toContain("ball");
  });

  test("an Intake Lab saved with the preview piece opens fine when locked, showing the first piece", () => {
    const state = { ...defaultLabState(), pieceId: PREVIEW_PIECE_ID };
    expect(JSON.stringify(state).toLowerCase()).not.toContain("practice");
    expect(activePiece(state).id).toBe("coral-2025");
    expect(activePiece(state, [previewGamePiece(ball)]).id).toBe(PREVIEW_PIECE_ID);
  });
});

describe("saved lab states", () => {
  test("the defaults pass their own checks and keep no piece name", () => {
    const slap = defaultSlapState(ball);
    const straight = defaultStraightState(ball);
    expect(slapSchema.safeParse(slap).success).toBe(true);
    expect(straightSchema.safeParse(straight).success).toBe(true);
    expect(JSON.stringify([slap, straight])).not.toContain("practice");
    expect(slapConfig(slap, ball).ball.gripMu).toBe(0.9);
    expect(slapConfig({ ...slap, tune: { ...slap.tune, gripMu: 0.5 } }, ball).ball.gripMu).toBe(0.5);
  });

  test("squeeze and spacing controls move the wheels to the value asked for", () => {
    const { pairs } = defaultStraightState(ball);
    const squeezed = withCompression(pairs, 3, 3.76, 0.8);
    expect(compressionIn(squeezed, 3, 3.76)).toBeCloseTo(0.8, 1);
    // the wide entrance pair stays wide
    expect(squeezed[0]).toEqual(pairs[0]!);
    expect(pairSpacingIn(withSpacing(pairs, 3))).toBe(3);
  });
});
