import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { checkPart, checkPartWith, cornerLeftDepth } from "./rules";
import { reportSchema } from "./report";
import type { Cutout, GeometryReport, Pocket } from "./report";
import { hole, plateReport, rectLoop, tubeReport } from "./testFactory";

const codes = (r: ReturnType<typeof checkPart>): string[] => r.findings.map((f) => f.code);
const fixture = (n: string): GeometryReport => reportSchema.parse(JSON.parse(readFileSync(join(import.meta.dir, "fixtures", n), "utf8")));

describe("verdicts and fixtures", () => {
  test("simple plate passes", () => expect(checkPart(fixture("plate-simple.json"), "al6061").verdict).toBe("pass"));
  test("unreadable file is an error with a STEP fix", () => {
    const r = checkPart(fixture("unreadable.json"), "al6061");
    expect(r.verdict).toBe("cannot_machine");
    expect(r.findings[0]?.fix).toContain("STEP");
  });
  test("side hole blocker has a fix", () => {
    const r = checkPart(fixture("not-machinable-side-hole.json"), "al6061");
    expect(r.verdict).toBe("cannot_machine");
    expect(r.findings[0]?.code).toBe("not_machinable_side_hole".replace("side_hole", "side_feature"));
    expect(r.findings[0]?.fix).toContain("Drill it by hand");
  });
  test("every error has a fix", () => {
    for (const n of ["not-machinable-side-hole.json", "unreadable.json"]) for (const f of checkPart(fixture(n), "al6061").findings) expect(f.fix).not.toBeNull();
  });
  test("tube fixture passes with a multi-face info", () => {
    const r = checkPart(fixture("tube-2x1.json"), "al6061_tube");
    expect(r.verdict).toBe("pass");
    expect(codes(r)).toContain("tube_multi_face");
  });
});

describe("thickness and size", () => {
  test("stock thickness ok / non-stock warns", () => {
    expect(codes(checkPart(plateReport({ t: 0.125 }), "al6061"))).not.toContain("thickness_nonstock");
    expect(codes(checkPart(plateReport({ t: 0.19 }), "al6061"))).toContain("thickness_nonstock");
  });
  test("plastic 3/8 is stock, aluminum 3/8 is not", () => {
    expect(codes(checkPart(plateReport({ t: 0.375 }), "hdpe"))).not.toContain("thickness_nonstock");
    expect(codes(checkPart(plateReport({ t: 0.375 }), "al6061"))).toContain("thickness_nonstock");
  });
  test("metric plywood is stock", () => expect(codes(checkPart(plateReport({ t: 0.236 }), "plywood"))).not.toContain("thickness_nonstock"));
  test("thicker than the flute is an error", () => {
    const r = checkPart(plateReport({ t: 0.75 }), "plywood");
    expect(codes(r)).toContain("thickness_too_thick");
    expect(r.verdict).toBe("cannot_machine");
  });
  test("size: fits at the limit, fails 0.01 over, suggests rotating", () => {
    expect(codes(checkPart(plateReport({ w: 44.75, h: 46.75 }), "al6061"))).not.toContain("part_too_big");
    expect(codes(checkPart(plateReport({ w: 44.76, h: 46.75 }), "al6061"))).toContain("part_too_big");
    const rot = checkPart(plateReport({ w: 46, h: 10 }), "al6061").findings.find((f) => f.code === "part_too_big");
    expect(rot?.fix).toContain("Rotate");
  });
});

