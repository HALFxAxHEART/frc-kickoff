import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { buildRequestSchema, jobOriginSchema, PLUG_MIN_TUBE_LENGTH, LEGACY_VENDOR_LABELS, LIGHTEN_MIN, TEXT_CLEAR_DEFAULT, TEXT_DEFAULTS, textItemSchema, tubeSpecSchema } from "./contract";
import type { TextItem, TubeSpec } from "./contract";
import { autoLayout, buildPlatePockets, defaultPlateParams } from "./index";
import { FONT_IDS, FONTS } from "./fonts";
import type { FontId } from "./fonts";
import { PLUG_HOLE_FROM_END, PLUG_PARTS, PLUG_SLEEVES, PLUG_WALL_HOLE, plugBoltYs, plugFor } from "./plugData";
import plugHoles from "./plugHoles.json";
import { brandFontIsReal, buildText, clearBrandFont, setBrandFont, TEXT_MIN_HEIGHTS, textDefaultHeight, textMinHeight, textPolys, textRuleMin, thinnestCounterStroke } from "./text";
import { mkPlate } from "./testPlates";
import { planTexts, textClearZone, tubeTextItem } from "./textPlace";
import { buildTube, defaultTubeSpec } from "./tube";
import { tubeBuildRequest } from "./build";
import { vendorFitProblem, vendorTube, vendorTubeFaces, VENDOR_TUBES } from "./vendorTubes";
import { disc, intersect, loopPoly, netArea, offset } from "./geo";
import type { Poly } from "./geo";
import { MACHINE } from "../machine";

const errors = (r: { issues: { severity: string; code: string }[] }): string[] => r.issues.filter((i) => i.severity === "error").map((i) => i.code);
const item = (over: Partial<TextItem> = {}): TextItem => ({ text: "5090", mode: "through", height: 1, at: [10, 1], angleDeg: 0, depth: 0.02, ...over });
const fontDir = join(import.meta.dir, "fonts");
setDefaultTimeout(120_000);
/** area of overlap, sq in (polygon clipping and arc tessellation differ by about 1e-6) */
const overlap = (a: Poly[], b: Poly[]): number => Math.abs(netArea(intersect(a, b)));

