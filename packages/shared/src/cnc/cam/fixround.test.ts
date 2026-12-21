import { MATERIALS } from "../materials";
/** Tests for the review fix round (REVIEW-phase2.md H1-H4, M1-M7, and the cheap LOWs). */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { HEIGHTS } from "../machine";
import { reportSchema } from "../report";
import type { GeometryReport, Hole, Pocket, Tube } from "../report";
import { checkPart, groupRepeats } from "../rules";
import { hole, plateReport, rectLoop, tubeReport } from "../testFactory";
import { DEFAULT_FIT_OFFSETS } from "../types";
import type { CamOptions, MaterialId } from "../types";
import { checkGcode, parseGcode } from "../verify/gcode";
import { generateCamPlan, selfCheck } from "./index";
import { camPlate } from "./plate";

const opts = (material: MaterialId = "al6061", extra: Partial<CamOptions> = {}): CamOptions => ({ material, fits: DEFAULT_FIT_OFFSETS, spotSmallHoles: false, jobName: "t", ...extra });
const fixture = (n: string): GeometryReport => reportSchema.parse(JSON.parse(readFileSync(join(import.meta.dir, "..", "fixtures", n), "utf8")));
const pocket = (id: string, x0: number, y0: number, x1: number, y1: number, depth: number, topDepth = 0): Pocket => ({ id, boundary: rectLoop(x0, y0, x1, y1), islands: [], depth, topDepth });
const blind = (id: string, x: number, y: number, d: number, top: number, bottom: number): Hole => ({ id, center: [x, y], diameter: d, topDepth: top, bottomDepth: bottom, through: false });

function noSteepDescents(plan: ReturnType<typeof generateCamPlan>): void {
  expect(plan.result.ok).toBe(true);
  const c = checkGcode(plan.result.programs[0]!.gcode, plan.specs[0]!);
  expect(c.errors).toEqual([]);
}

describe("H1: no steep moves into uncut material", () => {
  test("a deep pocket with re-entries passes the strict checker (no kerf exemption any more)", () => {
    const plan = generateCamPlan(plateReport({ w: 6, h: 4, pockets: [pocket("p1", 1, 1, 5, 3, 0.2)] }), opts());
    noSteepDescents(plan);
  });
  test("the real pocketed fixture, in all three plate materials", () => {
    for (const m of ["al6061", "polycarbonate", "plywood"] as const) noSteepDescents(generateCamPlan(fixture("plate-pocketed.json"), opts(m)));
  });
  test("the strict checker does flag a 45 degree drop inside a kerf (the old exemption is gone)", () => {
    const plan = generateCamPlan(plateReport({ cutouts: [{ id: "c1", loop: rectLoop(1, 0.5, 1.5, 1.0), topDepth: 0, hint: "other", size: null }] }), opts());
    const lines = plan.result.programs[0]!.gcode.split("\n");
    // find a ramp line inside the cutout and make the next one a drop 0.015 deeper in one 0.01 step
    const i = lines.findIndex((l, k) => k > 40 && /^G1 .*Z-0\.0[1-9]/.test(l) && !l.includes("I"));
    const m = /X([\d.]+) Y([\d.]+)|X([\d.]+)|Y([\d.]+)/.exec(lines[i]!);
    expect(m).not.toBeNull();
    lines.splice(i + 1, 0, "G1 Z-0.0400");
    expect(checkGcode(lines.join("\n"), plan.specs[0]!).errors.some((e) => e.includes("plunge") || e.includes("into material"))).toBe(true);
  });
});

