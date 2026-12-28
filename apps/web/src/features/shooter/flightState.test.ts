import { describe, expect, test } from "bun:test";
import { GAME_PIECES, flyShot, pieceLies } from "@frckickoff/shared";
import { defaultFlightState, flightSchema, toShot } from "./flightState";

const oldPiece = { shape: "ring", diaIn: 14, lengthIn: 14, thickIn: 2, holeIn: 10, massLb: 0.52 };

describe("flight settings", () => {
  test("a copy saved before the shared piece list loads, kept shots too", () => {
    const { lie: _lie, compare: _compare, spread, seed, ...shot } = defaultFlightState();
    const old = { ...shot, pieceId: "ring", piece: oldPiece };
    const state = flightSchema.parse({ ...old, spread, seed, compare: [old] });
    expect([state.pieceId, state.piece.kind, state.piece.holeIn, state.piece.weightLb]).toEqual(["note-2024", "disc", 10, 0.52]);
    expect(state.compare[0]!.piece.id).toBe("note-2024");
    expect(toShot(state).input.piece).toMatchObject({ shape: "ring", diaIn: 14, thickIn: 2, holeIn: 10, massLb: 0.52 });
  });

  test("the new shape round trips, and every piece, lie and wheel layout flies", () => {
    for (const g of GAME_PIECES)
      for (const lie of pieceLies(g))
        for (const mode of ["hood", "two", "side", "tilted"] as const) {
          const d = defaultFlightState();
          const state = flightSchema.parse({ ...d, piece: g, pieceId: g.id, lie: lie.id, power: "wheels", wheels: { ...d.wheels, mode, motorRpm2: 4000 } });
          const r = flyShot(toShot(state).input, { frames: false });
          expect([r.apexIn, r.timeS, r.arrivalFps].every(Number.isFinite)).toBe(true);
        }
  });
});
