import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { buildRequestSchema, LIGHTEN_MIN, textItemSchema, tubeSpecSchema } from "./contract";
import type { TextItem } from "./contract";
import { autoLayout, buildPlatePockets, defaultPlateParams } from "./index";
import { buildTube, defaultTubeSpec } from "./tube";
import { plateBuildRequest, tubeBuildRequest } from "./build";
import { buildText, TEXT_MIN_HEIGHT, textPolys, thinnestStroke, thinnestWeb } from "./text";
import { loopIsContinuous, sampleLoop } from "./arcs";
import { offset, pointInPolys, signedArea } from "./geo";
import type { Poly } from "./geo";
import { mkPlate } from "./testPlates";
import { planTexts, tubeEngraveMax } from "./textPlace";

setDefaultTimeout(60_000);
const item = (over: Partial<TextItem> = {}): TextItem => ({ text: "FRC 254", mode: "engraved", height: 0.6, at: [4, 3], angleDeg: 0, depth: 0.02, ...over });
const errors = (r: { issues: { severity: string; code: string }[] }): string[] => r.issues.filter((i) => i.severity === "error").map((i) => i.code);

const GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789".split("");
const WORDS = ["FRC 254", "TEAM 1234", "ROBOT", "WXYZ 0689", "QUICK BROWN FOX"];

describe("text: the font", () => {
  test("the vendored font is Passion One Black, with its OFL licence next to it", () => {
    const dir = join(import.meta.dir, "fonts");
    expect(existsSync(join(dir, "PassionOne-Black.ttf"))).toBe(true);
    const licence = readFileSync(join(dir, "OFL.txt"), "utf8");
    expect(licence).toContain("SIL OPEN FONT LICENSE Version 1.1");
    expect(licence).toContain("Fontstage");
  });

  test("letters have strokes of about 0.237 x height (why this font: the heaviest OFL face measured)", () => {
    const worst = Math.min(...GLYPHS.map((g) => thinnestStroke(textPolys({ text: g, height: 1, at: [0, 0], angleDeg: 0 }))));
    console.log(`thinnest stroke over A-Z 0-9 at height 1: ${worst.toFixed(3)}`);
    expect(worst).toBeGreaterThan(0.2);
  });
});

describe("text: minimum letter heights (measured)", () => {
  for (const mode of ["engraved", "through"] as const) {
    test(`${mode}: every letter, digit and sample word builds clean at the minimum, and something fails well below it`, () => {
      const min = TEXT_MIN_HEIGHT[mode];
      for (const t of [...GLYPHS, ...WORDS]) {
        const r = buildText(item({ text: t, mode, height: min }));
        expect(r.problems.map((p) => `${t}:${p.code}`)).toEqual([]);
      }
      const below = [...GLYPHS, ...WORDS].filter((t) => {
        const r = buildText(item({ text: t, mode, height: min * 0.8 }));
        return r.problems.length > 0;
      });
      expect(below.length).toBeGreaterThan(0);
      console.log(`${mode}: minimum ${min} in; at ${(min * 0.8).toFixed(2)} in ${below.length} of ${GLYPHS.length + WORDS.length} test strings fail`);
    });
  }

  test("the minimums come from the stroke: the thinnest stroke at that height is what the bit and the corner rule need", () => {
    const stroke = Math.min(...GLYPHS.map((g) => thinnestStroke(textPolys({ text: g, height: 1, at: [0, 0], angleDeg: 0 }))));
    expect(stroke * TEXT_MIN_HEIGHT.engraved).toBeGreaterThanOrEqual(0.13); // engraved: stroke >= 0.13 in
    expect(stroke * TEXT_MIN_HEIGHT.through).toBeGreaterThanOrEqual(2 * LIGHTEN_MIN.fillet - 0.002); // through: corner radius 0.10 fits
    // and a quarter inch less does not (the scan in the HANDOFF: first clean heights 0.55 and 0.85 in 0.025 steps)
    expect(stroke * (TEXT_MIN_HEIGHT.engraved - 0.05)).toBeLessThan(0.13);
  });

  test("below the minimum is refused with the number in the message", () => {
    expect(buildText(item({ mode: "engraved", height: 0.4 })).problems[0]?.message).toContain(`${TEXT_MIN_HEIGHT.engraved}`);
    expect(buildText(item({ mode: "through", height: 0.7 })).problems[0]?.message).toContain(`${TEXT_MIN_HEIGHT.through}`);
  });
});

