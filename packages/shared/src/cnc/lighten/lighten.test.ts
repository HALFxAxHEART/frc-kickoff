import { describe, expect, setDefaultTimeout, test } from "bun:test";
setDefaultTimeout(60_000);
import { buildRequestSchema, buildRequestSegments, LIGHTEN_LIMITS, LIGHTEN_MIN, tubeSpecSchema } from "./contract";
import type { PlatePattern, TubeSpec } from "./contract";
import { autoLayout, buildPlatePockets, defaultPlateParams } from "./index";
import { buildTube, defaultClampX, defaultTubeSpec } from "./tube";
import { lastRings } from "./plate";
import { loopArcRadii, loopIsContinuous, polyLoopDeviation, sampleLoop } from "./arcs";
import { loopPoly } from "./geo";
import { lightenSourceFromReport, plateBuildRequest, tubeBuildRequest } from "./build";
import { mkPlate } from "./testPlates";
import { plateReport, tubeReport } from "../testFactory";
import { MACHINE } from "../machine";

const PATTERNS: PlatePattern[] = ["truss", "isogrid", "hex", "radial", "circles", "slots", "diamonds", "x_truss", "chevrons", "alt_triangles", "double_triangles", "nested_triangles", "stagger_circles"];
const errors = (r: { issues: { severity: string; code: string }[] }): string[] => r.issues.filter((i) => i.severity === "error").map((i) => i.code);

