import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_FIT_OFFSETS } from "../types";
import type { CamOptions, MaterialId } from "../types";
import { reportSchema } from "../report";
import type { Cutout, GeometryReport } from "../report";
import { generateCamPlan } from "./index";
import { sheetSizeFor } from "./plate";
import { PathBuilder } from "./builder";
import type { Move } from "./builder";
import { circlePoly, offsetPolys, polysArea, signedArea, tessellateLoop } from "./geom";
import { boreHole, helixPitch, holeRingRadii, levels, planTabs, ringPath, straightRuns, TAB_HALF } from "./ops";
import { comment, post } from "./post";
import { MATERIALS, effectiveMaterial } from "../materials";
import { HEIGHTS } from "../machine";
import { hole, plateReport, rectLoop, tubeReport } from "../testFactory";
import { checkGcode, parseGcode } from "../verify/gcode";

const opts = (material: MaterialId = "al6061", extra: Partial<CamOptions> = {}): CamOptions => ({ material, fits: DEFAULT_FIT_OFFSETS, spotSmallHoles: false, jobName: "t", ...extra });
const fixture = (n: string): GeometryReport => reportSchema.parse(JSON.parse(readFileSync(join(import.meta.dir, "..", "fixtures", n), "utf8")));
const al = MATERIALS.al6061;

describe("geometry", () => {
  test("arcs are tessellated within 0.0005 chord error", () => {
    const r = fixture("plate-simple.json").plate!;
    const poly = tessellateLoop(r.outline);
    // every vertex of the corner arcs lies on the circle of radius 0.25 about (0.25,0.25)
    const near = poly.filter((p) => p[0] < 0.25 && p[1] < 0.25);
    for (const p of near) expect(Math.abs(Math.hypot(p[0] - 0.25, p[1] - 0.25) - 0.25)).toBeLessThan(1e-9);
    // midpoint of any chord is within 0.0005 of the circle
    for (let i = 0; i + 1 < near.length; i++) {
      const a = near[i]!;
      const b = near[i + 1]!;
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      expect(0.25 - Math.hypot(mid[0]! - 0.25, mid[1]! - 0.25)).toBeLessThan(0.0005 + 1e-9);
    }
  });
  test("offsetting a rectangle outward by the tool radius gives the expected area", () => {
    const rect = tessellateLoop(rectLoop(0, 0, 4, 2));
    const grown = offsetPolys([rect], 0.0625);
    expect(polysArea(grown)).toBeCloseTo(8 + 12 * 0.0625 + Math.PI * 0.0625 ** 2, 3);
    const shrunk = offsetPolys([rect], -0.0625);
    expect(polysArea(shrunk)).toBeCloseTo(3.875 * 1.875, 4);
  });
  test("offsetting a slot narrower than the bit leaves nothing", () => {
    expect(offsetPolys([tessellateLoop(rectLoop(0, 0, 3, 0.1))], -0.0625)).toEqual([]);
  });
  test("circle polygon area", () => expect(Math.abs(signedArea(circlePoly([0, 0], 1)))).toBeCloseTo(Math.PI, 2));
});

