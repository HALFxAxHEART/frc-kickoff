import { describe, expect, test } from "bun:test";
import { findPiece, PATH_EXAMPLES, pathLibraryPiece, pathPieceFrom, setupParamsSchema } from "@frckickoff/shared";
import { pathSchema } from "./state";

describe("roller path saves", () => {
  test("a design saved before the shared game pieces still loads", () => {
    const d = PATH_EXAMPLES[1]!.design();
    const { game: _game, lie: _lie, ...piece } = d.piece;
    expect(pathSchema.parse(JSON.parse(JSON.stringify({ ...d, piece }))).piece).toEqual(piece);
  });

  test("thin, tall and tapered pieces survive a save", () => {
    for (const [id, lie] of [["hatch-2019", "flat"], ["ball-2014", "ball"], ["cone-2023", "tip"]] as const) {
      const d = { ...PATH_EXAMPLES[0]!.design(), piece: pathPieceFrom(pathLibraryPiece(findPiece(id)!), lie) };
      expect(pathSchema.parse(JSON.parse(JSON.stringify(d))).piece).toEqual(d.piece);
      // and fits inside what a team-saved setup or share link may hold
      expect(setupParamsSchema.safeParse({ lab: JSON.parse(JSON.stringify(d)) }).success).toBe(true);
    }
  });
});