describe("phase 8: fonts", () => {
  test("the eight fonts of the brief are vendored with their licence text, all SIL OFL 1.1", () => {
    const files: Record<string, string> = {
      allerta_stencil: "AllertaStencil-Regular", saira_stencil_one: "SairaStencilOne-Regular", big_shoulders_stencil: "BigShouldersStencil-Bold", russo_one: "RussoOne-Regular",
      black_ops_one: "BlackOpsOne-Regular", oswald_bold: "Oswald-Bold", bebas_neue: "BebasNeue-Regular", brand: "Cinzel-Black",
    };
    for (const [id, base] of Object.entries(files)) {
      expect(FONT_IDS).toContain(id as FontId);
      expect(existsSync(join(fontDir, `${base}.ttf`))).toBe(true);
      const lic = readFileSync(join(fontDir, `${base}-OFL.txt`), "utf8");
      expect(lic).toContain("SIL OPEN FONT LICENSE Version 1.1");
      expect(lic).toContain("Copyright");
    }
    expect(FONT_IDS.length).toBe(9); // those eight + Passion One
  });

  test("the stencil fonts are flagged best for cut-through, the others are not", () => {
    expect(FONT_IDS.filter((id) => FONTS[id].stencil).sort()).toEqual(["allerta_stencil", "big_shoulders_stencil", "saira_stencil_one"]);
    expect(FONTS.brand.label).toBe("5090 brand (lookalike)");
  });

  test("the font id is checked, and the character whitelist still refuses anything else", () => {
    expect(textItemSchema.safeParse({ ...item(), font: "bebas_neue" }).success).toBe(true);
    expect(textItemSchema.safeParse({ ...item(), font: "comic_sans" }).success).toBe(false);
    expect(textItemSchema.safeParse({ ...item(), text: "A<B>" }).success).toBe(false);
    expect(textItemSchema.safeParse({ ...item(), text: "x".repeat(33) }).success).toBe(false);
    expect(textItemSchema.safeParse({ ...item(), clearMargin: 1.5 }).success).toBe(false);
    expect(textItemSchema.safeParse({ ...item(), clearMargin: -0.1 }).success).toBe(false);
  });

  test("each font draws different letters", () => {
    const sizes = new Set(FONT_IDS.map((id) => JSON.stringify(textPolys({ text: "R5", height: 1, at: [0, 0], angleDeg: 0, font: id }).map((p) => p.length))));
    expect(sizes.size).toBe(FONT_IDS.length);
  });

  const GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789".split("");
  const WORDS = ["FRC 254", "TEAM 1234", "ROBOT", "WXYZ 0689", "QUICK BROWN FOX"];
  for (const id of FONT_IDS) {
    for (const mode of ["engraved", "through"] as const) {
      test(`${id} ${mode}: every letter, digit and sample word builds clean at its measured minimum ${TEXT_MIN_HEIGHTS[id][mode]} in, and fails below it`, () => {
        const min = textMinHeight(id, mode);
        for (const t of [...GLYPHS, ...WORDS]) {
          expect(buildText(item({ text: t, mode, height: min, font: id })).problems.map((p) => `${t}:${p.code}`)).toEqual([]);
        }
        // the refusal below the minimum names the number
        const below = buildText(item({ mode, height: min - 0.1, font: id }));
        expect(below.problems[0]?.code).toBe("text_small");
        expect(below.problems[0]?.message).toContain(`${min}`);
        // and the number is not too cautious: with the table's floor lifted, something really fails at three quarters of it
        const saved = TEXT_MIN_HEIGHTS[id][mode];
        TEXT_MIN_HEIGHTS[id][mode] = 0.25;
        try {
          const lower = [...GLYPHS, ...WORDS].filter((t) => buildText(item({ text: t, mode, height: min * 0.75, font: id })).problems.length > 0);
          expect(lower.length).toBeGreaterThan(0);
        } finally {
          TEXT_MIN_HEIGHTS[id][mode] = saved;
        }
      });
    }
  }

  test("through mode keeps bridging whatever the font: no island drops out, every web is a rib", () => {
    for (const id of FONT_IDS) {
      const b = buildText(item({ text: "BO8A", mode: "through", height: textMinHeight(id, "through") + 0.1, font: id }));
      expect(b.problems).toEqual([]);
      expect(b.pieces.every((p) => p.islands.length === 0)).toBe(true);
      expect(b.web === null || b.web >= LIGHTEN_MIN.rib - 0.001).toBe(true);
    }
  });

  test("the minimums rank as expected: Passion One is the smallest, stencils and serif faces are the biggest", () => {
    const m = TEXT_MIN_HEIGHTS;
    for (const id of FONT_IDS) if (id !== "passion_one") expect(m[id].engraved).toBeGreaterThan(m.passion_one.engraved);
    expect(m.big_shoulders_stencil.through).toBeGreaterThan(m.saira_stencil_one.through);
  });
});

describe("phase 8: the 5090 brand font from the data volume (setBrandFont)", () => {
  const bytes = (name: string): Uint8Array => new Uint8Array(readFileSync(join(fontDir, name)));
  test("a good font replaces the lookalike for the brand entry only, and clearing goes back", () => {
    const before = textPolys({ text: "5090", height: 1, at: [0, 0], angleDeg: 0, font: "brand" });
    const other = textPolys({ text: "5090", height: 1, at: [0, 0], angleDeg: 0, font: "russo_one" });
    expect(setBrandFont(bytes("RussoOne-Regular.ttf"))).toEqual({ ok: true });
    expect(brandFontIsReal()).toBe(true);
    const after = textPolys({ text: "5090", height: 1, at: [0, 0], angleDeg: 0, font: "brand" });
    expect(JSON.stringify(after)).toBe(JSON.stringify(other));
    expect(JSON.stringify(after)).not.toBe(JSON.stringify(before));
    // the preview cache must not serve the lookalike's outline now
    expect(buildText(item({ font: "brand", height: 6 })).pieces.length).toBeGreaterThan(0);
    clearBrandFont();
    expect(brandFontIsReal()).toBe(false);
    expect(JSON.stringify(textPolys({ text: "5090", height: 1, at: [0, 0], angleDeg: 0, font: "brand" }))).toBe(JSON.stringify(before));
  });

  test("a bad file is refused with a reason, never throws, and the lookalike stays", () => {
    const garbage = new Uint8Array(5000).map((_, i) => (i * 31) % 251);
    const truncated = bytes("RussoOne-Regular.ttf").slice(0, 3000);
    const huge = new Uint8Array(4 * 1024 * 1024 + 1);
    for (const bad of [garbage, truncated, huge, new Uint8Array(0), new Uint8Array(10)]) {
      const r = setBrandFont(bad);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.length).toBeGreaterThan(0);
      expect(brandFontIsReal()).toBe(false);
    }
    // text still builds with the lookalike
    expect(buildText(item({ font: "brand", height: 6 })).problems).toEqual([]);
  });
});

