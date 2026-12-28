import { describe, expect, test } from "bun:test";
import { FLIGHT_GOALS, GAME_PIECES, flyShot, pieceLies } from "@frckickoff/shared";
import { defaultFlightState, flightSchema, gamePatch, goalPatch, toShot } from "./flightState";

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

  test("every game button sets up a shot that scores and that saves and loads", () => {
    for (const preset of FLIGHT_GOALS) {
      const state = flightSchema.parse(JSON.parse(JSON.stringify({ ...defaultFlightState(), ...gamePatch(preset) })));
      expect(state.goal).toEqual(preset.goal);
      expect([preset.id, ["inner", "outer"].includes(flyShot(toShot(state).input).result)]).toEqual([preset.id, true]);
    }
  });

  test("another piece keeps its shot when the goal changes", () => {
    const hub = FLIGHT_GOALS.find((g) => g.id === "2026")!;
    expect(goalPatch(hub, "football").speedFps).toBeUndefined();
    expect(goalPatch(hub, "fuel-2026").speedFps).toBe(hub.start.speedFps);
  });

  test("settings saved before the air switch and the error sliders get the defaults", () => {
    const { air: _air, errAngleDeg: _a, errSpeedFps: _s, ...old } = defaultFlightState();
    const state = flightSchema.parse(old);
    expect([state.air, state.errAngleDeg, state.errSpeedFps]).toEqual([true, 1, 0.5]);
    expect(toShot(state).input.noAir).toBe(false);
  });
});
