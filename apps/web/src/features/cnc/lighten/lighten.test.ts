import { describe, expect, test } from "bun:test";
import type { RibGraph } from "@frckickoff/shared";
import { commit, commitDrag, newHistory, redo, replace, undo, UNDO_LIMIT } from "./history";
import { addRib, deleteNode, deleteRib, moveNode, nearestOnSegment, nextId, nudgeNode, rectKeepOut, splitRib, addKeepOut } from "./layoutEdit";
import { platePatternSchema, vendorTubeFaces, VENDOR_TUBES, defaultTubeSpec, type Loop, type TextItem, type TubeFaceSpec } from "@frckickoff/shared";
import { PATTERNS, patternInfo } from "./patterns";
import { issuesForText, newText, withMode } from "./TextEditor";
import { findTextSpot, insideLoops } from "./textSpot";
import { copyFaceToAll, faceVisible, moveClamp, project, snapOddInch } from "./tubeEdit";

const g: RibGraph = {
  nodes: [{ id: "n1", at: [0, 0] }, { id: "n2", at: [4, 0] }, { id: "n3", at: [2, 3] }],
  ribs: [{ a: "n1", b: "n2" }, { a: "n2", b: "n3" }],
};

describe("undo stack", () => {
  test("commit, undo, redo, new edit clears redo", () => {
    let h = newHistory(1);
    h = commit(h, 2);
    h = commit(h, 3);
    expect(undo(undo(h)).present).toBe(1);
    expect(redo(undo(h)).present).toBe(3);
    expect(commit(undo(h), 9).future).toEqual([]);
    expect(undo(newHistory(5)).present).toBe(5);
  });
  test("keeps at least 20 steps (limit 100)", () => {
    let h = newHistory(0);
    for (let i = 1; i <= 150; i++) h = commit(h, i);
    expect(h.past.length).toBe(UNDO_LIMIT);
    let u = h;
    for (let i = 0; i < 30; i++) u = undo(u);
    expect(u.present).toBe(120);
  });
  test("a whole drag is one undo step", () => {
    let h = newHistory({ x: 0 });
    const start = h.present;
    for (let i = 1; i <= 50; i++) h = replace(h, { x: i });
    h = commitDrag(h, start, h.present);
    expect(h.past.length).toBe(1);
    expect(undo(h).present).toEqual({ x: 0 });
    expect(commitDrag(h, h.present, h.present).past.length).toBe(1);
  });
});

describe("rib graph edits", () => {
  test("move + nudge do not mutate the input", () => {
    const m = moveNode(g, "n1", [1.23456, 2]);
    expect(m.nodes[0]?.at).toEqual([1.235, 2]);
    expect(g.nodes[0]?.at).toEqual([0, 0]);
    expect(nudgeNode(g, "n2", 0.01, -0.1).nodes[1]?.at).toEqual([4.01, -0.1]);
    expect(nudgeNode(g, "zz", 1, 1)).toBe(g);
  });
  test("add rib: no duplicates, no self rib, no missing node", () => {
    expect(addRib(g, "n1", "n3").ribs.length).toBe(3);
    expect(addRib(g, "n2", "n1")).toBe(g);
    expect(addRib(g, "n1", "n1")).toBe(g);
    expect(addRib(g, "n1", "nope")).toBe(g);
  });
  test("delete rib / node", () => {
    expect(deleteRib(g, 0).ribs).toEqual([{ a: "n2", b: "n3" }]);
    expect(deleteRib(g, 9)).toBe(g);
    expect(deleteNode(g, "n2").ribs).toEqual([]);
  });
  test("split a rib puts a node on it and keeps the graph connected", () => {
    const r = splitRib(g, 0, [2, 0]);
    expect(r).not.toBeNull();
    const out = r!.graph;
    expect(out.nodes.length).toBe(4);
    expect(out.ribs.length).toBe(3);
    expect(out.ribs).toContainEqual({ a: "n1", b: r!.nodeId });
    expect(out.ribs).toContainEqual({ a: r!.nodeId, b: "n2" });
    expect(splitRib(g, 7, [0, 0])).toBeNull();
  });
  test("ids", () => {
    expect(nextId(["u1", "u7", "n9"], "u")).toBe("u8");
    expect(nextId([], "s")).toBe("s1");
  });
  test("nearest point on a segment", () => {
    const r = nearestOnSegment([0, 0], [4, 0], [1, 2]);
    expect(r.point).toEqual([1, 0]);
    expect(r.dist).toBe(2);
    expect(nearestOnSegment([0, 0], [4, 0], [9, 0]).t).toBe(1);
  });
  test("keep-outs: corners in any order, slivers refused", () => {
    expect(rectKeepOut([3, 3], [1, 0.5])).toEqual({ kind: "rect", min: [1, 0.5], max: [3, 3] });
    expect(rectKeepOut([1, 1], [1.02, 5])).toBeNull();
    expect(addKeepOut([], { kind: "rect", min: [0, 0], max: [1, 1] }).length).toBe(1);
  });
});