describe("phase 8: vendors", () => {
  test("exactly two vendors: WCP punched grid and SWYFT Grid + Bearing (2x1 only, 0.125 or 0.0625 wall)", () => {
    expect(VENDOR_TUBES.map((v) => v.id)).toEqual(["wcp_punched", "swyft_grid_bearing"]);
    const swyft = vendorTube("swyft_grid_bearing");
    expect(swyft.sizes).toEqual([{ width: 2, height: 1 }]);
    expect(swyft.walls).toEqual([0.125, 0.0625]);
    expect(swyft.faces.wide.kind).toBe("bore_grid");
    expect(vendorTube("wcp_punched").faces.wide).toEqual({ kind: "grid_holes", diameter: 0.201, rows: 3, every: 1 });
  });

  test("the UNVERIFIED flags stay: nothing is measured, and the bearing spacing, rows and end offset are named", () => {
    for (const v of VENDOR_TUBES) {
      expect(v.measured).toBe(false);
      expect(v.unverified.length).toBeGreaterThan(0);
      expect(v.known.length).toBeGreaterThan(0);
    }
    const text = vendorTube("swyft_grid_bearing").unverified.join(" ");
    expect(text).toContain("bearing hole spacing");
    expect(text).toContain("rows");
    expect(text).toContain("distance of the first feature from the tube end");
  });

  test("choosing a vendor fills every face and builds without errors", () => {
    for (const v of VENDOR_TUBES) {
      const base = defaultTubeSpec("2x1", 30);
      const spec: TubeSpec = { ...base, faces: vendorTubeFaces(v.id, base), vendorPreset: v.id };
      expect(spec.faces.map((f) => f.face)).toEqual(["top", "front", "bottom", "back"]);
      expect(vendorFitProblem(v.id, spec)).toBeNull();
      const res = buildTube(spec);
      expect(errors(res)).toEqual([]);
      expect(res.faces.length).toBe(4);
    }
    const sw = vendorTubeFaces("swyft_grid_bearing", defaultTubeSpec("2x1", 30));
    expect(sw.find((f) => f.face === "top")!.pattern.kind).toBe("bore_grid");
    expect(sw.find((f) => f.face === "front")!.pattern.kind).toBe("grid_holes");
  });

  test("SWYFT refuses anything but 2x1 and the two walls", () => {
    const base = defaultTubeSpec("2x1", 30);
    const mk = (over: Partial<TubeSpec>): TubeSpec => ({ ...base, ...over, faces: vendorTubeFaces("swyft_grid_bearing", base), vendorPreset: "swyft_grid_bearing" });
    expect(errors(buildTube(mk({ wall: 0.0625 })))).toEqual([]);
    expect(errors(buildTube(mk({ wall: 0.09375 })))).toContain("vendor_size");
    const one = defaultTubeSpec("1x1", 30);
    expect(errors(buildTube({ ...one, faces: vendorTubeFaces("swyft_grid_bearing", one), vendorPreset: "swyft_grid_bearing" }))).toContain("vendor_size");
    // WCP has no such limit
    expect(errors(buildTube({ ...one, faces: vendorTubeFaces("wcp_punched", one), vendorPreset: "wcp_punched" }))).toEqual([]);
  });

  test("new input is strict: an unknown or retired vendor id is an error, not silently dropped", () => {
    for (const id of ["rev_maxtube", "swyft_grid", "andymark_predrilled", "nonsense"]) {
      expect(tubeSpecSchema.safeParse({ ...defaultTubeSpec("2x1", 30), vendorPreset: id }).success).toBe(false);
    }
    expect(tubeSpecSchema.parse({ ...defaultTubeSpec("2x1", 30), vendorPreset: "wcp_punched" }).vendorPreset).toBe("wcp_punched");
    expect(tubeSpecSchema.parse(defaultTubeSpec("2x1", 30)).vendorPreset).toBeUndefined();
  });
  test("a STORED job with a retired vendor id still loads: the id moves to legacyVendor (spec sheet keeps the UNVERIFIED lines)", () => {
    const stored = (id: string) => ({ kind: "tube", spec: { ...defaultTubeSpec("2x1", 30), vendorPreset: id }, stats: {}, flipOrder: [] });
    for (const id of ["swyft_grid", "rev_maxtube", "andymark_predrilled"]) {
      const o = jobOriginSchema.parse(stored(id));
      if (o.kind !== "tube") throw new Error("tube expected");
      expect(o.legacyVendor).toBe(id as never);
      expect(o.spec.vendorPreset).toBeUndefined();
      expect(LEGACY_VENDOR_LABELS[o.legacyVendor!]).toContain("retired preset");
    }
    const current = jobOriginSchema.parse(stored("swyft_grid_bearing"));
    expect(current.kind === "tube" && current.spec.vendorPreset).toBe("swyft_grid_bearing");
    expect(jobOriginSchema.safeParse(stored("nonsense")).success).toBe(false); // unknown ids are still refused on read
  });
});