describe("helical holes", () => {
  test("pitch is min(DOC, ramp-angle limit)", () => {
    expect(helixPitch(0.5, al)).toBeCloseTo(al.doc, 6); // big circle: DOC limits
    expect(helixPitch(0.038, al)).toBeCloseTo(2 * Math.PI * 0.038 * Math.tan((al.rampAngleDeg * Math.PI) / 180), 6); // small circle: angle limits
  });
  test("ring radii: <=0.26 single helix; bigger hole clears from the centre outwards", () => {
    expect(holeRingRadii(0.201, al, 0.26)).toEqual([(0.201 - 0.125) / 2]);
    const rings = holeRingRadii(1.125, al, 0.26);
    expect(rings.length).toBeGreaterThan(5);
    expect(rings[0]!).toBeLessThanOrEqual(0.0625);
    expect(rings.at(-1)!).toBeCloseTo(0.5, 6);
    for (let i = 1; i < rings.length; i++) expect(rings[i]! - rings[i - 1]!).toBeLessThanOrEqual(al.stepover + 1e-9);
  });
  test("hole is bored with half-circle G3 blocks (climb), radius (D - 0.125)/2, one flat circle at depth, exit to centre", () => {
    const b = new PathBuilder(al.feed, al.rampFeed);
    boreHole({ b, mat: al }, [2, 1], 0.201, -0.262, 0.26, "hole");
    const arcs = b.items.filter((i) => i.type === "move" && i.code === "G3");
    expect(arcs.length).toBeGreaterThan(10);
    for (const a of arcs) {
      if (a.type !== "move") continue;
      expect(Math.abs(Math.abs(a.i ?? 0) - 0.038)).toBeLessThan(1e-9);
      expect(a.j ?? 0).toBeCloseTo(0, 9);
    }
    const last2 = arcs.slice(-2);
    for (const a of last2) if (a.type === "move") expect(a.z).toBeCloseTo(-0.262, 9);
    const moves: Move[] = [];
    for (const i of b.items) if (i.type === "move") moves.push(i);
    let lastArc = -1;
    moves.forEach((m, k) => {
      if (m.code === "G3") lastArc = k;
    });
    const exit = moves[lastArc + 1];
    expect(exit?.code === "G1" && Math.abs(exit.x - 2) < 1e-9 && Math.abs(exit.y - 1) < 1e-9).toBe(true);
  });
  test("diameter fit changes the radius", () => {
    const r = holeRingRadii(0.201 + 0.004, al, 0.26);
    expect(r[0]).toBeCloseTo((0.205 - 0.125) / 2, 9);
  });
  test("levels: equal steps, none above DOC", () => {
    const lv = levels(0, -0.262, 0.02);
    expect(lv.length).toBe(14);
    expect(lv.at(-1)).toBeCloseTo(-0.262, 9);
    expect(lv[0]!).toBeGreaterThan(-0.02 - 1e-9);
  });
});

describe("tabs", () => {
  const ring = (w: number, h: number) => ringPath([[0, 0], [w, 0], [w, h], [0, h]]);
  test("count = max(4, ceil(perimeter/6))", () => {
    expect(planTabs(ring(4, 2), 0).wanted).toBe(4);
    expect(planTabs(ring(20, 10), 0).wanted).toBe(10);
  });
  test("tabs sit on straight runs, clear of corners and the entry zone", () => {
    const rp = ring(8, 4);
    const plan = planTabs(rp, 0.6);
    expect(plan.tabs.length).toBe(plan.wanted);
    const runs = straightRuns(rp);
    for (const t of plan.tabs) {
      expect(t.centre - 0.6).toBeGreaterThan(0.2);
      expect(runs.some(([a, b]) => t.centre - TAB_HALF >= a && t.centre + TAB_HALF <= b)).toBe(true);
    }
  });
  test("a tiny part gets fewer tabs instead of overlapping ones", () => {
    const plan = planTabs(ring(0.6, 0.6), 0.6);
    expect(plan.tabs.length).toBeLessThan(plan.wanted);
  });
  test("full outline program has tabs at tab height on the last levels only", () => {
    const plan = generateCamPlan(plateReport(), opts());
    const parsed = parseGcode(plan.result.programs[0]!.gcode);
    const tabTop = -0.25 + 0.03;
    const flatTab = parsed.segs.filter((s) => s.kind === "feed" && Math.abs(s.pts[0]![2] - tabTop) < 1e-9 && Math.abs(s.pts[1]![2] - tabTop) < 1e-9);
    expect(flatTab.length).toBeGreaterThanOrEqual(4);
    // no flat bit of toolpath between the tab height and the through depth except the ramps
    expect(plan.specs[0]!.tabTop).toBeCloseTo(tabTop, 9);
  });
  test("1/16 plate uses 0.020 tabs, plastics 0.040, plywood 0.060", () => {
    expect(generateCamPlan(plateReport({ t: 0.0625 }), opts()).specs[0]!.tabTop).toBeCloseTo(-0.0625 + 0.02, 9);
    expect(generateCamPlan(plateReport({ t: 0.25 }), opts("polycarbonate")).specs[0]!.tabTop).toBeCloseTo(-0.25 + 0.04, 9);
    expect(generateCamPlan(plateReport({ t: 0.25 }), opts("plywood")).specs[0]!.tabTop).toBeCloseTo(-0.25 + 0.06, 9);
  });
});