describe("text: geometry", () => {
  test("engraved: the counters of O, A and 8 stay as islands; loops are continuous, arcs fit", () => {
    for (const t of ["O", "A", "8", "R"]) {
      const b = buildText(item({ text: t, height: 1 }));
      expect(b.problems).toEqual([]);
      expect(b.pieces.length).toBe(1);
      expect(b.pieces[0]!.islands.length).toBeGreaterThanOrEqual(1);
      for (const l of [b.pieces[0]!.loop, ...b.pieces[0]!.islands]) expect(loopIsContinuous(l)).toBe(true);
    }
  });

  test("through: no islands (counters are tied by a rib wide bridge), pieces keep a rib between them, corners are at least the fillet", () => {
    const b = buildText(item({ text: "BOOK 8 A", mode: "through", height: 1 }));
    expect(b.problems).toEqual([]);
    expect(b.pieces.every((p) => p.islands.length === 0)).toBe(true);
    expect(b.web === null || b.web >= LIGHTEN_MIN.rib - 0.001).toBe(true);
    const outers = b.region.filter((p) => signedArea(p) > 0);
    expect(thinnestWeb(outers) ?? 1).toBeGreaterThanOrEqual(LIGHTEN_MIN.rib - 0.001);
    for (const p of b.pieces) {
      expect(loopIsContinuous(p.loop)).toBe(true);
      for (const s of p.loop.segments) if (s.kind === "arc" && s.ccw) expect(Math.hypot(s.a[0] - s.center[0], s.a[1] - s.center[1])).toBeGreaterThanOrEqual(LIGHTEN_MIN.fillet - 0.0006);
    }
  });

  test("the text is centred on `at` and turns with angleDeg", () => {
    const flat = textPolys(item({ height: 1 }));
    const turned = textPolys(item({ height: 1, angleDeg: 90 }));
    const box = (ps: number[][][]): number[] => {
      const xs = ps.flat().map((p) => p[0]!);
      const ys = ps.flat().map((p) => p[1]!);
      return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    };
    const a = box(flat);
    const b = box(turned);
    expect((a[0]! + a[2]!) / 2).toBeCloseTo(4, 2);
    expect((a[1]! + a[3]!) / 2).toBeCloseTo(3, 2);
    expect(b[3]! - b[1]!).toBeCloseTo(a[2]! - a[0]!, 1);
  });

  test("bad characters and blank text are refused", () => {
    expect(textItemSchema.safeParse({ ...item(), text: "A<B" }).success).toBe(false);
    expect(buildText(item({ text: "   " })).problems[0]?.code).toBe("text_chars");
  });
});