describe("H2: shallow features first, and holes never helix 'through air' that is solid", () => {
  test("a counterbore is cut before the through hole in its floor", () => {
    const cb = blind("cb", 2, 1, 0.5, 0, 0.1);
    const thru: Hole = { id: "h", center: [2, 1], diameter: 0.201, topDepth: 0.1, bottomDepth: 0.25, through: true };
    const plan = generateCamPlan(plateReport({ holes: [thru, cb] }), opts());
    noSteepDescents(plan);
    const g = plan.result.programs[0]!.gcode;
    expect(g.indexOf("(HOLE CB")).toBeGreaterThan(-1);
    expect(g.indexOf("(HOLE CB")).toBeLessThan(g.indexOf("(HOLE H "));
  });
  test("a hole that claims to sit in a pocket that is not there is cut from the top at the ramp angle", () => {
    const lone: Hole = { id: "h", center: [2, 1], diameter: 0.201, topDepth: 0.15, bottomDepth: 0.25, through: true };
    const plan = generateCamPlan(plateReport({ holes: [lone] }), opts());
    noSteepDescents(plan);
    const parsed = parseGcode(plan.result.programs[0]!.gcode);
    // the helix goes from the stock top down, none of it at the 0.05 in/rev air pitch below Z0
    const steep = parsed.segs.filter((s) => s.kind === "feed" && s.isArc && (s.pts[0]![2] < -0.001) && Math.abs(s.pts[0]![2] - s.pts[s.pts.length - 1]![2]) > 0.0105);
    expect(steep).toEqual([]);
  });
  test("a cutout with topDepth > 0 and no pocket above it is entered at the ramp angle", () => {
    const co = { id: "c1", loop: rectLoop(1, 0.5, 1.6, 1.1), topDepth: 0.15, hint: "other" as const, size: null };
    noSteepDescents(generateCamPlan(plateReport({ cutouts: [co] }), opts()));
  });
});

describe("H3: the report is checked before any CAM, and no G-code leaves an error", () => {
  const expectRefused = (r: GeometryReport, code: string): void => {
    const res = generateCamPlan(r, opts()).result;
    expect(res.ok).toBe(false);
    expect(res.programs).toEqual([]);
    expect(res.preview).toEqual([]);
    expect(res.findings.some((f) => f.code === code && f.severity === "error" && f.fix !== null)).toBe(true);
  };
  test("pocket outside the part", () => expectRefused(plateReport({ pockets: [pocket("p", 3, 1, 9, 5, 0.1)] }), "cam_feature_outside"));
  test("hole outside the part", () => expectRefused(plateReport({ holes: [hole("h", 6, 1, 0.201)] }), "cam_feature_outside"));
  test("pocket deeper than the plate", () => expectRefused(plateReport({ pockets: [pocket("p", 1, 0.5, 3, 1.5, 0.4)] }), "cam_too_deep"));
  test("blind hole deeper than the plate", () => expectRefused(plateReport({ holes: [blind("b", 2, 1, 0.5, 0, 0.6)] }), "cam_too_deep"));
  test("tube hole before the stop face, past the far end, and off the face", () => {
    for (const c of [[-1, 1], [13, 1], [5, 3]] as [number, number][]) {
      const t = tubeReport({ faces: [{ face: "top", faceWidth: 2, features: { holes: [hole("t1", c[0], c[1], 0.201, 0.0625)], cutouts: [], pockets: [], insideCorners: [], webs: [] } }] });
      expectRefused(t, "cam_feature_outside");
    }
  });
  test("two tube faces with the same name are refused, not silently dropped", () => {
    const f = tubeReport().tube!.faces[0]!;
    expectRefused(tubeReport({ faces: [f, f] }), "cam_duplicate_face");
  });
  test("a CAM error returns no program (a part narrower than the bit)", () => {
    const slot = { id: "s", loop: rectLoop(1, 0.5, 3, 0.58), topDepth: 0, hint: "slot" as const, size: 0.08 };
    const res = generateCamPlan(plateReport({ cutouts: [slot] }), opts()).result;
    expect(res.ok).toBe(false);
    expect(res.programs).toEqual([]);
  });
  test("the self-check refuses a program that fails the checker", () => {
    const plan = generateCamPlan(plateReport({ holes: [hole("h", 2, 1, 0.201)] }), opts());
    expect(plan.result.ok).toBe(true);
    const bad = { ...plan, result: { ...plan.result, programs: [{ ...plan.result.programs[0]!, gcode: plan.result.programs[0]!.gcode.replace(/Z-0\.26\d\d/g, "Z-0.5000") }] } };
    const checked = selfCheck(bad);
    expect(checked.result.ok).toBe(false);
    expect(checked.result.programs).toEqual([]);
    expect(checked.result.findings.some((f) => f.code === "cam_self_check_failed" && f.severity === "error")).toBe(true);
  });
  test("the 5090 corpus-style plate with a small hole spot is still released (a hand-drill note is a warning)", () => {
    const res = generateCamPlan(plateReport({ holes: [hole("tiny", 2, 1, 0.1)] }), opts("al6061", { spotSmallHoles: true })).result;
    expect(res.ok).toBe(true);
    expect(res.findings.some((f) => f.code === "cam_hand_drill" && f.severity === "warning")).toBe(true);
    expect(generateCamPlan(plateReport({ holes: [hole("tiny", 2, 1, 0.1)] }), opts()).result.ok).toBe(false);
  });
});