describe("phase 8 fix: default text height meets the 5090 rib rule", () => {
  const GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789".split("");
  test("the default height is max(cuts-from, ruleMin) rounded up to 0.05, per font and mode", () => {
    for (const id of FONT_IDS) {
      for (const mode of ["engraved", "through"] as const) {
        const d = textDefaultHeight(id, mode);
        expect(d).toBeGreaterThanOrEqual(Math.max(textMinHeight(id, mode), textRuleMin(id, mode)) - 1e-9);
        expect(d - Math.max(textMinHeight(id, mode), textRuleMin(id, mode))).toBeLessThan(0.05 + 1e-9);
        expect(Math.abs(d / 0.05 - Math.round(d / 0.05))).toBeLessThan(1e-6);
      }
    }
    expect(textDefaultHeight("passion_one", "engraved")).toBe(0.75);
    expect(textDefaultHeight("passion_one", "through")).toBe(0.85);
  });
  test("at the default height every glyph builds clean and its thinnest stroke is at least 0.14 in; ruleMin is not padded", () => {
    for (const id of ["passion_one", "russo_one", "oswald_bold", "bebas_neue"] as FontId[]) {
      const h = textDefaultHeight(id, "engraved");
      for (const g of GLYPHS) {
        const b = buildText({ text: g, mode: "engraved", height: h, at: [15, 1], angleDeg: 0, depth: 0.02, font: id });
        expect(b.problems).toEqual([]);
        const s = thinnestCounterStroke(b);
        if (s !== null) expect(s).toBeGreaterThanOrEqual(LIGHTEN_MIN.rib - 1e-6);
      }
      // ruleMin is the first height that passes: a tenth of an inch lower some letter is thinner than the rule (only where ruleMin > cuts-from)
      if (textRuleMin(id, "engraved") > textMinHeight(id, "engraved") + 0.1) {
        const low = textRuleMin(id, "engraved") - 0.1;
        const strokes = GLYPHS.map((g) => thinnestCounterStroke(buildText({ text: g, mode: "engraved", height: low, at: [15, 1], angleDeg: 0, depth: 0.02, font: id }))).filter((x): x is number => x !== null);
        expect(Math.min(...strokes)).toBeLessThan(LIGHTEN_MIN.rib);
      }
    }
  });
  test("the old 0.6 in default was too thin: 5090 in Passion One has a 0.09 in stroke there", () => {
    const b = buildText({ text: "5090", mode: "engraved", height: 0.6, at: [15, 1], angleDeg: 0, depth: 0.02, font: "passion_one" });
    expect(thinnestCounterStroke(b)!).toBeLessThan(LIGHTEN_MIN.rib);
  });
  test("the default text fits a 2 in tube face along the tube; across it does not for 4 characters (any font), 2 characters do", () => {
    const place = (text: string, orientation: "along" | "across") => {
      const base = defaultTubeSpec("2x1", 30);
      const t: TextItem = { text, mode: "engraved", height: textDefaultHeight("passion_one", "engraved"), at: [15, 1], angleDeg: 0, depth: 0.02, font: "passion_one", orientation };
      return buildTube({ ...base, faces: base.faces.filter((f) => f.face === "top").map((f) => ({ ...f, texts: [t] })) }).issues.filter((i) => i.severity === "error").map((i) => i.code);
    };
    expect(place("5090", "along")).toEqual([]);
    expect(place("5090", "across")).toContain("text_blocked");
    expect(place("50", "across")).toEqual([]);
  });
  test("TEXT_DEFAULTS has no dead height any more", () => {
    expect("height" in TEXT_DEFAULTS).toBe(false);
  });
});

