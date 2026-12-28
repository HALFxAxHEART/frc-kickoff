import { describe, expect, test } from "bun:test";
import DxfParser from "dxf-parser";
import { boxesOverlap, drawingDxf, layoutSheet, linearValue, spread, textBox, textWidth, type DrawingSpec, type Prim, type Sheet } from "./drawing";

const spec: DrawingSpec = {
  title: "Test part",
  fileName: "test",
  view: "Side view",
  geometry: [
    {
      name: "ROLLERS",
      color: 3,
      stroke: "#000",
      points: [],
      shapes: [
        { kind: "circle", c: { x: 10, y: 5 }, r: 1 },
        { kind: "circle", c: { x: -2, y: 12.5 }, r: 0.75 },
        { kind: "line", a: { x: 0, y: 0 }, b: { x: 20, y: 0 } },
        { kind: "arc", c: { x: 0, y: 0 }, r: 4, a0: 0, a1: 90 },
      ],
      texts: [{ at: { x: 10, y: 5 }, text: "B1" }],
    },
  ],
  dims: [
    { kind: "ordinate", at: { x: 10, y: 5 }, axis: "x" },
    { kind: "ordinate", at: { x: -2, y: 12.5 }, axis: "x" },
    { kind: "ordinate", at: { x: 10, y: 5 }, axis: "y" },
    { kind: "linear", a: { x: -2, y: 12.5 }, b: { x: 10, y: 5 }, axis: "aligned", offset: 2 },
    { kind: "linear", a: { x: 0, y: 0 }, b: { x: 10, y: 5 }, axis: "x", offset: -3, label: "reach <>" },
    { kind: "angle", center: { x: 0, y: 0 }, fromDeg: 0, toDeg: 30, r: 6 },
  ],
  table: { heading: "Rollers", columns: ["id", "x"], rows: [["B1", "10.00"]] },
  notes: ["A note"],
};

const texts = (s: Sheet) => s.prims.flatMap((p) => (p.t === "text" ? [p] : []));
const lengths = (s: Sheet, layer: string) => s.prims.flatMap((p) => (p.t === "line" && p.layer === layer ? [Math.hypot(p.x2 - p.x1, p.y2 - p.y1)] : []));

describe("sheet layout", () => {
  const sheet = layoutSheet(spec, "letter", "2026-01-02");

  test("uses a standard scale and draws geometry exactly at it", () => {
    expect([1, 2, 3, 4, 5, 6, 8, 10]).toContain(sheet.scale);
    expect(sheet.ptPerIn).toBeCloseTo(72 / sheet.scale, 12);
    expect(sheet.fits).toBe(true);
    const c = sheet.prims.find((p): p is Extract<Prim, { t: "circle" }> => p.t === "circle")!;
    expect(c.x).toBeCloseTo(sheet.origin.x + 10 * sheet.ptPerIn, 9);
    expect(c.y).toBeCloseTo(sheet.origin.y + 5 * sheet.ptPerIn, 9);
    expect(c.r).toBeCloseTo(sheet.ptPerIn, 9);
    expect(texts(sheet).some((t) => t.text === `Scale 1:${sheet.scale}`)).toBe(true);
    for (const needed of ["Units: inches", "Date: 2026-01-02", "5090 TorqueNados", "Concept, check before cutting"]) expect(texts(sheet).some((t) => t.text === needed)).toBe(true);
  });

  test("dimension numbers are the distances they span, and the line is that long", () => {
    const aligned = Math.hypot(12, 7.5);
    expect(linearValue(spec.dims[3] as Extract<DrawingSpec["dims"][number], { kind: "linear" }>)).toBeCloseTo(aligned, 12);
    const words = texts(sheet).filter((t) => t.role === "dim").map((t) => t.text);
    for (const w of [aligned.toFixed(2), "reach 10.00", "10.00", "-2.00", "5.00", "0", "30.0\xb0"]) expect(words).toContain(w);
    for (const value of [aligned, 10]) expect(lengths(sheet, "DIMENSIONS").some((l) => Math.abs(l - value * sheet.ptPerIn) < 0.01)).toBe(true);
  });

  test("centre marks on every circle, and everything stays on the page", () => {
    expect(lengths(sheet, "CENTERMARKS").length).toBe(4);
    for (const t of texts(sheet)) {
      const b = textBox(t);
      expect(b.x0).toBeGreaterThan(20);
      expect(b.x1).toBeLessThan(sheet.width - 20);
      expect(b.y0).toBeGreaterThan(20);
      expect(b.y1).toBeLessThan(sheet.height - 20);
    }
  });

  test("11 x 17 allows the same or a bigger drawing", () => {
    expect(layoutSheet(spec, "tabloid", "").scale).toBeLessThanOrEqual(sheet.scale);
  });

  test("letters Helvetica cannot write are replaced, not crashed on", () => {
    const odd = layoutSheet({ ...spec, title: "A \u2192 B \u03b8", notes: ["\u2264 1"] }, "letter", "");
    expect(texts(odd).some((t) => t.text === "A ? B ?")).toBe(true);
    expect(textWidth("10.00", 10)).toBeCloseTo((556 * 4 + 278) / 100, 9);
  });

  test("labels closer than their own height are spread apart around where they wanted to be", () => {
    expect(spread([0, 0, 0], 10)).toEqual([-10, 0, 10]);
    expect(spread([50, 0], 10)).toEqual([50, 0]);
  });
});