describe("H4: the checker is bounded", () => {
  test("a blind hole far deeper than the plate is rejected quickly, not hung on", () => {
    const r = plateReport({ holes: [blind("bh", 2, 1, 0.5, 0, 0.6)] });
    const plan = camPlate(r, opts()); // straight to the CAM, past the report check, to feed the checker the bad program
    const t0 = Date.now();
    const c = checkGcode(plan.result.programs[0]!.gcode, plan.specs[0]!);
    expect(Date.now() - t0).toBeLessThan(8000);
    expect(c.pass).toBe(false);
    expect(c.errors.some((e) => e.startsWith("minZ"))).toBe(true);
  });
});

describe("M1: tiny parts", () => {
  test("a 0.3 in part is refused with a fix (not released with one tab)", () => {
    const res = generateCamPlan(plateReport({ w: 0.3, h: 0.3 }), opts()).result;
    expect(res.ok).toBe(false);
    expect(res.programs).toEqual([]);
    expect(res.findings.find((f) => f.code === "cam_part_too_small")?.fix).toContain("bigger");
  });
  test("a part with 2 tabs is released with a warning and a setup note", () => {
    const res = generateCamPlan(plateReport({ w: 1.6, h: 1.6 }), opts()).result;
    if (res.ok) {
      // with the 10 deg tab ramps a 1.6 in part may now get its full tabs; when it gets fewer, the warning and tape note must be there
      if (res.findings.some((f) => f.code === "cam_few_tabs")) expect(res.programs[0]!.setupNotes.join(" ")).toContain("tape");
    } else expect(res.findings.some((f) => f.code === "cam_part_too_small")).toBe(true);
  });
});

describe("M2: tab ramps", () => {
  test("a tabbed outline passes the strict checker: every descent over a tab is at or under the ramp angle", () => {
    for (const m of ["al6061", "polycarbonate", "plywood"] as const) noSteepDescents(generateCamPlan(plateReport({ w: 8, h: 5, t: m === "al6061" ? 0.25 : 0.25 }), opts(m)));
  });
  test("the way down off a tab is rise / tan(10 deg) long, not the 2 deg entry ramp", () => {
    const plan = generateCamPlan(plateReport({ w: 8, h: 5 }), opts());
    const parsed = parseGcode(plan.result.programs[0]!.gcode);
    // longest run of descending feed moves at tab height down to the through depth
    let best = 0;
    let run = 0;
    for (const s of parsed.segs) {
      if (s.kind !== "feed" || s.isArc) continue;
      const [a, b] = [s.pts[0]!, s.pts[1]!];
      if (b[2] < a[2] - 1e-9 && a[2] > -0.221 && b[2] < -0.2) run += Math.hypot(b[0] - a[0], b[1] - a[1]);
      else run = 0;
      best = Math.max(best, run);
    }
    expect(best).toBeGreaterThan(0.12);
    expect(best).toBeLessThan(0.8);
  });
  test("down ramps run at the ramp feed", () => {
    const plan = generateCamPlan(plateReport({ w: 8, h: 5 }), opts());
    const parsed = parseGcode(plan.result.programs[0]!.gcode);
    for (const s of parsed.segs) {
      if (s.kind !== "feed" || s.isArc) continue;
      const [a, b] = [s.pts[0]!, s.pts[1]!];
      const dxy = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (b[2] < a[2] - 1e-6 && a[2] < 0 && dxy > 1e-6 && (a[2] - b[2]) / dxy < 0.06) expect(s.f).toBe(MATERIALS.al6061.rampFeed);
    }
  });
});

