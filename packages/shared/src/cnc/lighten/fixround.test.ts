import { describe, expect, test } from "bun:test";
import { CLAMP_GAP_MIN, LIGHTEN_LIMITS, tubePatternSchema, tubeSpecSchema } from "./contract";
import type { PlateLayout, TubeSpec } from "./contract";
import { autoLayout, buildPlatePockets, defaultPlateParams } from "./index";
import { BuildRequestError, plateBuildRequest } from "./build";
import { buildTube, defaultTubeSpec } from "./tube";
import { mkPlate } from "./testPlates";
import { generateCamPlan } from "../cam/index";
import { tubeFlipInstruction } from "../tubeSetup";
import { DEFAULT_FIT_OFFSETS } from "../types";
import { hole, tubeReport } from "../testFactory";

const spec = (over: Partial<TubeSpec> = {}): TubeSpec => ({ ...defaultTubeSpec("2x1", 30), ...over });
const messages = (s: TubeSpec): string[] => {
  const r = tubeSpecSchema.safeParse(s);
  return r.success ? [] : r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
};

describe("fix round: tube spec rules", () => {
  test("the default spec is valid for the usual lengths", () => {
    for (const size of ["2x1", "1x1"] as const) for (const len of [12, 24, 30, 36, 47]) expect(messages(defaultTubeSpec(size, len))).toEqual([]);
  });
  test("clamps: odd whole inches, inside the tube, at least CLAMP_GAP_MIN apart", () => {
    expect(messages(spec({ clampX: [4, 20] })).join()).toContain("odd whole inch");
    expect(messages(spec({ clampX: [3.5, 21] })).join()).toContain("odd whole inch");
    expect(messages(spec({ clampX: [-1, 21] })).join()).toContain("between 1 in");
    expect(messages(spec({ clampX: [3, 31] })).join()).toContain("between 1 in");
    expect(messages(spec({ clampX: [3, 3 + CLAMP_GAP_MIN - 2] })).join()).toContain("apart");
    expect(messages(spec({ clampX: [3, 3 + CLAMP_GAP_MIN, 25] }))).toEqual([]);
  });
  test("width at least height, length at least 1.2 x width", () => {
    expect(messages(spec({ width: 1, height: 2 })).join()).toContain("width must be at least its height");
    expect(messages(spec({ length: 2, clampX: [1, 1] })).join()).toContain("1.2 times");
    expect(messages(spec({ width: 2, height: 1, length: 2.3 })).join()).toContain("1.2 times");
  });
  test("a slot narrower than 0.2 in is refused (the 1/8 bit would leave an end radius under the 0.10 fillet minimum)", () => {
    expect(tubePatternSchema.safeParse({ kind: "slots", width: 0.14, length: 1, pitch: 2 }).success).toBe(false);
    expect(tubePatternSchema.safeParse({ kind: "slots", width: 0.2, length: 1, pitch: 2 }).success).toBe(true);
  });
});

describe("fix round: cavity smaller than the overcut", () => {
  test("generator: a 0.5 in tube with a 0.24 in wall has no room for the bit; a 0.5 in tube with a 0.1 wall has none either", () => {
    const s = spec({ width: 0.5, height: 0.5, wall: 0.24, length: 12, clampX: [3, 11] });
    const r = buildTube(s);
    expect(r.issues.some((i) => i.severity === "error" && i.code === "cavity_too_small")).toBe(true);
    const thin = buildTube(spec({ width: 0.5, height: 0.5, wall: 0.2, length: 12, clampX: [3, 11] }));
    expect(thin.issues.some((i) => i.severity === "error" && i.code === "cavity_too_small")).toBe(true);
  });
  test("generator: a normal tube has no such error", () => {
    expect(buildTube(defaultTubeSpec("2x1", 30)).issues.filter((i) => i.code === "cavity_too_small")).toEqual([]);
  });
  test("CAM (existing report check): an uploaded tube like that is refused, not scored", () => {
    const f = { holes: [hole("h", 2, 0.25, 0.201, 0.24)], cutouts: [], pockets: [], insideCorners: [], webs: [] };
    const report = tubeReport({ width: 0.5, height: 0.5, wall: 0.24, faces: [{ face: "top", faceWidth: 0.5, features: f }] });
    const plan = generateCamPlan(report, { material: "al6061_tube", fits: DEFAULT_FIT_OFFSETS, spotSmallHoles: true, jobName: "t" }).result;
    expect(plan.ok).toBe(false);
    expect(plan.programs).toEqual([]);
    expect(plan.findings.some((x) => x.code === "cam_bad_depth" && x.severity === "error")).toBe(true);
  });
});

describe("fix round: flip text", () => {
  test("top to back says which way: toward the fence", () => {
    const t = tubeFlipInstruction("back", "top");
    expect(t).toContain("quarter turn TOWARD the fence");
    expect(t).toContain("BACK face comes up");
  });
});

describe("fix round: build request errors are the student's words", () => {
  test("too many segments throws BuildRequestError with plain words (not a bare Error)", () => {
    const src = mkPlate("grid40");
    const params = defaultPlateParams(src, "isogrid");
    const res = buildPlatePockets(src, params, autoLayout(src, params));
    const one = res.pockets[0]!;
    const fat = { ...res, pockets: Array.from({ length: Math.ceil((LIGHTEN_LIMITS.maxSegments + 1) / one.segments.length) }, () => one) };
    let caught: unknown = null;
    try {
      plateBuildRequest(fat);
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(BuildRequestError);
    expect((caught as Error).message).toContain("Use bigger cells");
  });
});

describe("fix round: cheap pre-checks before any geometry", () => {
  test("ribs that would cover several plates are refused at once", () => {
    const src = mkPlate("grid40");
    const params = defaultPlateParams(src, "truss");
    const good = autoLayout(src, params);
    if (good.kind !== "ribs") throw new Error("truss should give ribs");
    const nodes = [{ id: "a", at: [0, 0] as [number, number] }, { id: "b", at: [90000, 90000] as [number, number] }];
    const layout: PlateLayout = { kind: "ribs", graph: { nodes, ribs: [{ a: "a", b: "b" }] } };
    const t0 = performance.now();
    const res = buildPlatePockets(src, params, layout);
    expect(res.issues.some((i) => i.code === "too_much_rib" && i.severity === "error")).toBe(true);
    expect(performance.now() - t0).toBeLessThan(100);
    expect(res.pockets).toEqual([]);
  });
  test("shapes that would cover several plates are refused at once", () => {
    const src = mkPlate("grid40");
    const params = defaultPlateParams(src, "circles");
    const layout: PlateLayout = { kind: "shapes", shapes: [{ kind: "circle", id: "c", center: [1, 1], diameter: 1000 }] };
    const res = buildPlatePockets(src, params, layout);
    expect(res.issues.some((i) => i.code === "too_much_shape")).toBe(true);
    expect(res.pockets).toEqual([]);
  });
});