describe("plate generator", () => {
  for (const kind of ["bearing", "grid40"] as const) {
    for (const pat of PATTERNS) {
      if (kind === "grid40" && pat === "radial") continue; // no bearing bore: tested below
      test(`${kind} ${pat}: no errors, loops are exact arcs, measured webs hold`, () => {
        const src = mkPlate(kind);
        const params = defaultPlateParams(src, pat);
        const res = buildPlatePockets(src, params, autoLayout(src, params));
        expect(errors(res)).toEqual([]);
        expect(res.pockets.length).toBeGreaterThan(5);
        expect(res.stats.minRib ?? 1).toBeGreaterThanOrEqual(LIGHTEN_MIN.rib);
        expect(res.stats.minBorder ?? 1).toBeGreaterThanOrEqual(LIGHTEN_MIN.border);
        expect(res.stats.minBoss ?? 1).toBeGreaterThanOrEqual(LIGHTEN_MIN.boltBoss - 0.001);
        expect(res.stats.percentSaved).toBeGreaterThan(5);
        for (const l of res.pockets) {
          expect(loopIsContinuous(l)).toBe(true);
          // no full-circle arcs, outer loops CCW
          for (const s of l.segments) if (s.kind === "arc") expect(Math.hypot(s.a[0] - s.b[0], s.a[1] - s.b[1])).toBeGreaterThan(1e-6);
          for (const r of loopArcRadii(l)) expect(r).toBeGreaterThan(0.05);
        }
        if (pat !== "circles" && pat !== "slots" && pat !== "stagger_circles") {
          // arc fit: polyline vs arc loop closer than 0.0005, convex corners at least the fillet
          expect(lastRings.rings.length).toBe(res.pockets.length);
          lastRings.rings.forEach((ring, i) => expect(polyLoopDeviation(ring, res.pockets[i]!)).toBeLessThan(0.0005));
        }
        for (const l of res.pockets) {
          for (const s of l.segments) if (s.kind === "arc" && s.ccw) expect(Math.hypot(s.a[0] - s.center[0], s.a[1] - s.center[1])).toBeGreaterThanOrEqual(params.fillet - 0.0005);
        }
      });
    }
  }

  test("pocket outlines are the same on the second run (deterministic)", () => {
    const src = mkPlate("bearing");
    const params = defaultPlateParams(src, "truss");
    const a = buildPlatePockets(src, params, autoLayout(src, params));
    const b = buildPlatePockets(src, params, autoLayout(src, params));
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  test("radial without a bearing bore is an error with plain words", () => {
    const src = mkPlate("grid40");
    const params = defaultPlateParams(src, "radial");
    const res = buildPlatePockets(src, params, autoLayout(src, params));
    expect(res.issues.find((i) => i.code === "radial_no_bore")?.message).toContain("radial needs a bearing bore".replace("radial", "Radial"));
  });

  test("polycarbonate is refused; blind pocket floors are checked; thin plate warns", () => {
    const src = mkPlate("bearing");
    const params = defaultPlateParams(src, "truss");
    expect(errors(buildPlatePockets({ ...src, material: "polycarbonate" }, params, autoLayout(src, params)))).toEqual(["polycarbonate"]);
    const thick = { ...src, thickness: 0.25 };
    const blind = defaultPlateParams(thick, "truss");
    expect(blind.depth).toEqual({ kind: "through" }); // through is the default at every thickness (blind clearing took ~15 h)
    expect(errors(buildPlatePockets(thick, { ...blind, depth: { kind: "pocket", depth: 0.24 } }, autoLayout(thick, blind)))).toContain("floor_thin");
    const sixteenth = { ...src, thickness: 0.0625 };
    const p16 = { ...defaultPlateParams(sixteenth, "truss"), depth: { kind: "pocket" as const, depth: 0.03 } };
    expect(buildPlatePockets(sixteenth, p16, autoLayout(sixteenth, p16)).issues.map((i) => i.code)).toContain("pocket_in_1_16");
  });

  test("bad input becomes issues, never a throw", () => {
    const src = mkPlate("bearing");
    const params = defaultPlateParams(src, "truss");
    const good = autoLayout(src, params);
    if (good.kind !== "ribs") throw new Error("expected ribs");
    const dup = { kind: "ribs" as const, graph: { nodes: [...good.graph.nodes, { id: "n1", at: [1, 1] as [number, number] }], ribs: [{ a: "n1", b: "nope" }] } };
    expect(errors(buildPlatePockets(src, params, dup))).toEqual(expect.arrayContaining(["node_duplicate", "rib_unknown_node"]));
    const nan = { kind: "ribs" as const, graph: { nodes: [{ id: "a", at: [NaN, 0] as [number, number] }, { id: "b", at: [1, 1] as [number, number] }], ribs: [{ a: "a", b: "b" }] } };
    expect(errors(buildPlatePockets(src, params, nan))).toContain("node_bad_number");
    expect(errors(buildPlatePockets(src, params, { kind: "shapes", shapes: [] }))).toContain("layout_mismatch");
    expect(errors(buildPlatePockets(src, { ...params, ribWidth: 0.05 }, good))).toContain("params_invalid");
    const circ = defaultPlateParams(src, "circles");
    const outside = buildPlatePockets(src, circ, { kind: "shapes", shapes: [{ kind: "circle", id: "x", center: [0.1, 0.1], diameter: 1 }] });
    expect(errors(outside)).toContain("shape_outside");
    const dupShapes = buildPlatePockets(src, circ, { kind: "shapes", shapes: [{ kind: "circle", id: "x", center: [3, 3], diameter: 1 }, { kind: "circle", id: "x", center: [5, 5], diameter: 1 }] });
    expect(errors(dupShapes)).toContain("shape_duplicate");
  });

  test("keep-outs stay clear of pockets", () => {
    const src = mkPlate("grid40");
    const params = { ...defaultPlateParams(src, "isogrid"), keepOuts: [{ kind: "rect" as const, min: [4, 4] as [number, number], max: [8, 8] as [number, number] }] };
    const res = buildPlatePockets(src, params, autoLayout(src, params));
    expect(res.pockets.length).toBeGreaterThan(20);
    for (const l of res.pockets) for (const [x, y] of sampleLoop(l, 0.01)) expect(x > 4 && x < 8 && y > 4 && y < 8).toBe(false);
  });

  test("speed on a 12 x 12 in plate with 40 holes (every pattern that applies; shared CPU, so the bound is loose)", () => {
    const src = mkPlate("grid40");
    const times: string[] = [];
    for (const pat of ["truss", "isogrid", "hex", "circles", "slots"] as PlatePattern[]) {
      const params = defaultPlateParams(src, pat);
      const layout = autoLayout(src, params);
      buildPlatePockets(src, params, layout);
      const t0 = performance.now();
      buildPlatePockets(src, params, layout);
      const ms = performance.now() - t0;
      times.push(`${pat} ${ms.toFixed(0)}ms`);
      expect(ms).toBeLessThan(1500);
    }
    console.log("bench 12x12/40 holes:", times.join(", "));
  });

  test("lightenSourceFromReport: plate ok, tube / polycarbonate / unreadable are plain-words errors", () => {
    const rep = plateReport({ w: 6, h: 4, holes: [{ id: "h1", center: [1, 1], diameter: 0.2, topDepth: 0, bottomDepth: 0.25, through: true }] });
    const ok = lightenSourceFromReport({ id: "j", name: "n", material: "al6061" }, rep);
    expect("error" in ok).toBe(false);
    expect(lightenSourceFromReport({ id: "j", name: "n", material: "polycarbonate" }, rep)).toEqual({ error: expect.stringContaining("Polycarbonate") });
    expect(lightenSourceFromReport({ id: "j", name: "n", material: "al6061_tube" }, tubeReport())).toEqual({ error: expect.stringContaining("tube") });
  });

  test("plateBuildRequest passes the schema", () => {
    const src = mkPlate("bearing");
    const params = defaultPlateParams(src, "truss");
    const res = buildPlatePockets(src, params, autoLayout(src, params));
    const req = plateBuildRequest(res);
    expect(buildRequestSchema.safeParse(req).success).toBe(true);
    expect(buildRequestSegments(req)).toBeLessThanOrEqual(LIGHTEN_LIMITS.maxSegments);
    void loopPoly;
  });
});

describe("tube generator", () => {
  const withPattern = (spec: TubeSpec, pattern: TubeSpec["faces"][number]["pattern"], faces?: ("top" | "front" | "bottom" | "back")[]): TubeSpec => ({
    ...spec,
    faces: spec.faces.filter((f) => !faces || faces.includes(f.face)).map((f) => ({ ...f, pattern, startOffset: 1, endOffset: 1 })),
  });

  test("default 2x1 x 30: grid holes on the 1/2 in grid, clamps are only a note (holes may sit at a clamp), odd clamps, schema valid", () => {
    const spec = defaultTubeSpec("2x1", 30);
    expect(tubeSpecSchema.safeParse(spec).success).toBe(true);
    expect(spec.clampX.length).toBe(3);
    for (const cx of spec.clampX) expect(cx % 2).toBe(1);
    const res = buildTube(spec);
    expect(errors(res)).toEqual([]);
    expect(res.flipOrder.map((f) => f.face)).toEqual(["top", "front", "bottom", "back"]);
    const top = res.faces.find((f) => f.face === "top")!;
    const front = res.faces.find((f) => f.face === "front")!;
    expect(new Set(top.holes.map((h) => h.center[1]))).toEqual(new Set([0.5, 1, 1.5]));
    expect(new Set(front.holes.map((h) => h.center[1]))).toEqual(new Set([0.5]));
    for (const h of top.holes) {
      expect((h.center[0] / 0.5) % 1).toBe(0);
      expect(h.center[0]).toBeGreaterThanOrEqual(0.5);
      expect(h.center[0]).toBeLessThanOrEqual(30 - 1);
    }
    expect(res.clampGaps).toEqual([]);
    // the whole usable range is cut: a hole sits at the first clamp
    expect(top.holes.some((h) => Math.abs(h.center[0] - spec.clampX[0]!) < 0.01)).toBe(true);
    expect(buildRequestSchema.safeParse(tubeBuildRequest(spec, res)).success).toBe(true);
  });

  test("clamps: 2 up to 24 in, 3 beyond, odd inches, spaced", () => {
    const f = defaultTubeSpec("2x1", 20).faces;
    expect(defaultClampX(24, f).length).toBe(2);
    const three = defaultClampX(40, f);
    expect(three.length).toBe(3);
    for (const cx of three) expect(cx % 2).toBe(1);
    expect(three[1]! - three[0]!).toBeGreaterThanOrEqual(8);
    expect(three[2]! - three[1]!).toBeGreaterThanOrEqual(8);
  });

  test("circles, slots, triangles on a 2 in face: webs hold, edge margin respected", () => {
    const base = defaultTubeSpec("2x1", 30);
    for (const pattern of [
      { kind: "circles" as const, diameter: 1, pitch: 1.5 },
      { kind: "slots" as const, width: 0.5, length: 2, pitch: 2.6 },
      { kind: "triangles" as const, rib: 0.2, fillet: 0.125, pitch: 1.5 },
    ]) {
      const res = buildTube(withPattern(base, pattern, ["top", "bottom"]));
      expect(errors(res)).toEqual([]);
      expect(res.stats.minRib ?? 0).toBeGreaterThanOrEqual(LIGHTEN_MIN.rib);
      expect(res.stats.pocketCount).toBeGreaterThan(4);
      for (const f of res.faces) {
        for (const h of f.holes) expect(h.center[1] - h.diameter / 2).toBeGreaterThanOrEqual(0.125 - 1e-9);
        for (const l of f.loops) {
          expect(loopIsContinuous(l)).toBe(true);
          expect(l.bbox[1]).toBeGreaterThanOrEqual(0.125 - 1e-6);
          expect(l.bbox[3]).toBeLessThanOrEqual(f.faceWidth - 0.125 + 1e-6);
        }
      }
    }
  });

  test("phase 7 patterns on a 2 in face and a 1 in face: webs hold, loops continuous, inside the margins, spec schema valid", () => {
    const base = defaultTubeSpec("2x1", 30);
    const patterns = [
      ...(["diamonds", "x_truss", "chevrons", "double_triangles", "nested_triangles"] as const).map((kind) => ({ kind, rib: 0.2, fillet: 0.125, pitch: kind === "nested_triangles" ? 3 : 1.5 })),
      { kind: "stagger_circles" as const, diameter: 0.5, pitch: 1 },
      { kind: "bore_grid" as const, boreDiameter: 1.125, borePitch: 2, holeDiameter: 0.201, rows: 3 },
    ];
    for (const pattern of patterns) {
      const spec = withPattern(base, pattern, ["top", "front"]);
      expect(tubeSpecSchema.safeParse(spec).success).toBe(true);
      const res = buildTube(spec);
      const top = res.faces.find((f) => f.face === "top")!;
      expect(top.holes.length + top.loops.length).toBeGreaterThan(3);
      if (pattern.kind === "stagger_circles" || pattern.kind === "bore_grid") {
        // nothing but circles: checked against the margins below
        expect(top.loops).toEqual([]);
      }
      for (const f of res.faces) {
        for (const h of f.holes) {
          expect(h.center[1] - h.diameter / 2).toBeGreaterThanOrEqual(0.125 - 1e-9);
          expect(h.center[1] + h.diameter / 2).toBeLessThanOrEqual(f.faceWidth - 0.125 + 1e-9);
        }
        for (const l of f.loops) {
          expect(loopIsContinuous(l)).toBe(true);
          expect(l.bbox[1]).toBeGreaterThanOrEqual(0.125 - 1e-6);
          expect(l.bbox[3]).toBeLessThanOrEqual(f.faceWidth - 0.125 + 1e-6);
        }
      }
      if (pattern.kind !== "bore_grid") expect(res.stats.minRib ?? 1).toBeGreaterThanOrEqual(LIGHTEN_MIN.rib - 0.001);
      expect(buildRequestSchema.safeParse(tubeBuildRequest(spec, res)).success).toBe(true);
    }
  });

  test("bore_grid: bores on the centreline, small holes keep a rib off every bore", () => {
    const spec = withPattern(defaultTubeSpec("2x1", 30), { kind: "bore_grid", boreDiameter: 1.125, borePitch: 2, holeDiameter: 0.201, rows: 3 }, ["top"]);
    const res = buildTube(spec);
    expect(errors(res)).toEqual([]);
    const holes = res.faces[0]!.holes;
    const bores = holes.filter((h) => h.diameter === 1.125);
    const small = holes.filter((h) => h.diameter !== 1.125);
    expect(bores.length).toBeGreaterThan(5);
    expect(small.length).toBeGreaterThan(5);
    for (const b of bores) expect(b.center[1]).toBe(1);
    for (const h of small) for (const b of bores) expect(Math.hypot(h.center[0] - b.center[0], h.center[1] - b.center[1]) - 0.5625 - h.diameter / 2).toBeGreaterThanOrEqual(LIGHTEN_MIN.rib - 1e-6);
  });

  test("errors: too wide, thin web, too long; warnings: 1/16 wall, 1 in faces", () => {
    const base = defaultTubeSpec("2x1", 30);
    expect(errors(buildTube(withPattern(base, { kind: "circles", diameter: 2, pitch: 3 })))).toContain("feature_too_wide");
    expect(errors(buildTube(withPattern(base, { kind: "circles", diameter: 1, pitch: 1.1 })))).toContain("web_thin");
    expect(errors(buildTube({ ...base, length: 47.5 }))).toContain("spec_invalid");
    const thin = buildTube({ ...withPattern(base, { kind: "circles", diameter: 1, pitch: 1.6 }, ["top"]), wall: 0.0625 });
    expect(thin.issues.map((i) => i.code)).toContain("thin_wall_lightening");
    const narrow = buildTube(withPattern(base, { kind: "slots", width: 0.4, length: 1.5, pitch: 2.2 }, ["front"]));
    expect(narrow.issues.map((i) => i.code)).toContain("narrow_face");
    expect(narrow.issues.map((i) => i.code)).toContain("no_fea");
  });

  test("flip order: only faces with features, each says which face is up and which is on the fence", () => {
    const spec = { ...defaultTubeSpec("2x1", 30), faces: defaultTubeSpec("2x1", 30).faces.filter((f) => f.face === "back" || f.face === "bottom") };
    const res = buildTube(spec);
    expect(res.flipOrder.map((f) => f.face)).toEqual(["bottom", "back"]);
    expect(res.flipOrder[0]!.instruction).toContain("BACK face against the fence");
    expect(res.flipOrder[1]!.instruction).toContain("TOP face against the fence");
    expect(res.flipOrder[1]!.instruction).toContain("quarter turn");
  });

  test("MACHINE keep-outs hold", () => {
    const res = buildTube({ ...defaultTubeSpec("1x1", 12), faces: defaultTubeSpec("1x1", 12).faces.map((f) => ({ ...f, startOffset: 0, endOffset: 0 })) });
    for (const f of res.faces) for (const h of f.holes) {
      expect(h.center[0]).toBeGreaterThanOrEqual(MACHINE.tubeKeepOutStart);
      expect(h.center[0]).toBeLessThanOrEqual(12 - MACHINE.tubeKeepOutEnd);
    }
  });
});

describe("vendor tube presets", () => {
  test("every preset builds a valid tube on 2x1 without errors, and says what is unverified", async () => {
    const { VENDOR_TUBES, vendorTubeFaces } = await import("./vendorTubes");
    for (const v of VENDOR_TUBES) {
      expect(v.sources.length).toBeGreaterThan(0);
      expect(v.measured || v.unverified.length > 0).toBe(true);
      const base = defaultTubeSpec("2x1", 30);
      const spec = { ...base, faces: vendorTubeFaces(v.id, base) };
      expect(tubeSpecSchema.safeParse(spec).success).toBe(true);
      const res = buildTube(spec);
      expect(errors(res)).toEqual([]);
      expect(res.faces.length).toBe(4);
    }
  });
});