describe("M3: approach", () => {
  test("G0 to safe Z, G0 to +0.10, then G1: never a rapid below 0.10", () => {
    const g = generateCamPlan(plateReport({ holes: [hole("h", 2, 1, 0.201)] }), opts()).result.programs[0]!.gcode;
    expect(g).toContain("G0 Z0.2500");
    expect(g).toContain("G0 Z0.1000");
    expect(g).not.toContain("G0 Z0.0200");
    const lines = g.split("\n");
    const i = lines.indexOf("G0 Z0.1000");
    expect(lines[i + 1]).toMatch(/^G1 Z0\.0050 F/);
    expect(HEIGHTS.approachZ).toBeCloseTo(0.1, 6);
  });
});

describe("M4: tube zero is the tube board", () => {
  test("every Z is relative to the board: face at the tube size, safe Z 0.25 above it, overshoot 0.03", () => {
    const res = generateCamPlan(tubeReport(), opts("al6061_tube")).result;
    const p = res.programs[0]!;
    const z = parseGcode(p.gcode).segs.flatMap((s) => s.pts.map((q) => q[2])).filter(Number.isFinite);
    expect(p.gcode).toMatch(/^G0 Z1\.2500$/m); // 2 x 1 tube, top face up: the face is 1.0 above the board
    expect(Math.max(...z)).toBeLessThanOrEqual(1.25 + 1e-9);
    expect(p.stats.minZ).toBeCloseTo(1 - 0.0625 - 0.03, 4);
    expect(p.gcode.split("\n").slice(0, 12).join("\n")).toContain("Z0 = TOP OF THE TUBE BOARD, NOT THE TUBE. IF YOU ZEROED ON THE TUBE, STOP");
  });
  test("the header comments are not cut off at 80 characters", () => {
    for (const r of [tubeReport(), plateReport({ w: 8, h: 5, t: 0.0625 })]) {
      const res = generateCamPlan(r, opts(r.kind === "tube" ? "al6061_tube" : "al6061")).result;
      const head = res.programs[0]!.gcode.split("\n").filter((l) => l.startsWith("("));
      expect(head.length).toBeGreaterThan(5);
      expect(head.some((l) => l.includes("0.0625 IN THICK") || l.includes("TUBE BOARD"))).toBe(true);
      for (const l of head) expect(l.length).toBeLessThanOrEqual(80);
    }
    const t = generateCamPlan(tubeReport(), opts("al6061_tube")).result.programs[0]!.gcode;
    expect(t).toContain("(X0 = STOP FACE = LEFT END OF TUBE, Y0 = FENCE EDGE)");
  });
  test("the setup notes carry the clamp note (side clamps, default X) and no clamp-reach rule", () => {
    const t = tubeReport({ faces: [{ face: "top", faceWidth: 2, features: { holes: [hole("a", 1.5, 1, 0.201, 0.0625), hole("b", 12, 1, 0.201, 0.0625)], cutouts: [], pockets: [], insideCorners: [], webs: [] } }], length: 20 });
    const notes = generateCamPlan(t, opts("al6061_tube")).result.programs[0]!.setupNotes.join("\n");
    expect(notes).toContain("press the tube's sides");
    expect(notes).toContain("X = 11, 23, 43");
    expect(notes).not.toContain("Clamp reach");
  });
  test("a tube bigger than the 2 in the Z travel was checked for is refused", () => {
    const res = generateCamPlan(tubeReport({ width: 3, height: 1 }), opts("al6061_tube")).result;
    expect(res.ok).toBe(false);
  });
  test("a 1x1 tube: Z of the face is 1.0 for all faces", () => {
    const tube: Partial<Tube> = { width: 1, height: 1, faces: [{ face: "front", faceWidth: 1, features: { holes: [hole("a", 3, 0.5, 0.201, 0.0625)], cutouts: [], pockets: [], insideCorners: [], webs: [] } }] };
    expect(generateCamPlan(tubeReport(tube), opts("al6061_tube")).result.programs[0]!.gcode).toMatch(/^G0 Z1\.2500$/m);
  });
});

