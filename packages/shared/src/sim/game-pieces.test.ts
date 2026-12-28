import { describe, expect, test } from "bun:test";
import { GAME_PIECES, editPiece, findPiece, gamePieceSchema, pieceLies } from "./game-pieces";
import { boxOutline, outlineBoxContacts, outlineCircleContact, outlineExtent, outlineInertia, outlinePoints, outlineSegmentContacts, type Outline } from "./outline";
import { ellipseCircleContact } from "./ellipse";

const square = boxOutline(2, 1, 0.25);
describe("outline contacts", () => {
  test("box against a circle: face, corner, inside, turned", () => {
    expect(outlineCircleContact(square, { cx: 0, cy: 0, angle: 0 }, 3, 0, 1.2)).toMatchObject({ nx: -1 });
    expect(outlineCircleContact(square, { cx: 0, cy: 0, angle: 0 }, 3, 0, 1.2)!.depth).toBeCloseTo(0.2, 9);
    expect(outlineCircleContact(square, { cx: 0, cy: 0, angle: 0 }, 3, 0, 0.9)).toBeNull();
    const d = Math.hypot(3 - 1.75, 2 - 0.75) - 0.25;
    expect(outlineCircleContact(square, { cx: 0, cy: 0, angle: 0 }, 3, 2, d + 0.1)!.depth).toBeCloseTo(0.1, 9);
    expect(outlineCircleContact(square, { cx: 0, cy: 0, angle: 0 }, 1.9, 0, 0)!.depth).toBeCloseTo(0.1, 9);
    expect(outlineCircleContact(square, { cx: 5, cy: 5, angle: Math.PI / 2 }, 5, 7.5, 0.6)!.depth).toBeCloseTo(0.1, 9);
  });
  test("a many-sided polygon acts like the ellipse", () => {
    const e = { cx: 0.3, cy: -0.2, angle: 0.7, a: 3, b: 2 };
    const poly: Outline = { kind: "poly", corner: 0, pts: Array.from({ length: 720 }, (_, i) => ({ x: 3 * Math.cos((i * Math.PI) / 360), y: 2 * Math.sin((i * Math.PI) / 360) })) };
    for (const [x, y] of [[3, 2], [-2.5, 1], [0, 2.6], [1, -3]] as const) {
      const a = ellipseCircleContact(e, x, y, 1.4);
      const b = outlineCircleContact(poly, e, x, y, 1.4);
      expect(b === null).toBe(a === null);
      if (a && b) {
        expect(b.depth).toBeCloseTo(a.depth, 3);
        expect(b.nx * a.nx + b.ny * a.ny).toBeGreaterThan(0.9999);
      }
    }
  });
  test("a box resting on a floor touches at both corners", () => {
    const hits = outlineSegmentContacts(square, { cx: 0, cy: 0.95, angle: 0 }, { x: -9, y: 0 }, { x: 9, y: 0 }, 0, 1);
    expect(hits.length).toBe(2);
    for (const h of hits) expect(h.depth).toBeCloseTo(0.05, 9);
  });
  test("box against a bumper: from the front and from above", () => {
    const bumper = { x0: -4, x1: 0, y0: 2, y1: 7 };
    expect(outlineBoxContacts(square, { cx: 1.9, cy: 5, angle: 0 }, bumper)[0]).toMatchObject({ nx: 1, ny: 0 });
    expect(outlineBoxContacts(square, { cx: -2, cy: 7.9, angle: 0 }, bumper)[0]).toMatchObject({ nx: 0, ny: 1 });
    expect(outlineBoxContacts(square, { cx: 2.1, cy: 5, angle: 0 }, bumper)).toEqual([]);
  });
  test("inertia of a sharp rectangle", () => {
    expect(outlineInertia(boxOutline(2, 1))).toBeCloseTo((4 + 1) / 3, 6);
  });
});

describe("game pieces", () => {
  test("every piece is valid, has a unique id, and every pose matches its sizes", () => {
    expect(new Set(GAME_PIECES.map((p) => p.id)).size).toBe(GAME_PIECES.length);
    for (const p of GAME_PIECES) {
      gamePieceSchema.parse(p);
      const sizes = [p.lengthIn, p.widthIn, p.heightIn];
      for (const q of pieceLies(p)) for (const o of [q.side, q.top]) {
        const e = outlineExtent(o, 0);
        for (const v of [e.left + e.right, e.down + e.up]) expect(sizes.some((s) => Math.abs(s - v) < 1e-6)).toBe(true);
        const pts = outlinePoints(o);
        let area = 0;
        pts.forEach((a, i) => { const b = pts[(i + 1) % pts.length]!; area += a.x * b.y - b.x * a.y; });
        expect(area).toBeGreaterThan(0);
      }
    }
  });
  test("editing keeps a ball round and names it as your own", () => {
    const p = editPiece(findPiece("fuel-2026")!, { lengthIn: 8 });
    expect([p.lengthIn, p.widthIn, p.heightIn, p.id]).toEqual([8, 8, 8, "own"]);
    expect(editPiece(p, { kind: "box", heightIn: 4 })).toMatchObject({ kind: "box", lengthIn: 8, heightIn: 4 });
    expect(editPiece(findPiece("note-2024")!, { kind: "cone" }).bends).toBe(false);
  });
});