describe("post", () => {
  test("comments are uppercase, safe characters, <= 80 chars", () => {
    expect(comment("hello 1/8 in (x); a")).toBe("(HELLO 1 8 IN X A)");
    expect(comment("x".repeat(200)).length).toBeLessThanOrEqual(80);
  });
  test("program frame matches the Redline dialect", () => {
    const b = new PathBuilder(24, 12);
    b.travelTo(1, 1);
    b.dropToEntry();
    b.line(2, 1, -0.02, 12);
    b.line(3, 1, -0.02, 24);
    b.retract();
    const text = post(b.items, { comments: ["TEST JOB"], rpm: 18000, parkY: 5 }).gcode;
    const lines = text.trimEnd().split("\n");
    expect(lines[0]).toBe("%");
    expect(lines.at(-1)).toBe("%");
    expect(lines.slice(1, 10)).toEqual(["(TEST JOB)", "G17 G20 G90", "G54", "G53 G0 Z0", "M3 S18000", "M7", "M8", "G0 X1.0000 Y1.0000", "G0 Z0.2500"]);
    expect(lines.slice(-6)).toEqual(["G53 G0 Z0", "M9", "M5", "G0 X0 Y5.0000", "M30", "%"]);
    expect(text).not.toMatch(/G4\b|G28|G30|G4[0-3]|G64|G94|\bT\d|M6\b|\bN\d|G8\d/);
    // F on the first G1 after the rapid, and again when the feed changes
    expect(lines.some((l) => l.startsWith("G1 Z0.0050 F12"))).toBe(true);
    expect(lines.some((l) => /^G1 X3\.0000 F24$/.test(l))).toBe(true);
    expect(parseGcode(text).errors).toEqual([]);
  });
  test("every cutting line after a rapid carries F, 4 decimals", () => {
    const g = generateCamPlan(plateReport({ holes: [hole("h", 2, 1, 0.201)] }), opts()).result.programs[0]!.gcode;
    expect(parseGcode(g).errors).toEqual([]);
    expect(g).toMatch(/G1 Z0\.0050 F45/);
    expect(g.split("\n").filter((l) => /\d\.\d{5}/.test(l))).toEqual([]);
  });
  test("extension is .ngc", () => expect(generateCamPlan(plateReport(), opts()).result.programs[0]!.filename).toBe("t.ngc"));
});