describe("text on a plate", () => {
  const plate = mkPlate("plain");
  const build = (texts: TextItem[], pattern: "truss" | "isogrid" | "circles" = "isogrid") => {
    const params = { ...defaultPlateParams(plate, pattern), texts };
    return { params, res: buildPlatePockets(plate, params, autoLayout(plate, params)) };
  };

  test("engraved text: a blind cut 0.02 deep next to through lightening, with a rib kept around it", () => {
    const { params, res } = build([item({ text: "FRC 254", height: 0.8 })]);
    expect(errors(res)).toEqual([]);
    expect(res.textCuts?.length).toBeGreaterThan(3);
    expect(res.textCuts!.every((c) => c.depth === 0.02)).toBe(true);
    expect(res.textCuts!.some((c) => c.islands.length > 0)).toBe(true);
    expect(res.depth).toBeNull();
    // no lightening pocket comes closer to the letters than the rib
    const grown = offset(buildText(params.texts![0]!).region, params.ribWidth - 0.01);
    for (const l of res.pockets) for (const pt of sampleLoop(l, 0.02)) expect(pointInPolys(pt, grown)).toBe(false);
    expect(res.stats.addedMinutes).toBeGreaterThan(0);
    const req = plateBuildRequest(res);
    expect(buildRequestSchema.safeParse(req).success).toBe(true);
    if (req.kind !== "plate_cut") throw new Error("plate_cut expected");
    expect(req.cuts.length).toBe(res.pockets.length + res.textCuts!.length);
    expect(req.cuts.some((c) => (c.islands?.length ?? 0) > 0 && c.depth === 0.02)).toBe(true);
  });

  test("through text counts as lightening: the cut goes all the way, pieces keep the rib and border", () => {
    const { res } = build([item({ text: "254", mode: "through", height: 1.2 })], "truss");
    expect(errors(res)).toEqual([]);
    expect(res.textCuts!.every((c) => c.depth === null && c.islands.length === 0)).toBe(true);
    expect(res.stats.minRib ?? 1).toBeGreaterThanOrEqual(LIGHTEN_MIN.rib - 0.001);
    expect(res.stats.minBorder ?? 1).toBeGreaterThanOrEqual(LIGHTEN_MIN.border - 0.001);
  });

  test("shape patterns (circles) keep off the text too", () => {
    const { res } = build([item({ text: "FRC", height: 1 })], "circles");
    expect(errors(res)).toEqual([]);
    expect(res.pockets.length).toBeGreaterThan(5);
  });

  test("text over the border, over a hole's boss, too small, overlapping: plain errors", () => {
    const bearing = mkPlate("bearing");
    const params = { ...defaultPlateParams(bearing, "isogrid"), texts: [item({ text: "FRC 254", height: 1.0, at: [4, 4] })] };
    expect(errors(buildPlatePockets(bearing, params, autoLayout(bearing, params)))).toContain("text_blocked");
    expect(errors(build([item({ at: [0.5, 3] })].map((t) => ({ ...t, height: 1 })), "isogrid").res)).toContain("text_blocked");
    expect(errors(build([item({ height: 0.3 })]).res)).toContain("text_small");
    expect(errors(build([item({ height: 0.8 }), item({ height: 0.8, at: [4.2, 3.1] })]).res)).toContain("text_overlap");
    const thin = { ...plate, thickness: 0.07 };
    const tp = { ...defaultPlateParams(thin, "isogrid"), texts: [item({ height: 0.8, depth: 0.05 })] };
    expect(errors(buildPlatePockets(thin, tp, autoLayout(thin, tp)))).toContain("floor_thin");
  });

  test("no texts = nothing changes (same pockets as before, no textCuts field)", () => {
    const params = defaultPlateParams(plate, "isogrid");
    const a = buildPlatePockets(plate, params, autoLayout(plate, params));
    const b = buildPlatePockets(plate, { ...params, texts: [] }, autoLayout(plate, { ...params, texts: [] }));
    expect(JSON.stringify(b.pockets)).toBe(JSON.stringify(a.pockets));
    expect("textCuts" in a).toBe(false);
  });
});

describe("text on a tube face", () => {
  const withText = (texts: TextItem[]) => {
    const base = defaultTubeSpec("2x1", 30);
    return { ...base, faces: base.faces.filter((f) => f.face === "top").map((f) => ({ ...f, texts })) };
  };

  test("through text on the 2 in face: cut pieces on the face, pattern holes near it left out, request valid", () => {
    const spec = withText([item({ text: "254", mode: "through", height: 1.0, at: [15, 1] })]);
    expect(tubeSpecSchema.safeParse(spec).success).toBe(true);
    const res = buildTube(spec);
    expect(errors(res)).toEqual([]);
    const top = res.faces[0]!;
    expect(top.textCuts?.length).toBeGreaterThan(0);
    expect(top.textCuts!.every((c) => c.depth === null)).toBe(true);
    expect(res.issues.some((i) => i.code === "text_cleared")).toBe(true);
    const req = tubeBuildRequest(spec, res);
    expect(buildRequestSchema.safeParse(req).success).toBe(true);
    if (req.kind !== "tube") throw new Error("tube expected");
    expect(req.faces[0]!.texts?.length).toBe(top.textCuts!.length);
    for (const c of top.textCuts!) for (const [x, y] of sampleLoop(c.loop, 0.05)) {
      expect(y).toBeGreaterThanOrEqual(0.125 - 1e-6);
      expect(y).toBeLessThanOrEqual(2 - 0.125 + 1e-6);
      expect(x).toBeGreaterThan(1 - 1e-6);
    }
  });

  test("engraved text on a tube (phase 8): shallow blind pieces on the outside; too deep or too shallow is refused in plain words; text taller than the face is blocked", () => {
    const ok = buildTube(withText([item({ mode: "engraved", at: [15, 1], depth: 0.02 })]));
    expect(errors(ok)).toEqual([]);
    const cuts = ok.faces.find((f) => f.face === "top")!.textCuts!;
    expect(cuts.length).toBeGreaterThan(0);
    expect(cuts.every((c) => c.depth === 0.02)).toBe(true);
    const spec0 = withText([item({ mode: "engraved", at: [15, 1], depth: 0.02 })]);
    const req0 = tubeBuildRequest(spec0, ok);
    expect(buildRequestSchema.safeParse(req0).success).toBe(true);
    if (req0.kind !== "tube") throw new Error("tube expected");
    expect(req0.faces[0]!.texts!.every((t) => t.depth === 0.02)).toBe(true);
    for (const wall of [0.0625, 0.125]) {
      const spec = { ...withText([item({ mode: "engraved", at: [15, 1], depth: 0.03 })]), wall };
      expect(errors(buildTube(spec))).toEqual([]);
      const deep = buildTube({ ...spec, faces: spec.faces.map((f) => ({ ...f, texts: [item({ mode: "engraved", at: [15, 1], depth: 0.04 })] })) });
      expect(errors(deep)).toContain("text_depth_tube");
      expect(deep.issues.find((i) => i.code === "text_depth_tube")!.message).toContain("0.01 to 0.03 in deep");
    }
    expect(tubeEngraveMax(0.0625)).toBe(0.03);
    expect(tubeEngraveMax(0.05)).toBe(0.02);
    expect(errors(buildTube(withText([item({ mode: "through", height: 1.9, at: [15, 1] })])))).toContain("text_blocked");
  });
});