describe("inside corners", () => {
  const corner = (radius: number, featureId = "outline") => ({ featureId, at: [1, 1] as [number, number], radius, angleDeg: 90 });
  test("sharp corner is an error with a fix", () => {
    const r = checkPart(plateReport({ corners: [corner(0)] }), "al6061");
    expect(codes(r)).toContain("inside_corner_too_sharp");
    expect(r.findings[0]?.fix).toContain("dog-bone");
  });
  test("0.07 warns, 0.10 is fine", () => {
    expect(codes(checkPart(plateReport({ corners: [corner(0.07)] }), "al6061"))).toContain("inside_corner_small");
    expect(codes(checkPart(plateReport({ corners: [corner(0.1)] }), "al6061"))).toEqual([]);
  });
  test("hex and spline corners are info, a plain cutout corner is an error", () => {
    const mk = (hint: Cutout["hint"]): Cutout => ({ id: "c1", loop: rectLoop(1, 1, 2, 2, false), topDepth: 0, hint, size: 0.5 });
    expect(codes(checkPart(plateReport({ cutouts: [mk("hex")], corners: [corner(0, "c1")] }), "al6061"))).toEqual(["router_fit_corners"]);
    expect(codes(checkPart(plateReport({ cutouts: [mk("spline")], corners: [corner(0, "c1")] }), "al6061"))).toEqual(["router_fit_corners"]);
    expect(codes(checkPart(plateReport({ cutouts: [mk("rect")], corners: [corner(0, "c1")] }), "al6061"))).toEqual(["inside_corner_too_sharp"]);
  });
  test("sharp corner by void angle: 90 error, 135 info (~0.005 in), 165 nothing", () => {
    const at = (angleDeg: number) => ({ featureId: "outline", at: [1, 1] as [number, number], radius: 0, angleDeg });
    expect(codes(checkPart(plateReport({ corners: [at(90)] }), "al6061"))).toEqual(["inside_corner_too_sharp"]);
    expect(codes(checkPart(plateReport({ corners: [at(100)] }), "al6061"))).toEqual(["inside_corner_too_sharp"]);
    const r135 = checkPart(plateReport({ corners: [at(135)] }), "al6061");
    expect(codes(r135)).toEqual(["inside_corner_rounded"]);
    expect(r135.verdict).toBe("pass");
    expect(r135.findings[0]!.message).toContain("0.005");
    expect(cornerLeftDepth(135)).toBeCloseTo(0.00515, 4);
    expect(codes(checkPart(plateReport({ corners: [at(165)] }), "al6061"))).toEqual([]);
  });
  test("radius 0.07 still warns at any angle", () => {
    expect(codes(checkPart(plateReport({ corners: [{ featureId: "outline", at: [1, 1], radius: 0.07, angleDeg: 150 }] }), "al6061"))).toEqual(["inside_corner_small"]);
  });
  test("several corners in one feature give one finding", () => {
    const r = checkPart(plateReport({ corners: [corner(0), corner(0), corner(0.01)] }), "al6061");
    expect(r.findings.filter((f) => f.code === "inside_corner_too_sharp").length).toBe(1);
  });
});

describe("holes", () => {
  const one = (d: number, mat: "al6061" = "al6061") => checkPart(plateReport({ holes: [hole("h", 2, 1, d)] }), mat);
  test("standard sizes pass", () => {
    for (const d of [0.201, 0.266, 0.177, 0.196, 0.166, 1.125, 0.2025]) expect(codes(one(d))).toEqual([]);
  });
  test("under 0.140 is an error with a hand-drill fix", () => {
    const r = one(0.13);
    expect(codes(r)).toEqual(["hole_too_small"]);
    expect(r.findings[0]?.fix).toContain("Drill it by hand");
  });
  test("spotSmallHoles changes the fix text", () => {
    const r = checkPartWith(plateReport({ holes: [hole("h", 2, 1, 0.13)] }), "al6061", { spotSmallHoles: true });
    expect(r.findings[0]?.fix).toContain("spots");
  });
  test("tap drills are info", () => expect(codes(one(0.159))).toEqual(["hole_tap_drill"]));
  test("10-24 tap drill is a warning that says use 10-32", () => {
    const r = one(0.149);
    expect(codes(r)).toEqual(["hole_10_24"]);
    expect(r.findings[0]?.fix).toContain("10-32");
  });
  test("close fit 0.190 says use 0.201", () => {
    const r = one(0.19);
    expect(codes(r)).toEqual(["hole_close_fit"]);
    expect(r.findings[0]?.fix).toContain("0.201");
  });
  test("odd size names the closest standard", () => {
    const r = one(0.23);
    expect(codes(r)).toEqual(["hole_nonstandard"]);
    expect(r.findings[0]?.message).toContain("closest standard");
  });
  test("big shaft/motor holes are not flagged", () => expect(codes(one(0.5))).toEqual([]));
});