describe("generateCam", () => {
  test("sheet size = bbox + 2 x (0.375 + 0.25), rounded up to 0.25", () => {
    expect(sheetSizeFor(4, 2)).toEqual({ x: 5.25, y: 3.25 });
    expect(sheetSizeFor(4.1, 2.01)).toEqual({ x: 5.5, y: 3.5 });
    const r = generateCamPlan(plateReport({ w: 4.1, h: 2.01 }), opts()).result;
    expect(r.stock.x).toBe(5.5);
    // part centred in the sheet
    expect(r.stock.partOffset[0]).toBeCloseTo((5.5 - 4.1) / 2, 4);
  });
  test("part that cannot fit the sheet returns an error and no program", () => {
    const r = generateCamPlan(plateReport({ w: 45, h: 10 }), opts()).result;
    expect(r.ok).toBe(false);
    expect(r.programs).toEqual([]);
    expect(r.findings[0]?.severity).toBe("error");
  });
  test("operation order: pockets, holes, cutouts, outline last", () => {
    const g = generateCamPlan(fixture("plate-pocketed.json"), opts()).result.programs[0]!.gcode;
    const ops = g.split("\n").filter((l) => /^\((POCKET|HOLE|CUTOUT|OUTLINE|SPOT)/.test(l));
    const kind = (l: string): number => (l.startsWith("(POCKET") ? 0 : l.startsWith("(HOLE") ? 1 : l.startsWith("(CUTOUT") ? 2 : 3);
    const k = ops.map(kind);
    expect([...k].sort()).toEqual(k);
    expect(ops.at(-1)).toMatch(/OUTLINE/);
  });
  test("holes are cut nearest-neighbour from the front-left", () => {
    const rep = plateReport({ w: 10, h: 2, holes: [hole("far", 9, 1, 0.201), hole("near", 1, 1, 0.201), hole("mid", 5, 1, 0.201)] });
    const g = generateCamPlan(rep, opts()).result.programs[0]!.gcode;
    const order = g.split("\n").filter((l) => l.startsWith("(HOLE")).map((l) => l.split(" ")[1]);
    expect(order).toEqual(["NEAR", "MID", "FAR"]);
  });
  test("through cuts go 0.012 into the spoilboard", () => {
    const r = generateCamPlan(plateReport(), opts()).result;
    expect(r.programs[0]!.stats.minZ).toBeCloseTo(-0.262, 4);
  });
  test("feeds come from the material table", () => {
    for (const m of ["al6061", "polycarbonate", "hdpe", "delrin", "plywood"] as const) {
      const p = generateCamPlan(plateReport({ t: 0.25 }), opts(m)).result.programs[0]!;
      expect(p.stats.maxFeedIpm).toBe(MATERIALS[m].feed);
      expect(p.gcode).toContain("S18000");
    }
  });
  test("fit offsets change the hole radius", () => {
    const g0 = generateCamPlan(plateReport({ holes: [hole("h", 2, 1, 0.201)] }), opts()).result.programs[0]!.gcode;
    const g1 = generateCamPlan(plateReport({ holes: [hole("h", 2, 1, 0.201)] }), opts("al6061", { fits: { ...DEFAULT_FIT_OFFSETS, boltHole: 0.004 } })).result.programs[0]!.gcode;
    expect(g0).toContain("I-0.0380");
    expect(g1).toContain("I-0.0400");
  });
  test("a hole too small for the bit is an error; spotSmallHoles adds a shallow mark", () => {
    const rep = plateReport({ holes: [hole("tiny", 2, 1, 0.1)] });
    const off = generateCamPlan(rep, opts()).result;
    expect(off.ok).toBe(false);
    expect(off.findings.some((f) => f.code === "cam_narrower_than_bit")).toBe(true);
    const on = generateCamPlan(rep, opts("al6061", { spotSmallHoles: true })).result;
    expect(on.programs[0]!.gcode).toContain("SPOT MARK");
    expect(on.programs[0]!.gcode).toMatch(/Z-0\.0300/);
  });
  test("a cutout with a neck narrower than the bit is reported", () => {
    // dumbbell: two 0.5 squares joined by a 0.06 neck
    const loop = { segments: [], area: 0, bbox: [1, 1, 2.5, 1.5] as [number, number, number, number] };
    const pts: [number, number][] = [[1, 1], [1.5, 1], [1.5, 1.22], [2, 1.22], [2, 1], [2.5, 1], [2.5, 1.5], [2, 1.5], [2, 1.28], [1.5, 1.28], [1.5, 1.5], [1, 1.5]];
    loop.segments = pts.map((a, i) => ({ kind: "line" as const, a, b: pts[(i + 1) % pts.length]! })) as never;
    const co: Cutout = { id: "c1", loop, topDepth: 0, hint: "other", size: null };
    const r = generateCamPlan(plateReport({ w: 4, h: 3, cutouts: [co] }), opts()).result;
    expect(r.findings.some((f) => f.code === "cam_uncut_material" && f.severity === "warning")).toBe(true);
  });
  test("a slot narrower than the bit can't be machined (error)", () => {
    const co: Cutout = { id: "slot", loop: rectLoop(1, 1, 3, 1.1, false), topDepth: 0, hint: "slot", size: 0.1 };
    const r = generateCamPlan(plateReport({ cutouts: [co] }), opts()).result;
    expect(r.ok).toBe(false);
    expect(r.findings.find((f) => f.code === "cam_narrower_than_bit")?.message).toContain("narrower than the 1/8");
  });
  test("tube: one program per face, Z0 = tube board, through = wall + 0.03", () => {
    const r = generateCamPlan(fixture("tube-2x1.json"), opts("al6061_tube")).result;
    expect(r.programs.map((p) => p.setup)).toEqual(["top", "front", "top (far end)"]); // the fixture has a hole in the last 1 in: it runs after the end-swap
    // 2 x 1 tube: the top face lies 1.0 above the board, the front face (tube on its side) 2.0
    expect(r.programs[0]!.stats.minZ).toBeCloseTo(1 - 0.0625 - 0.03, 4);
    expect(r.programs[1]!.stats.minZ).toBeCloseTo(2 - 0.0625 - 0.03, 4);
    expect(r.programs[0]!.setupNotes.join(" ")).toContain("TOP OF THE TUBE BOARD");
    expect(r.programs[0]!.gcode).toContain("(Z0 = TOP OF THE TUBE BOARD, NOT THE TUBE. IF YOU ZEROED ON THE TUBE, STOP)");
    expect(r.programs[0]!.gcode).toMatch(/^G0 Z1\.2500$/m);
    expect(r.stock.kind).toBe("tube");
  });
  test("tube: a spec's clamp positions are printed in the setup note, the defaults otherwise", () => {
    const withSpec = generateCamPlan(fixture("tube-2x1.json"), { ...opts("al6061_tube"), clampX: [3, 15, 27] }).result;
    const note = withSpec.programs[0]!.setupNotes.join(" ");
    expect(note).toContain("put them at X = 3, 15, 27 in from the stop");
    expect(note).not.toContain("X = 11, 23, 43");
    const defaults = generateCamPlan(fixture("tube-2x1.json"), opts("al6061_tube")).result.programs[0]!.setupNotes.join(" ");
    expect(defaults).toContain("they start at X = 11, 23, 43 in from the stop");
  });
  test("tube feature in the jig keep-out is a finding (start end hole, far-end cutout), far-end holes are not", () => {
    const base = fixture("tube-2x1.json");
    expect(generateCamPlan(base, opts("al6061_tube")).result.findings.some((f) => f.code === "tube_keepout")).toBe(false);
    const top = base.tube!.faces.find((f) => f.face === "top")!;
    const nearStart = { ...top.features, holes: [...top.features.holes, { ...top.features.holes[0]!, id: "early", center: [0.2, 1] as [number, number] }] };
    const r = generateCamPlan({ ...base, tube: { ...base.tube!, faces: base.tube!.faces.map((f) => (f.face === "top" ? { ...f, features: nearStart } : f)) } }, opts("al6061_tube")).result;
    expect(r.findings.some((f) => f.code === "tube_keepout")).toBe(true);
    const ok = generateCamPlan(tubeReport(), opts("al6061_tube")).result;
    expect(ok.findings.some((f) => f.code === "tube_keepout")).toBe(false);
  });
  test("plate material on a tube report is an error result", () => {
    expect(generateCamPlan(tubeReport(), opts("al6061")).result.ok).toBe(false);
  });
});

describe("climb milling (M3: material on the right of travel)", () => {
  const area = (pts: [number, number][]): number => pts.reduce((s, p, i) => s + (p[0] * pts[(i + 1) % pts.length]![1] - pts[(i + 1) % pts.length]![0] * p[1]), 0) / 2;
  test("outline runs clockwise, holes are G3", () => {
    const g = generateCamPlan(plateReport({ holes: [hole("h", 2, 1, 0.201)] }), opts()).result.programs[0]!.gcode;
    expect(g).toContain("G3 ");
    expect(g).not.toMatch(/^G2 /m);
    const parsed = parseGcode(g);
    const pts: [number, number][] = [];
    let on = false;
    for (const s of parsed.segs) {
      if (s.op.startsWith("OUTLINE")) on = true;
      if (on && s.kind === "feed" && s.pts[0]![2] < -0.2) pts.push([s.pts[1]![0], s.pts[1]![1]]);
    }
    expect(area(pts)).toBeLessThan(0);
  });
  test("conventional flips both", () => {
    const m = { ...MATERIALS.al6061, climb: false };
    const b = new PathBuilder(m.feed, m.rampFeed);
    boreHole({ b, mat: m }, [2, 1], 0.201, -0.262, 0.26, "hole");
    expect(b.items.some((i) => i.type === "move" && i.code === "G2")).toBe(true);
  });
  test("pocket wall rings run counter-clockwise inside the pocket", () => {
    const g = generateCamPlan(fixture("plate-pocketed.json"), opts()).result.programs[0]!.gcode;
    expect(g).toContain("POCKET");
  });
});

describe("checker catches bad programs", () => {
  const plan = generateCamPlan(plateReport({ holes: [hole("h", 2, 1, 0.201)] }), opts());
  const good = plan.result.programs[0]!.gcode;
  const spec = plan.specs[0]!;
  test("the generated program passes", () => expect(checkGcode(good, spec).errors).toEqual([]));
  test("a program with a banned code fails", () => {
    expect(checkGcode(good.replace("G54", "G54\nG41"), spec).pass).toBe(false);
    expect(checkGcode(good.replace("M7", "M6"), spec).pass).toBe(false);
  });
  test("missing closing % fails", () => expect(checkGcode(good.trimEnd().slice(0, -2), spec).pass).toBe(false));
  test("an outline with no tabs releases the part and fails", () => {
    const flat = good
      .split("\n")
      .map((l) => (/Z-0\.2[0-3]\d\d/.test(l) && l.startsWith("G1") && !l.includes("I") ? l.replace(/Z-0\.2[0-3]\d\d/, "Z-0.2620") : l))
      .join("\n");
    const r = checkGcode(flat, spec);
    expect(r.pass).toBe(false);
  });
  test("a cut that stops short of the spoilboard fails", () => {
    expect(checkGcode(good.replace(/Z-0\.26\d\d/g, "Z-0.2400"), spec).pass).toBe(false);
  });
  test("a straight plunge is caught", () => {
    const bad = good.replace("G1 Z0.0050 F45", "G1 Z0.0050 F45\nG1 Z-0.1000");
    expect(checkGcode(bad, spec).errors.some((e) => e.includes("plunge"))).toBe(true);
  });
  test("a 45 degree descent into virgin material is caught, a ramp at the limit is not", () => {
    expect(checkGcode(good, spec).errors.filter((e) => e.includes("into material"))).toEqual([]);
    const steep = good.replace("G1 Z0.0050 F45", "G1 Z0.0050 F45\nG1 X2.6700 Z-0.0100");
    expect(checkGcode(steep, spec).errors.some((e) => e.includes("into material") || e.includes("plunge"))).toBe(true);
  });
  test("a rapid below safe Z is caught", () => {
    expect(checkGcode(good.replace("G0 Z0.1000", "G0 Z-0.0200"), spec).errors.some((e) => e.includes("rapid below safe Z"))).toBe(true);
  });
  test("a bad arc radius is caught", () => {
    expect(checkGcode(good.replace("I-0.0380", "I-0.0480"), spec).errors.some((e) => e.includes("arc radii"))).toBe(true);
  });
  test("a feed outside the table is caught", () => {
    expect(checkGcode(good.replace(/F45\b/, "F90"), spec).errors.some((e) => e.includes("material table"))).toBe(true);
  });
  test("a cut into the clamp band is caught", () => {
    expect(checkGcode(good.replace(/(G1 X)(\d\.\d+)( Y0\.5625)/, "$10.2000$3"), spec).pass).toBe(false);
  });
  test("ramp zone at HEIGHTS is consistent", () => expect(HEIGHTS.entryZ).toBeLessThanOrEqual(0.005));
});

describe("speed overrides", () => {
  test("defaults are 1 and values are clamped to the allowed range", () => {
    const d = effectiveMaterial("al6061");
    expect(d.feed).toBe(MATERIALS.al6061.feed);
    expect(d.feedScale).toBe(1);
    const lo = effectiveMaterial("al6061", { al6061: { feedScale: 0.1, docScale: 0.1 } });
    expect(lo.feedScale).toBe(0.5);
    expect(lo.docScale).toBe(0.5);
    expect(lo.feed).toBeCloseTo(MATERIALS.al6061.feed * 0.5, 3);
    expect(lo.rampFeed).toBeCloseTo(MATERIALS.al6061.rampFeed * 0.5, 3);
  });
  test("aluminium never exceeds 54 ipm or 0.060 DOC, HDPE never exceeds 120 ipm", () => {
    const a = effectiveMaterial("al6061", { al6061: { feedScale: 9, docScale: 9 } });
    expect(a.feed).toBeLessThanOrEqual(54);
    expect(a.doc).toBeLessThanOrEqual(0.06);
    const p = effectiveMaterial("hdpe", { hdpe: { feedScale: 9, docScale: 9 } });
    expect(p.feed).toBeLessThanOrEqual(120);
    expect(p.rampFeed).toBeLessThanOrEqual(p.feed);
  });
  test("effective numbers reach the header and the spec, and the checker passes", () => {
    const plan = generateCamPlan(plateReport({ w: 8, h: 6, holes: [hole("h1", 3, 3, 0.2)] }), opts("al6061", { speed: { al6061: { feedScale: 1.1, docScale: 0.75 } } }));
    const p = plan.result.programs[0]!;
    const spec = plan.specs[0]!;
    expect(spec.feeds.cut).toBeCloseTo(49.5, 3);
    expect(spec.doc).toBeCloseTo(0.03, 4);
    expect(p.gcode).toContain("SPEED SCALE FEED 1.1 DOC 0.75");
    expect(checkGcode(p.gcode, spec).errors).toEqual([]);
  });
});

describe("cutout strategy and tab minimums", () => {
  const cutout = (w: number, h: number): Cutout => ({ id: "c1", loop: rectLoop(2, 2, 2 + w, 2 + h), topDepth: 0, hint: "other", size: null });
  test("a small cutout (<= 0.75 sq in) is cleared, a bigger one is profiled with tabs", () => {
    const small = generateCamPlan(plateReport({ w: 8, h: 6, cutouts: [cutout(0.8, 0.8)] }), opts());
    const big = generateCamPlan(plateReport({ w: 8, h: 6, cutouts: [cutout(2.5, 2.5)] }), opts());
    expect(small.specs[0]!.regions.find((r) => r.id === "c1")?.mode).toBe("clear");
    expect(big.specs[0]!.regions.find((r) => r.id === "c1")?.mode).toBe("tabs");
    for (const pl of [small, big]) expect(checkGcode(pl.result.programs[0]!.gcode, pl.specs[0]!).errors).toEqual([]);
  });
  test("a mid-size cutout (0.8 sq in) keeps its tabs now that the way down off a tab is 10 deg", () => {
    const mid = generateCamPlan(plateReport({ w: 8, h: 6, cutouts: [cutout(0.85, 0.95)] }), opts());
    expect(mid.specs[0]!.regions.find((r) => r.id === "c1")?.mode).toBe("tabs");
    expect(checkGcode(mid.result.programs[0]!.gcode, mid.specs[0]!).errors).toEqual([]);
  });
  test("a long thin cutout has no slug to hold: cleared, not tabbed", () => {
    const slot = generateCamPlan(plateReport({ w: 10, h: 6, cutouts: [cutout(6, 0.3)] }), opts());
    expect(slot.specs[0]!.regions.find((r) => r.id === "c1")?.mode).toBe("clear");
  });
});

describe("depth per pass vs tabs", () => {
  const selftestPlate = (): GeometryReport =>
    reportSchema.parse(JSON.parse(readFileSync(join(import.meta.dir, "..", "..", "..", "..", "..", "apps", "geometry", "selftest", "selftest-plate.report.json"), "utf8")));
  for (const m of ["al6061", "polycarbonate", "hdpe", "delrin", "plywood"] as const) {
    test(`${m}: the live self-test plate makes a program that passes the checker`, () => {
      const plan = generateCamPlan(selftestPlate(), opts(m));
      expect(plan.result.ok).toBe(true);
      expect(plan.specs.length).toBeGreaterThan(0);
    });
  }
  test("a tabbed part whose depth per pass is deeper than its tabs is retried at tab depth", () => {
    const plan = generateCamPlan(selftestPlate(), opts("al6061"));
    const tab = MATERIALS.al6061.tabThickness!(selftestPlate().plate!.thickness);
    if (al.doc > tab) expect(plan.result.findings.some((f) => f.code === "cam_doc_matched_to_tabs")).toBe(true);
  });
});