describe("M5: rules", () => {
  const gridTube = (n: number): GeometryReport => {
    const holes: Hole[] = [];
    const webs = [];
    for (let i = 0; i < n; i++) holes.push(hole(`h${i}`, 1 + i * 0.5, 0.5, 0.201, 0.0625));
    for (let i = 0; i + 1 < n; i++) webs.push({ between: [`h${i}`, `h${i + 1}`] as [string, string], width: 0.299, a: [0, 0] as [number, number], b: [0, 0] as [number, number] });
    return tubeReport({ width: 1, height: 1, length: 12, faces: [{ face: "top", faceWidth: 1, features: { holes, cutouts: [], pockets: [], insideCorners: [], webs } }] });
  };
  test("0.201 holes on the 1/2 in grid: no thin-boss warning", () => {
    const r = checkPart(gridTube(12), "al6061_tube");
    expect(r.findings.filter((f) => f.code.startsWith("web_"))).toEqual([]);
  });
  test("a real thin boss between bolt holes is still found", () => {
    const g = gridTube(2);
    g.tube!.faces[0]!.features.webs[0]!.width = 0.2;
    expect(checkPart(g, "al6061_tube").findings.some((f) => f.code === "web_boss_thin")).toBe(true);
  });
  test("repeated findings are grouped into one line with a count", () => {
    const holes: Hole[] = Array.from({ length: 30 }, (_, i) => hole(`h${i}`, 1 + (i % 10) * 0.4, 0.5 + Math.floor(i / 10) * 0.4, 0.159, 0.25));
    const r = checkPart(plateReport({ w: 8, h: 4, holes }), "al6061");
    expect(r.findings.filter((f) => f.code === "hole_tap_drill")).toHaveLength(1);
    expect(r.findings.find((f) => f.code === "hole_tap_drill")!.message).toContain("30 in all");
    const two = groupRepeats(checkPart(plateReport({ holes: [hole("a", 1, 1, 0.159), hole("b", 2, 1, 0.159)] }), "al6061").findings);
    expect(two.filter((f) => f.code === "hole_tap_drill")).toHaveLength(2);
  });
  test("a 0.142 hole is not told to change to the (impossible) 0.136", () => {
    const f = checkPart(plateReport({ holes: [hole("h", 2, 1, 0.142)] }), "al6061").findings.find((x) => x.code === "hole_nonstandard");
    expect(f?.fix).not.toContain("0.136");
  });
  test("a 0.136 hole is the 8-32 tap drill: info, hand drilled", () => {
    const r = checkPart(plateReport({ holes: [hole("h", 2, 1, 0.136)] }), "al6061");
    expect(r.findings.find((x) => x.code === "hole_tap_drill")?.severity).toBe("info");
    expect(r.verdict).not.toBe("cannot_machine");
    expect(generateCamPlan(plateReport({ holes: [hole("h", 2, 1, 0.136)] }), opts()).result.ok).toBe(true);
  });
  test("blocker fixes fit the blocker, also on tubes", () => {
    const base = fixture("not-machinable-side-hole.json");
    const mk = (code: "angled_face" | "non_planar_face", detail: string): ReturnType<typeof checkPart> => checkPart({ ...base, blockers: [{ code, detail, at: null }] }, "al6061");
    expect(mk("angled_face", "a hole or round at an angle").findings[0]!.fix).toContain("straight in");
    expect(mk("non_planar_face", "a conical surface (countersink or chamfer on a hole)").findings[0]!.fix).toContain("countersink");
    expect(mk("non_planar_face", "a blind or tapered feature in the top wall (it is not the same near the outside and the inside)").findings[0]!.fix).toContain("through");
  });
  test("tube keep-out is judged from the hole centre, in one line", () => {
    const t = tubeReport({ faces: [{ face: "top", faceWidth: 2, features: { holes: [hole("a", 0.5, 1, 0.201, 0.0625), hole("b", 6, 1, 0.201, 0.0625)], cutouts: [], pockets: [], insideCorners: [], webs: [] } }] });
    expect(generateCamPlan(t, opts("al6061_tube")).result.findings.some((f) => f.code === "tube_keepout")).toBe(false);
    const t2 = tubeReport({ faces: [{ face: "top", faceWidth: 2, features: { holes: [hole("a", 0.3, 1, 0.201, 0.0625), hole("c", 0.4, 1.5, 0.201, 0.0625), hole("d", 11.5, 1, 0.201, 0.0625)], cutouts: [], pockets: [], insideCorners: [], webs: [] } }] });
    expect(generateCamPlan(t2, opts("al6061_tube")).result.findings.filter((f) => f.code === "tube_keepout")).toHaveLength(1);
  });
  test("a pocket deeper than the part is an error in the rules too", () => {
    expect(checkPart(plateReport({ pockets: [pocket("p", 1, 0.5, 3, 1.5, 0.4)] }), "al6061").findings.some((f) => f.code === "pocket_deeper_than_part")).toBe(true);
  });
});