describe("webs", () => {
  const web = (between: [string, string], width: number) => ({ between, width, a: [0, 0] as [number, number], b: [0, width] as [number, number] });
  const holes = [hole("bolt", 1, 1, 0.201), hole("bear", 3, 1, 1.125)];
  const run = (between: [string, string], width: number) => codes(checkPart(plateReport({ holes, webs: [web(between, width)] }), "al6061"));
  test("rib >= 0.14 ok, below warns", () => {
    expect(run(["c1", "c2"], 0.14)).toEqual([]);
    expect(run(["c1", "c2"], 0.13)).toEqual(["web_rib_thin"]);
  });
  test("border >= 0.125", () => {
    expect(run(["outline", "c1"], 0.125)).toEqual([]);
    expect(run(["outline", "c1"], 0.1)).toEqual(["web_border_thin"]);
  });
  test("bearing ring >= 0.20", () => {
    expect(run(["bear", "c1"], 0.2)).toEqual([]);
    expect(run(["bear", "c1"], 0.19)).toEqual(["web_ring_thin"]);
  });
  test("bolt boss >= 0.30, and it beats the border rule at the edge", () => {
    expect(run(["bolt", "c1"], 0.3)).toEqual([]);
    expect(run(["bolt", "c1"], 0.25)).toEqual(["web_boss_thin"]);
    expect(run(["outline", "bolt"], 0.25)).toEqual(["web_boss_thin"]);
  });
  test("under 0.06 is an error", () => {
    const r = checkPart(plateReport({ holes, webs: [web(["c1", "c2"], 0.05)] }), "al6061");
    expect(codes(r)).toEqual(["web_breaks"]);
    expect(r.verdict).toBe("cannot_machine");
  });
});

describe("pockets", () => {
  const pocket = (depth: number): Pocket => ({ id: "p1", boundary: rectLoop(1, 1, 2, 2), islands: [], depth, topDepth: 0 });
  test("floor thinner than 0.03 warns", () => {
    expect(codes(checkPart(plateReport({ pockets: [pocket(0.2)] }), "al6061"))).toEqual([]);
    expect(codes(checkPart(plateReport({ pockets: [pocket(0.235)] }), "al6061"))).toEqual(["pocket_floor_thin"]);
  });
  test("pocket in polycarbonate warns", () => {
    expect(codes(checkPart(plateReport({ pockets: [pocket(0.1)] }), "polycarbonate"))).toContain("pocket_in_polycarbonate");
    expect(codes(checkPart(plateReport({ pockets: [pocket(0.1)] }), "hdpe"))).not.toContain("pocket_in_polycarbonate");
  });
  test("pocket deeper than 0.70 is an error", () => {
    expect(codes(checkPart(plateReport({ t: 0.75, pockets: [pocket(0.72)] }), "plywood"))).toContain("pocket_too_deep");
  });
});

describe("tube", () => {
  test("clean 2x1 tube passes", () => expect(checkPart(tubeReport(), "al6061_tube").verdict).toBe("pass"));
  test("profile 3x1 warns", () => expect(codes(checkPart(tubeReport({ width: 3 }), "al6061_tube"))).toContain("tube_profile"));
  test("1x1 is fine", () => expect(codes(checkPart(tubeReport({ width: 1 }), "al6061_tube"))).not.toContain("tube_profile"));
  test("holes off the 1/2 grid warn", () => {
    const r = tubeReport();
    r.tube!.faces[0]!.features.holes[0]!.center = [2.2, 1];
    expect(codes(checkPart(r, "al6061_tube"))).toContain("tube_off_grid");
  });
  test("lightening holes (0.3 in and up) need no grid", () => {
    const r = tubeReport();
    r.tube!.faces[0]!.features.holes[0] = hole("big", 2.2, 1, 0.75, 0.0625);
    expect(codes(checkPart(r, "al6061_tube"))).not.toContain("tube_off_grid");
  });
  test("angled ends / end features warn with saw advice", () => {
    const r = checkPart(tubeReport({ ends: "angled" }), "al6061_tube");
    expect(codes(r)).toContain("tube_ends");
    expect(r.findings.find((f) => f.code === "tube_ends")?.fix).toContain("Saw");
    expect(codes(checkPart(tubeReport({ endFeatures: 2 }), "al6061_tube"))).toContain("tube_ends");
  });
  test("wall over 1/8 warns", () => expect(codes(checkPart(tubeReport({ wall: 0.25 }), "al6061_tube"))).toContain("tube_wall_thick"));
  test("material mismatch both ways", () => {
    expect(codes(checkPart(tubeReport(), "al6061"))).toEqual(["material_mismatch"]);
    expect(codes(checkPart(plateReport(), "al6061_tube"))).toEqual(["material_mismatch"]);
    expect(checkPart(plateReport(), "al6061_tube").findings[0]?.fix).toContain("plate");
  });
  test("features on two faces give an info", () => {
    const r = tubeReport();
    r.tube!.faces.push({ face: "front", faceWidth: 1, features: { holes: [hole("f1", 6, 0.5, 0.266, 0.0625)], cutouts: [], pockets: [], insideCorners: [], webs: [] } });
    expect(codes(checkPart(r, "al6061_tube"))).toContain("tube_multi_face");
  });
});