describe("no two labels land on each other", () => {
  test("eight rollers packed into a few inches", () => {
    const spots = Array.from({ length: 8 }, (_, i) => ({ x: 3 + (i % 4) * 0.4, y: 6 + Math.floor(i / 4) * 0.4 + i * 0.05 }));
    const crowded: DrawingSpec = {
      ...spec,
      geometry: [{ ...spec.geometry[0]!, shapes: spots.map((c) => ({ kind: "circle" as const, c, r: 1 })), texts: spots.map((c, i) => ({ at: c, text: `B${i + 1}` })) }],
      dims: [
        ...spots.flatMap((at) => [{ kind: "ordinate" as const, at, axis: "x" as const }, { kind: "ordinate" as const, at, axis: "y" as const }]),
        ...spots.slice(1).map((b, i) => ({ kind: "linear" as const, a: spots[i]!, b, axis: "x" as const, offset: 1 })),
        ...spots.slice(1).map((b) => ({ kind: "linear" as const, a: spots[0]!, b, axis: "aligned" as const, offset: 0.5 })),
      ],
    };
    for (const size of ["letter", "tabloid"] as const) {
      const sheet = layoutSheet(crowded, size, "");
      const boxes = texts(sheet).filter((t) => t.role !== "sheet").map((t) => ({ t: t.text, b: textBox(t) }));
      const clashes = boxes.flatMap((a, i) => boxes.slice(i + 1).filter((b) => boxesOverlap(a.b, b.b)).map((b) => `${a.t} / ${b.t}`));
      expect(clashes).toEqual([]);
    }
  });
});

describe("DXF", () => {
  const parse = (text: string) => new DxfParser().parseSync(text)!;
  interface Entity {
    type: string;
    layer: string;
    center?: { x: number; y: number };
    radius?: number;
    text?: string;
  }
  const entities = (text: string) => parse(text).entities as unknown as Entity[];

  test("full size in inches: true circles, arcs and lines at model positions", () => {
    const all = entities(drawingDxf(spec, false));
    const circles = all.filter((e) => e.type === "CIRCLE");
    expect(circles.map((e) => [e.layer, e.center!.x, e.center!.y, e.radius])).toEqual([
      ["ROLLERS", 10, 5, 1],
      ["ROLLERS", -2, 12.5, 0.75],
    ]);
    expect(all.some((e) => e.type === "ARC" && e.layer === "ROLLERS" && e.radius === 4)).toBe(true);
    for (const layer of ["DIMENSIONS", "LABELS", "CENTERMARKS"]) expect(all.some((e) => e.layer === layer)).toBe(true);
    expect(all.some((e) => e.layer === "DIMENSIONS" && e.text === "reach 10.00")).toBe(true);
    expect(drawingDxf(spec, false)).toContain("$INSUNITS\n70\n1");
  });

  test("geometry only leaves out every label and dimension", () => {
    const all = entities(drawingDxf(spec, true));
    expect(new Set(all.map((e) => e.layer))).toEqual(new Set(["ROLLERS"]));
    expect(all.some((e) => e.type === "TEXT")).toBe(false);
    expect(all.length).toBe(4);
  });
});