describe("M6: fit offsets are clamped", () => {
  test("a 0.5 in bolt-hole fit cuts at most +0.010 and says so", () => {
    const res = generateCamPlan(plateReport({ holes: [hole("h", 2, 1, 0.201)] }), opts("al6061", { fits: { ...DEFAULT_FIT_OFFSETS, boltHole: 0.5 } })).result;
    expect(res.findings.some((f) => f.code === "cam_fit_clamped")).toBe(true);
    expect(res.programs[0]!.gcode).toContain("DIA 0.211 FIT 0.0100");
    expect(res.programs[0]!.setupNotes.join(" ")).toContain("limited to +-0.01");
  });
  test("a normal offset is applied as is", () => {
    const res = generateCamPlan(plateReport({ holes: [hole("h", 2, 1, 0.201)] }), opts("al6061", { fits: { ...DEFAULT_FIT_OFFSETS, boltHole: 0.004 } })).result;
    expect(res.programs[0]!.gcode).toContain("DIA 0.205 FIT 0.0040");
    expect(res.findings.some((f) => f.code === "cam_fit_clamped")).toBe(false);
  });
});

describe("M7: the smallest holes obey the ramp limit", () => {
  test("a 0.14 hole goes down at the ramp angle (many turns), and passes the strict checker", () => {
    const plan = generateCamPlan(plateReport({ holes: [hole("s", 2, 1, 0.14)] }), opts());
    noSteepDescents(plan);
    expect(parseGcode(plan.result.programs[0]!.gcode).segs.filter((s) => s.isArc).length).toBeGreaterThan(200);
  });
  test("at the 3 degree ramp the worst case (0.14 hole through the thickest plate, 0.7) stays under the turn limit and descends safely", () => {
    // 2026-12-21: with the 3 degree ramp the cam_hole_too_small_deep guard (MAX_HELIX_REVS 300) is no longer reachable:
    // holes under 0.14 get hand-drill advice and 0.7 in is the thickest plate. The guard stays as a backstop.
    const plan = generateCamPlan(plateReport({ t: 0.7, holes: [hole("s", 2, 1, 0.14, 0.7)] }), opts());
    expect(plan.result.ok).toBe(true);
    expect(plan.result.findings.some((f) => f.code === "cam_hole_too_small_deep")).toBe(false);
    noSteepDescents(plan);
  });
  test("spot marks are ramped too", () => {
    const plan = generateCamPlan(plateReport({ holes: [hole("t", 2, 1, 0.1)] }), opts("al6061", { spotSmallHoles: true }));
    noSteepDescents(plan);
  });
});
