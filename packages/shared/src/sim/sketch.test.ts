import { describe, expect, test } from "bun:test";
import DxfParser from "dxf-parser";
import { DEFAULT_LIMITS, TEMPLATES, checkPose, drawBlock, drawConcept, newBlock, newConcept, rangeProblems, readSketch, shapeBounds, unionBounds, type Concept } from "./sketch";
import { layerName, sketchLayers, toDxf, toSvg } from "./sketch-export";

const empty = newConcept("c1", "A");
const pose = { id: "p", name: "p", values: {} as Record<string, number> };
const withBlocks = (...blocks: Concept["blocks"]): Concept => ({ ...empty, blocks });

describe("sketch geometry", () => {
  test("arm tip: pivot (0, 10), 20 in at 30° ends at (17.32, 20)", () => {
    const c = withBlocks(newBlock("arm", "a", { x: 0, y: 10, lengthIn: 20, minDeg: 0, maxDeg: 90 }));
    const d = drawBlock(c, c.blocks[0]!, { ...pose, values: { a: 30 } });
    const tip = d.solid[0]!;
    expect(tip.kind).toBe("poly");
    if (tip.kind !== "poly") return;
    expect((tip.pts[1]!.x + tip.pts[2]!.x) / 2).toBeCloseTo(17.3205, 3);
    expect((tip.pts[1]!.y + tip.pts[2]!.y) / 2).toBeCloseTo(20, 3);
  });

  test("arc bounds include the top of the sweep", () => {
    const b = shapeBounds({ kind: "arc", c: { x: 0, y: 0 }, r: 10, a0: 30, a1: 150 });
    expect(b.y1).toBeCloseTo(10, 9);
    expect(b.x0).toBeCloseTo(-8.660, 3);
  });

  test("a block on an elevator rides up with the carriage, and on an arm sits at its tip", () => {
    const c = withBlocks(
      newBlock("elevator", "e", { x: 0, y: 4, travelIn: 30, tiltDeg: 0 }),
      newBlock("arm", "a", { x: 0, y: 10, lengthIn: 10, minDeg: 0, maxDeg: 90, mount: "e" }),
      newBlock("piece", "p", { x: 0, y: 0, mount: "a" }),
    );
    const d = drawBlock(c, c.blocks[2]!, { ...pose, values: { e: 20, a: 90 } });
    const circle = d.solid[0]!;
    expect(circle.kind === "circle" && circle.c.y).toBeCloseTo(10 + 20 + 10, 9);
  });

  test("mounting loops do not hang", () => {
    const c = withBlocks(newBlock("arm", "a", { mount: "b" }), newBlock("arm", "b", { mount: "a" }));
    expect(() => drawConcept(c, pose)).not.toThrow();
  });

  test("height and extension rule checks", () => {
    const c = withBlocks(newBlock("box", "b", { name: "Tall", x: 0, y: 0, w: 4, h: 31 }), newBlock("box", "f", { name: "Nose", x: 27 / 2 + 13 - 2, y: 3, w: 4, h: 4 }));
    const r = checkPose(c, DEFAULT_LIMITS, pose, false);
    expect(r.heightIn).toBeCloseTo(31, 9);
    expect(r.frontIn).toBeCloseTo(13, 9);
    expect(r.problems.join(" ")).toContain("Tall is 31.0 in high");
    expect(r.problems.join(" ")).toContain("Nose reaches 13.0 in");
  });

  test("starting pose must be inside the frame; field elements are ignored", () => {
    const c = withBlocks(newBlock("box", "b", { x: 14, y: 3, w: 2, h: 2 }), newBlock("field", "f", { x: 60, y: 0, h: 80 }));
    expect(checkPose(c, DEFAULT_LIMITS, pose, true).problems.join(" ")).toContain("starting pose");
    expect(checkPose(c, DEFAULT_LIMITS, pose, false).problems).toEqual([]);
  });

  test("centre of gravity and tipping use the weight calculator", () => {
    // 55 lb frame at x 0, y 3.5 plus 55 lb at x 10, y 33.5: CG at (5, 18.5)
    const c = withBlocks(newBlock("box", "b", { x: 10, y: 31.5, w: 2, h: 4, weightLb: 55 }));
    const r = checkPose(c, { ...DEFAULT_LIMITS, maxHeightIn: 60 }, pose, false);
    expect(r.weight.cgXIn).toBeCloseTo(5, 9);
    expect(r.weight.cgZIn).toBeCloseTo(18.5, 9);
    // contact at ±(13.5 − 2.75) = ±10.75: forward tip when a/g = (10.75 − 5) / 18.5
    expect(r.weight.tipAccelG).toBeCloseTo(5.75 / 18.5, 9);
    expect(r.tipHint).toContain("Tippy");
  });

  test("range check finds a problem between the named poses", () => {
    const c = withBlocks(newBlock("arm", "a", { name: "Arm", x: 0, y: 15, lengthIn: 20, minDeg: 0, maxDeg: 180 }));
    expect(rangeProblems(c, DEFAULT_LIMITS).join(" ")).toContain("35.0 in high");
  });

  test("templates build and unreadable saved data falls back", () => {
    for (const t of TEMPLATES) {
      const c = t.build(empty);
      expect(readSketch([c], DEFAULT_LIMITS).concepts[0]).toEqual(c);
    }
    expect(readSketch("junk", 4).concepts).toHaveLength(1);
    expect(readSketch([{ id: "x", frame: { lengthIn: "nan" } }], {}).concepts[0]!.frame.lengthIn).toBe(27);
  });
});