describe("text: gap rule (engraved letters never nearly touch)", () => {
  const strings = ["5090", "TORQUENADOS", "FRC 254", "AVATAR 1323", "WAVE 0689", "TEAM 5090!"];
  const heights = [0.55, 0.6, 0.75, 1, 1.5, 2.5];
  for (const mode of ["engraved", "through"] as const) {
    test(`${mode}: every string at every height has gaps of at least a rib or is refused with a reason`, () => {
      for (const text of strings) {
        for (const height of heights) {
          if (mode === "through" && height < TEXT_MIN_HEIGHT.through) continue;
          const b = buildText(item({ text, height, mode }));
          if (b.problems.length > 0) {
            expect(b.problems.every((p) => p.message.length > 10)).toBe(true);
            continue;
          }
          expect(b.pieces.length).toBeGreaterThan(0);
          if (b.web !== null) expect(b.web).toBeGreaterThanOrEqual(LIGHTEN_MIN.rib - 0.001);
        }
      }
    });
  }
  test("TORQUENADOS and 5090 at engraved minimum height build with no problems", () => {
    for (const text of ["5090", "TORQUENADOS"]) expect(buildText(item({ text, height: 0.6 })).problems).toEqual([]);
  });
});

describe("text placement: review fixes", () => {
  const bigOk: Poly[] = [[[0, 0], [20, 0], [20, 10], [0, 10]]];
  const th = (over: Partial<TextItem> = {}): TextItem => item({ mode: "through", height: 1, at: [2, 2], ...over });

  test("two texts closer than the minimum rib are refused (0.1 in apart), 0.2 in apart are fine", () => {
    const a = th({ text: "A", at: [2, 2] });
    const xs = buildText(a).region.flatMap((p) => p.map((q) => q[0]));
    const right = Math.max(...xs);
    const left = Math.min(...xs);
    const place = (gap: number) => planTexts([a, th({ text: "A", at: [right + gap - (left - 2), 2] })], bigOk, "");
    expect(place(0.1).issues.map((i) => i.code)).toContain("text_overlap");
    expect(place(0.2).issues).toEqual([]);
  });

  test("text that pokes a sliver outside the allowed area is blocked", () => {
    const a = th({ text: "A", at: [2, 2] });
    const ys = buildText(a).region.flatMap((p) => p.map((q) => q[1]));
    const top = Math.max(...ys);
    const ok: Poly[] = [[[0, 0], [20, 0], [20, top - 0.001], [0, top - 0.001]]];
    expect(planTexts([a], ok, "").issues.map((i) => i.code)).toContain("text_blocked");
    const roomy: Poly[] = [[[0, 0], [20, 0], [20, top + 0.05], [0, top + 0.05]]];
    expect(planTexts([a], roomy, "").issues).toEqual([]);
  });
});