describe("tube helpers", () => {
  test("clamps snap to odd whole inches inside the tube", () => {
    expect(snapOddInch(10.2, 30)).toBe(11);
    expect(snapOddInch(12.4, 30)).toBe(13);
    expect(snapOddInch(-4, 30)).toBe(1);
    expect(snapOddInch(99, 30)).toBe(29);
    expect(snapOddInch(46.9, 47)).toBe(45);
  });
  test("moving a clamp keeps the list sorted and refuses two on one inch", () => {
    expect(moveClamp([5, 15, 25], 0, 20, 30)).toEqual([15, 21, 25]);
    expect(moveClamp([5, 15, 25], 0, 15, 30)).toEqual([5, 15, 25]);
  });
  test("copy to all faces keeps names", () => {
    const base = { pattern: { kind: "grid_holes" as const, diameter: 0.201, rows: 1, every: 1 }, startOffset: 1, endOffset: 2, edgeMargin: 0.25 };
    const faces = [{ ...base, face: "top" as const }, { ...base, face: "front" as const, startOffset: 3 }];
    const out = copyFaceToAll(faces, "top");
    expect(out.map((f) => f.face)).toEqual(["top", "front"]);
    expect(out[1]?.startOffset).toBe(1);
  });
  test("visibility after turning 90 degrees", () => {
    expect(faceVisible("top", 0)).toBe(true);
    expect(faceVisible("bottom", 0)).toBe(false);
    expect(faceVisible("front", 0)).toBe(false); // front is the Y=0 side, facing away from this camera
    expect(faceVisible("back", 0)).toBe(true);
    expect(faceVisible("front", 180)).toBe(true);
    expect(faceVisible("back", 180)).toBe(false);
  });
  test("projection: turning 360 deg returns to the start", () => {
    const a = project([3, 1, 1], 0, 5, 1);
    const b = project([3, 1, 1], 360, 5, 1);
    expect(b.x).toBeCloseTo(a.x, 9);
    expect(b.y).toBeCloseTo(a.y, 9);
  });
});

describe("phase 7 pickers and text", () => {
  test("every plate pattern is in the picker, chevrons are the slow one", () => {
    expect(PATTERNS.map((p) => p.id).sort()).toEqual([...platePatternSchema.options].sort());
    expect(PATTERNS.filter((p) => p.slow).map((p) => p.id)).toEqual(["chevrons"]);
    expect(patternInfo("alt_triangles").size.cell2Min).toBe(0);
  });
  test("every vendor preset fills four faces and lists what is unverified", () => {
    const spec = defaultTubeSpec("2x1", 30);
    for (const v of VENDOR_TUBES) {
      expect(vendorTubeFaces(v.id, spec).length).toBe(4);
      expect(v.measured || v.unverified.length > 0).toBe(true);
    }
  });
  test("mode switch lifts the height to the minimum", () => {
    const t = newText([1, 1], "engraved");
    expect(withMode(t, "through").height).toBeGreaterThanOrEqual(0.85);
    expect(withMode({ ...t, height: 2 }, "through").height).toBe(2);
  });
  test("issues are matched to their text by number", () => {
    const issues = [
      { code: "text_blocked", severity: "error" as const, message: 'text 2 ("AB"): outside', at: null },
      { code: "text_small", severity: "error" as const, message: 'text 1 ("X"): small', at: null },
    ];
    expect(issuesForText(issues, 1).map((i) => i.code)).toEqual(["text_blocked"]);
  });
  test("copy to all faces keeps each face's own text", () => {
    const t: TextItem = newText([5, 1], "through");
    const mk = (face: TubeFaceSpec["face"], texts?: TextItem[]): TubeFaceSpec => ({ face, pattern: { kind: "grid_holes", diameter: 0.201, rows: 1, every: 1 }, startOffset: 1, endOffset: 1, edgeMargin: 0.25, ...(texts ? { texts } : {}) });
    const out = copyFaceToAll([mk("top", [t]), mk("bottom")], "top");
    expect(out.find((f) => f.face === "bottom")?.texts).toBeUndefined();
    expect(out.find((f) => f.face === "top")?.texts).toEqual([t]);
  });
  test("text spot lands inside the allowed area and avoids existing text", () => {
    const sq = (x0: number, y0: number, x1: number, y1: number): Loop => ({
      segments: [
        { kind: "line", a: [x0, y0], b: [x1, y0] }, { kind: "line", a: [x1, y0], b: [x1, y1] },
        { kind: "line", a: [x1, y1], b: [x0, y1] }, { kind: "line", a: [x0, y1], b: [x0, y0] },
      ],
      bbox: [x0, y0, x1, y1],
    } as unknown as Loop);
    const allowed = [sq(0, 0, 10, 4)];
    const item = newText([0, 0], "engraved");
    const a = findTextSpot(item, allowed, [], [5, 2]);
    expect(a).not.toBeNull();
    expect(insideLoops(a!, [[[0, 0], [10, 0], [10, 4], [0, 4]]])).toBe(true);
    const b = findTextSpot(item, allowed, [{ ...item, at: a! }], [5, 2]);
    expect(b).not.toBeNull();
    expect(Math.abs(b![0] - a![0]) > 1 || Math.abs(b![1] - a![1]) > 0.5).toBe(true);
    expect(findTextSpot(item, [sq(0, 0, 0.5, 0.5)], [], [0, 0])).toBeNull();
  });
});