describe("export", () => {
  const concept = TEMPLATES[0]!.build(empty);
  const score = concept.poses[2]!;
  const layers = sketchLayers(concept, DEFAULT_LIMITS, score, "side");

  test("DXF parses back with inches, the expected layers and 1:1 geometry", () => {
    const dxf = new DxfParser().parseSync(toDxf(layers))!;
    expect(dxf.header["$INSUNITS"]).toBe(1);
    const names = Object.keys((dxf.tables as { layer: { layers: Record<string, unknown> } }).layer.layers);
    for (const n of ["FRAME", "LIMITS", "ELEVATOR", "ARM", "INTAKE", "PIVOTS", "DIMENSIONS", "ARM_RANGE"]) expect(names).toContain(n);
    type E = { type: string; layer: string; vertices?: { x: number; y: number }[]; center?: { x: number; y: number }; radius?: number; position?: { x: number; y: number }; startPoint?: { x: number; y: number }; text?: string };
    const entities = dxf.entities as unknown as E[];
    const types = new Set(entities.map((e) => e.type));
    for (const t of ["LINE", "CIRCLE", "ARC", "POINT", "TEXT"]) expect(types.has(t)).toBe(true);
    // the max height rule line is exactly 30 in up
    expect(entities.some((e) => e.layer === "LIMITS" && e.type === "LINE" && e.vertices![0]!.y === 30 && e.vertices![1]!.y === 30)).toBe(true);
    // wheels: 4 in diameter at ±10.75
    const wheels = entities.filter((e) => e.layer === "FRAME" && e.type === "CIRCLE");
    expect(wheels.map((w) => w.radius)).toEqual([2, 2]);
    expect(Math.abs(wheels[0]!.center!.x)).toBeCloseTo(10.75, 5);
    // the arm pivot rides the carriage: 14 + 30 in
    const pivots = entities.filter((e) => e.layer === "PIVOTS" && e.type === "POINT");
    expect(pivots.some((p) => Math.abs(p.position!.y - 44) < 1e-4)).toBe(true);
    expect(entities.some((e) => e.type === "TEXT" && e.text === "frame 27")).toBe(true);
  });

  test("SVG is sized in inches and has one group per layer", () => {
    const svg = toSvg(layers, "A & B");
    const m = /width="([\d.]+)in" height="([\d.]+)in" viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg)!;
    expect(m[1]).toBe(m[3]!);
    expect(m[2]).toBe(m[4]!);
    expect(svg).toContain('<g id="ARM"');
    expect(svg).toContain("A &amp; B");
    expect(svg).not.toContain("NaN");
  });

  test("top view and layer names", () => {
    const top = sketchLayers(concept, DEFAULT_LIMITS, score, "top");
    const frame = unionBounds(top[0]!.shapes)!;
    expect(frame.x1).toBeCloseTo(13.5 + 3.25, 9);
    expect(toDxf(top)).not.toContain("NaN");
    expect(layerName("Arm #2 (left)")).toBe("ARM_2_LEFT");
  });
});

describe("templates out of the box", () => {
  test("every template breaks no 2026 rule line in its starting pose", () => {
    for (const t of TEMPLATES) {
      const c = t.build(newConcept("c1", "A"));
      expect({ id: t.id, problems: checkPose(c, DEFAULT_LIMITS, c.poses[0]!, true).problems }).toEqual({ id: t.id, problems: [] });
    }
  });
});