describe("phase 8 fix: plug holes need a tube of at least 3 in", () => {
  // the clamp rules need their own room, so only a refusal (not acceptance) is checked at 2.5 in; the plug message is among the issues
  const withPlugs = (length: number, plugs: TubeSpec["plugs"]) => tubeSpecSchema.safeParse({ ...defaultTubeSpec("1x1", 12), length, ...(length < 12 ? { clampX: [1, 3] } : {}), plugs });
  const messages = (r: ReturnType<typeof withPlugs>) => (r.success ? "" : r.error.issues.map((i) => i.message).join(" | "));
  test("refused with a clear message when a plug end is on, accepted from 3 in, and fine with plugs off", () => {
    const on = { start: { on: true, faces: ["top"], bolts: 1 } };
    expect(messages(withPlugs(2.5, on as TubeSpec["plugs"]))).toContain("With plug holes on, the tube must be at least 3 in long");
    expect(messages(withPlugs(2.5, { end: { on: true, faces: ["top"], bolts: 1 } } as TubeSpec["plugs"]))).toContain("at least 3 in long");
    expect(messages(withPlugs(2.5, { start: { on: false, faces: ["top"], bolts: 1 } } as TubeSpec["plugs"]))).not.toContain("plug holes on");
    expect(messages(withPlugs(2.5, undefined))).not.toContain("plug holes on");
    expect(withPlugs(12, on as TubeSpec["plugs"]).success).toBe(true);
    expect(PLUG_MIN_TUBE_LENGTH).toBe(3);
  });
});

