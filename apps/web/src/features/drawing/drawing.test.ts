import { describe, expect, test } from "bun:test";
import { PDFDocument } from "pdf-lib";
import { boxesOverlap, layoutSheet, linearValue, textBox, type DrawingSpec, type Sheet } from "@frckickoff/shared";
import { defaultLabState, liftedLab, nextBarId } from "../intake-lab/labState";
import { defaultSlapState, slapConfig } from "../preview/slapState";
import { defaultStraightState, straightConfig } from "../preview/straightState";
import { rollerDrawing, slapDrawing, straightDrawing } from "./specs";
import { sheetToPdf } from "./pdf";

function eightRollers(): DrawingSpec {
  const s = defaultLabState();
  const bars = [...s.bars];
  while (bars.length < 8) bars.push({ ...bars[0]!, id: nextBarId(bars), xIn: 2 + bars.length * 0.7, yIn: 6 + (bars.length % 3) });
  return rollerDrawing({ ...s, bars });
}

const specs: [string, DrawingSpec][] = [
  ["rollers", rollerDrawing(defaultLabState())],
  ["rollers raised 3 in", rollerDrawing(liftedLab({ ...defaultLabState(), frameHeightIn: 4, bumpersMove: true }))],
  ["rollers, eight of them", eightRollers()],
  ["slap-down", slapDrawing(slapConfig(defaultSlapState()))],
  ["slap-down raised", slapDrawing(slapConfig({ ...defaultSlapState(), frameHeightIn: 3 }))],
  ["straightener", straightDrawing(straightConfig(defaultStraightState()))],
];

const words = (s: Sheet) => s.prims.flatMap((p) => (p.t === "text" ? [p] : []));

describe("the three labs' drawings", () => {
  for (const [name, spec] of specs) {
    for (const size of ["letter", "tabloid"] as const) {
      test(`${name} on ${size}: fits, no labels on top of each other, sizes true to scale`, () => {
        const sheet = layoutSheet(spec, size, "2026-01-02");
        expect(sheet.fits).toBe(true);
        const labels = words(sheet).filter((t) => t.role !== "sheet").map((t) => ({ t: t.text, b: textBox(t) }));
        expect(labels.flatMap((a, i) => labels.slice(i + 1).filter((b) => boxesOverlap(a.b, b.b)).map((b) => `${a.t} / ${b.t}`))).toEqual([]);
        for (const t of words(sheet)) {
          const b = textBox(t);
          expect(b.x0 > 20 && b.x1 < sheet.width - 20 && b.y0 > 20 && b.y1 < sheet.height - 20).toBe(true);
        }
        // every round part is where the model says, at the stated scale
        const circles = sheet.prims.flatMap((p) => (p.t === "circle" ? [p] : []));
        for (const shape of spec.geometry.flatMap((l) => l.shapes)) {
          if (shape.kind !== "circle") continue;
          const x = sheet.origin.x + shape.c.x * sheet.ptPerIn;
          const y = sheet.origin.y + shape.c.y * sheet.ptPerIn;
          expect(circles.some((c) => Math.hypot(c.x - x, c.y - y) < 1e-6 && Math.abs(c.r - shape.r * sheet.ptPerIn) < 1e-6)).toBe(true);
        }
        // every dimension is drawn, with its number, as long as the thing it measures
        for (const d of spec.dims) {
          if (d.kind !== "linear" || linearValue(d) < 0.005) continue;
          const value = linearValue(d);
          expect(words(sheet).map((w) => w.text)).toContain((d.label ?? "<>").replace("<>", value.toFixed(2)));
          expect(sheet.prims.some((p) => p.t === "line" && p.layer === "DIMENSIONS" && Math.abs(Math.hypot(p.x2 - p.x1, p.y2 - p.y1) - value * sheet.ptPerIn) < 0.01)).toBe(true);
        }
      });
    }
  }

  test("frame height, pivot and roller numbers follow the lift", () => {
    const up = slapDrawing(slapConfig({ ...defaultSlapState(), frameHeightIn: 3 }));
    const sheet = layoutSheet(up, "letter", "");
    const text = words(sheet).map((w) => w.text);
    expect(text).toContain("frame 3.00");
    expect(up.table!.rows.find((r) => r[0] === "F")!.slice(2, 5)).toEqual(["11.10", "9.60", "1.40"]);
    expect(up.table!.rows.at(-1)!.slice(2, 4)).toEqual(["-1.80", "16.90"]);
    expect(text).toContain("arm swing 150.0\xb0");
    // the kicker (r 0.7 at x 4.95) is short of the front roller: reach is 11.1 + 0.7 - 3.75
    expect(text).toContain("past bumper 8.05");
  });

  test("straightener: gaps and lane width are the real clear spaces", () => {
    const text = words(layoutSheet(straightDrawing(straightConfig(defaultStraightState())), "letter", "")).map((w) => w.text);
    // pairs at y = +-6.9 and +-4.75 with 3 in wheels
    for (const w of ["gap 10.80", "gap 6.50", "lane width 16.20", "funnel 30.0\xb0", "wheel dia 3.00"]) expect(text).toContain(w);
  });

  test("the PDF is one vector page of the chosen size", async () => {
    for (const [size, w, h] of [["letter", 792, 612], ["tabloid", 1224, 792]] as const) {
      const spec = specs[0]![1];
      const bytes = await sheetToPdf(layoutSheet(spec, size, "2026-01-02"), spec.title);
      const doc = await PDFDocument.load(bytes);
      expect(doc.getPageCount()).toBe(1);
      expect(doc.getPage(0).getSize()).toEqual({ width: w, height: h });
    }
  });
});