describe("phase 8: tube plug holes", () => {
  test("the data file matches the plug STEP measurements (spot values) and every part names its source", () => {
    expect(plugHoles.parts.length).toBe(11);
    for (const p of plugHoles.parts) {
      expect(p.source).toMatch(/^frc-parts-library\/vendor\/wcp\/tube-plugs\/WCP-\d{4}\.step$/);
      expect(p.holeFromOuterFace).toBe(PLUG_HOLE_FROM_END);
    }
    const p2x1 = PLUG_PARTS.find((p) => p.part === "WCP-0374")!;
    expect(p2x1.tube).toEqual({ width: 2, height: 1 });
    expect(p2x1.wideFace).toEqual([-0.5, 0, 0.5]);
    expect(p2x1.narrowFace).toEqual([0]);
    expect(PLUG_PARTS.find((p) => p.part === "WCP-0375")!.wideFace).toEqual([-0.25, 0.25]);
    expect(PLUG_PARTS.find((p) => p.part === "WCP-2064")!.wideFace).toEqual([0]);
    expect(PLUG_SLEEVES).toEqual(["WCP-0377", "WCP-0378", "WCP-0379", "WCP-0380", "WCP-0381", "WCP-0382", "WCP-0383"]);
    for (const s of plugHoles.sleeves) expect(s.holes).toBe(0);
    expect(PLUG_WALL_HOLE).toBe(0.201);
  });

  test("bolt positions: 1 bolt = the centre hole, 2 = the outer two, a face with one hole gets one", () => {
    const p = plugFor(2, 1, 0.125)!;
    expect(plugBoltYs(p, "top", 1)).toEqual([1]);
    expect(plugBoltYs(p, "top", 2)).toEqual([0.5, 1.5]);
    expect(plugBoltYs(p, "front", 2)).toEqual([0.5]);
    expect(plugFor(3, 3)).toBeNull();
    expect(plugFor(2, 2, 0.093)!.part).toBe("WCP-2108");
  });

  const plugSpec = (plugs: TubeSpec["plugs"], over: Partial<TubeSpec> = {}): TubeSpec => ({ ...defaultTubeSpec("2x1", 30), plugs, ...over });
  const holesAt = (res: ReturnType<typeof buildTube>, face: string, x: number) => res.faces.find((f) => f.face === face)!.holes.filter((h) => Math.abs(h.center[0] - x) < 1e-6);

  test("plug holes on both ends: default faces top + bottom, 2 bolts, 0.5 in from each end, clearance size", () => {
    const res = buildTube(plugSpec({ start: { on: true, faces: ["top", "bottom"], bolts: 2 }, end: { on: true, faces: ["top", "bottom"], bolts: 2 } }));
    expect(errors(res)).toEqual([]);
    for (const face of ["top", "bottom"]) {
      const f = res.faces.find((x) => x.face === face)!;
      expect(f.plugHoles?.length).toBe(4);
      const start = holesAt(res, face, PLUG_HOLE_FROM_END).filter((h) => f.plugHoles!.some((p) => p.center[1] === h.center[1]));
      const far = holesAt(res, face, 30 - PLUG_HOLE_FROM_END).filter((h) => f.plugHoles!.some((p) => p.center[1] === h.center[1]));
      expect(f.plugHoles!.filter((p) => p.center[0] === PLUG_HOLE_FROM_END).map((h) => h.center[1]).sort()).toEqual([0.5, 1.5]);
      expect(f.plugHoles!.filter((p) => p.center[0] === 30 - PLUG_HOLE_FROM_END).map((h) => h.center[1]).sort()).toEqual([0.5, 1.5]);
      for (const h of [...start, ...far]) expect(h.diameter).toBe(PLUG_WALL_HOLE);
      expect(f.holes.length).toBeGreaterThanOrEqual(f.plugHoles!.length);
    }
    expect(res.issues.map((i) => i.code)).toContain("plug_keepout");
    expect(buildRequestSchema.safeParse(tubeBuildRequest(plugSpec(undefined), res)).success).toBe(true);
  });

  test("one bolt, one end, one face; a plug-only face still gets cut", () => {
    const base = defaultTubeSpec("2x1", 30);
    const spec: TubeSpec = { ...base, faces: base.faces.filter((f) => f.face !== "bottom"), plugs: { start: { on: true, faces: ["bottom"], bolts: 1 } } };
    const res = buildTube(spec);
    expect(errors(res)).toEqual([]);
    const bottom = res.faces.find((f) => f.face === "bottom")!;
    expect(bottom.holes.length).toBe(1);
    expect(bottom.holes[0]!.center).toEqual([0.5, 1]);
    expect(res.flipOrder.map((f) => f.face)).toContain("bottom");
    expect(holesAt(res, "top", 30 - 0.5).length).toBe(0); // far end off
  });

  test("pattern features stay a rib away from plug holes (grid, slots, triangles, bores)", () => {
    const plugs = { start: { on: true, faces: ["top" as const, "front" as const], bolts: 2 as const }, end: { on: true, faces: ["top" as const], bolts: 1 as const } };
    const base = defaultTubeSpec("2x1", 30);
    const patterns = [
      { kind: "grid_holes" as const, diameter: 0.201, rows: 3, every: 1 },
      { kind: "slots" as const, width: 0.4, length: 1.2, pitch: 1.6 },
      { kind: "triangles" as const, rib: 0.2, fillet: 0.125, pitch: 1.5 },
      { kind: "circles" as const, diameter: 0.5, pitch: 1 },
      { kind: "x_truss" as const, rib: 0.2, fillet: 0.125, pitch: 2 },
    ];
    for (const pattern of patterns) {
      const spec: TubeSpec = { ...base, faces: base.faces.map((f) => ({ ...f, pattern, startOffset: 0.5, endOffset: 0.5 })), plugs };
      const res = buildTube(spec);
      for (const f of res.faces) {
        const plug = f.plugHoles ?? [];
        const isPlug = (c: [number, number]): boolean => plug.some((p) => p.center[0] === c[0] && p.center[1] === c[1]);
        for (const p of plug) {
          const keep: Poly[] = offset([disc(p.center, p.diameter / 2)], LIGHTEN_MIN.rib - 1e-3);
          for (const h of f.holes) if (!isPlug(h.center)) expect(overlap(keep, [disc(h.center, h.diameter / 2)])).toBeLessThan(1e-4);
          for (const l of f.loops) expect(overlap(keep, [loopPoly(l)])).toBeLessThan(1e-4);
        }
      }
    }
  });

  test("errors: no WCP plug for the size, plug on a face with nothing but a note about the wall", () => {
    const res = buildTube({ ...defaultTubeSpec("2x1", 30), width: 1.2, height: 0.8, plugs: { start: { on: true, faces: ["top"], bolts: 1 } } });
    expect(errors(res)).toContain("plug_size");
    const thin = buildTube(plugSpec({ start: { on: true, faces: ["top"], bolts: 1 } }, { wall: 0.0625 }));
    expect(thin.issues.map((i) => i.code)).toContain("plug_wall");
    expect(errors(thin)).toEqual([]);
    expect(tubeSpecSchema.safeParse(plugSpec({ start: { on: true, faces: ["top", "top"], bolts: 1 } })).success).toBe(false);
    expect(tubeSpecSchema.safeParse(plugSpec({ start: { on: true, faces: [], bolts: 1 } })).success).toBe(false);
    expect(tubeSpecSchema.safeParse(plugSpec({ start: { on: true, faces: ["top"], bolts: 3 as unknown as 1 } })).success).toBe(false);
  });

  test("the far-end plug holes are cut but flagged by the CAM keep-out (documented, not hidden)", () => {
    expect(30 - PLUG_HOLE_FROM_END).toBeGreaterThan(30 - MACHINE.tubeKeepOutEnd); // inside the jig's last inch: the CAM warns "drill by hand or move"
    expect(PLUG_HOLE_FROM_END).toBeGreaterThanOrEqual(MACHINE.tubeKeepOutStart); // the start end is exactly on the limit, so no warning
  });
});

describe("phase 8: text placement", () => {
  test("the clear zone is the text's own box grown by the margin (turned with the text)", () => {
    const flat = item({ text: "5090", height: 1, at: [10, 5], angleDeg: 0, clearMargin: 0.25 });
    const region = textPolys(flat);
    const xs = region.flat().map((p) => p[0]);
    const ys = region.flat().map((p) => p[1]);
    const zone = textClearZone(flat, region)[0]!;
    expect(Math.min(...zone.map((p) => p[0]))).toBeCloseTo(Math.min(...xs) - 0.25, 5);
    expect(Math.max(...zone.map((p) => p[0]))).toBeCloseTo(Math.max(...xs) + 0.25, 5);
    expect(Math.min(...zone.map((p) => p[1]))).toBeCloseTo(Math.min(...ys) - 0.25, 5);
    expect(Math.max(...zone.map((p) => p[1]))).toBeCloseTo(Math.max(...ys) + 0.25, 5);
    // margin 0 = the bare box; the default is 0.25
    const z0 = textClearZone({ ...flat, clearMargin: 0 }, region)[0]!;
    expect(Math.max(...z0.map((p) => p[0]))).toBeCloseTo(Math.max(...xs), 5);
    const zd = textClearZone({ at: flat.at, angleDeg: 0 }, region)[0]!;
    expect(Math.max(...zd.map((p) => p[0]))).toBeCloseTo(Math.max(...xs) + TEXT_CLEAR_DEFAULT, 5);
    // turned 90 degrees: the zone is tall and narrow
    const turned = { ...flat, angleDeg: 90 };
    const zt = textClearZone(turned, textPolys(turned))[0]!;
    const w = Math.max(...zt.map((p) => p[0])) - Math.min(...zt.map((p) => p[0]));
    const h = Math.max(...zt.map((p) => p[1])) - Math.min(...zt.map((p) => p[1]));
    expect(h).toBeGreaterThan(w);
  });

  test("planTexts returns one zone per placed text", () => {
    const ok: Poly[] = [[[0, 0], [30, 0], [30, 2], [0, 2]]];
    const plan = planTexts([item({ at: [10, 1], height: 1 })], ok, "");
    expect(plan.issues).toEqual([]);
    expect(plan.zones.length).toBe(1);
  });

  test("tube: no pattern hole or cutout inside a text's clear zone, whatever the margin (0, 0.25, 1)", () => {
    for (const clearMargin of [0, 0.25, 1]) {
      const base = defaultTubeSpec("2x1", 30);
      const text = item({ text: "5090", height: 1, at: [15, 1], orientation: "along", clearMargin });
      const spec: TubeSpec = { ...base, faces: base.faces.map((f) => (f.face === "top" ? { ...f, texts: [text] } : f)) };
      const res = buildTube(spec);
      expect(errors(res)).toEqual([]);
      const top = res.faces.find((f) => f.face === "top")!;
      expect(top.textCuts?.length).toBeGreaterThan(0);
      const zone = textClearZone(tubeTextItem(text), textPolys(tubeTextItem(text)));
      for (const h of top.holes) expect(overlap(zone, [disc(h.center, h.diameter / 2)])).toBeLessThan(1e-4);
      for (const l of top.loops) expect(overlap(zone, [loopPoly(l)])).toBeLessThan(1e-4);
      // and the pattern is not cleared away everywhere: holes outside the zone are still there
      expect(top.holes.length).toBeGreaterThan(10);
      if (clearMargin === 1) expect(top.holes.length).toBeLessThan(buildTube(base).faces.find((f) => f.face === "top")!.holes.length);
    }
  });

  test("tube text: along reads along the tube, across is turned 90 degrees (orientation overrides angleDeg)", () => {
    const base = defaultTubeSpec("2x1", 30);
    const run = (orientation: "along" | "across") => {
      const spec: TubeSpec = { ...base, faces: base.faces.map((f) => (f.face === "top" ? { ...f, texts: [item({ text: "5090", height: 0.9, at: [15, 1], orientation, angleDeg: 33 })] } : f)) };
      const res = buildTube(spec);
      const cuts = res.faces.find((f) => f.face === "top")?.textCuts ?? [];
      const pts = cuts.flatMap((c) => c.loop.segments.flatMap((s) => [s.a, s.b]));
      return { errs: errors(res), w: Math.max(...pts.map((p) => p[0])) - Math.min(...pts.map((p) => p[0])), h: Math.max(...pts.map((p) => p[1])) - Math.min(...pts.map((p) => p[1])), res };
    };
    const along = run("along");
    expect(along.errs).toEqual([]);
    expect(along.w).toBeGreaterThan(along.h * 2);
    // across: "5090" is about 2.4 in long, so turned up the 1.75 in usable width of a 2 in face it does not fit, and the generator says so
    const across = run("across");
    expect(across.errs).toContain("text_blocked");
  });

  test("tube text across fits a short word and runs up the face; centred text stays centred", () => {
    const base = defaultTubeSpec("2x1", 30);
    const run = (orientation: "along" | "across") => {
      const text = item({ text: "50", height: 0.9, at: [15, 1], orientation, clearMargin: 0.1 });
      const res = buildTube({ ...base, faces: base.faces.map((f) => (f.face === "top" ? { ...f, texts: [text] } : f)) });
      const pts = res.faces.find((f) => f.face === "top")!.textCuts!.flatMap((c) => c.loop.segments.flatMap((sg) => [sg.a, sg.b]));
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      return { errs: errors(res), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys), cx: (Math.min(...xs) + Math.max(...xs)) / 2, cy: (Math.min(...ys) + Math.max(...ys)) / 2 };
    };
    const along = run("along");
    const across = run("across");
    expect(along.errs).toEqual([]);
    expect(across.errs).toEqual([]);
    expect(along.w).toBeGreaterThan(along.h);
    expect(across.h).toBeGreaterThan(across.w);
    expect(across.h).toBeCloseTo(along.w, 1); // the same word, turned
    for (const r of [along, across]) {
      expect(r.cx).toBeCloseTo(15, 1);
      expect(r.cy).toBeCloseTo(1, 1);
    }
  });

  test("plate: no pattern pocket inside the clear zone, and the margin range is honoured", () => {
    const plate = mkPlate("plain");
    for (const clearMargin of [0, 0.25, 1]) {
      const t = item({ text: "5090", mode: "through", height: 0.9, at: [4, 3], angleDeg: 20, clearMargin });
      const params = { ...defaultPlateParams(plate, "isogrid"), texts: [t] };
      const res = buildPlatePockets(plate, params, autoLayout(plate, params));
      expect(errors(res)).toEqual([]);
      const zone = textClearZone(t, textPolys(t));
      for (const l of res.pockets) expect(overlap(zone, [loopPoly(l)])).toBeLessThan(1e-4);
      expect(res.pockets.length).toBeGreaterThan(2);
    }
  });
});

describe("per-face cut time in the run order", () => {
  test("every step has a time, and the steps add up to the tube's total estimate", () => {
    const res = buildTube({ ...defaultTubeSpec("2x1", 30), plugs: { start: { on: true, faces: ["top"], bolts: 2 }, end: { on: true, faces: ["top"], bolts: 2 } } } as TubeSpec);
    expect(res.flipOrder.length).toBeGreaterThan(1);
    for (const st of res.flipOrder) expect(st.minutes).toBeGreaterThan(0);
    const sum = res.flipOrder.reduce((t, st) => t + (st.minutes ?? 0), 0);
    expect(Math.abs(sum - res.stats.addedMinutes)).toBeLessThan(0.1 * res.flipOrder.length + 0.01);
  });
});
