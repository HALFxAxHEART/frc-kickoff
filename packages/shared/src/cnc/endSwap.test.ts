/**
 * END-SWAP (phase 8 fix): holes in the last MACHINE.tubeKeepOutEnd of a tube are cut in their own programs after the tube
 * is turned end for end, so they are measured from the stop. These tests cover the face mapping, the CAM split, the
 * mirrored coordinates, the checker, and the generator -> CAM path for plugs on both ends (1 and 2 bolts, 2x1 and 1x1).
 */
import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { generateCamPlan } from "./cam/index";
import { buildTube, defaultTubeSpec } from "./lighten/index";
import type { TubeSpec } from "./lighten/contract";
import type { TubeFaceName } from "./report";
import { hole, tubeReport } from "./testFactory";
import { DEFAULT_FIT_OFFSETS } from "./types";
import type { CamOptions } from "./types";
import { endSwapPoint, isFarEndX, TUBE_FACE_ORDER, tubeStepFence, tubeStepInstruction, tubeSteps } from "./tubeSetup";
import { checkGcode } from "./verify/gcode";

setDefaultTimeout(180_000);
const opts: CamOptions = { material: "al6061_tube", fits: DEFAULT_FIT_OFFSETS, spotSmallHoles: false, jobName: "t" };

/** Rigid-body model. Tube frame: X along, Y across (fence side is world Y = 0, so the face with world normal -Y is against the fence), Z up. */
type V = [number, number, number];
const NORMAL: Record<TubeFaceName, V> = { top: [0, 0, 1], front: [0, -1, 0], bottom: [0, 0, -1], back: [0, 1, 0] };
const rollX = (v: V, quarters: number): V => {
  let [x, y, z] = v;
  for (let i = 0; i < quarters; i++) [y, z] = [-z, y];
  return [x, y, z];
};
const rotZ180 = (v: V): V => [-v[0] + 0, -v[1] + 0, v[2]];
const same = (a: V, b: V): boolean => a.every((c, i) => Math.abs(c - b[i]!) < 1e-9);
const faceWithWorldNormal = (n: V, quarters: number, turn: (v: V) => V): TubeFaceName =>
  TUBE_FACE_ORDER.find((f) => same(turn(rollX(NORMAL[f], quarters)), n)) as TubeFaceName;

describe("end-swap face mapping (rigid body, not the formula)", () => {
  test("a half turn about the vertical axis keeps the face up and puts the opposite face against the fence", () => {
    for (const face of TUBE_FACE_ORDER) {
      const quarters = [0, 1, 2, 3].find((q) => same(rollX(NORMAL[face], q), [0, 0, 1])) as number;
      const nearFence = faceWithWorldNormal([0, -1, 0], quarters, (v) => v);
      expect(nearFence).toBe(tubeStepFence({ face, farEnd: false }));
      expect(faceWithWorldNormal([0, 0, 1], quarters, rotZ180)).toBe(face); // still up
      const farFence = faceWithWorldNormal([0, -1, 0], quarters, rotZ180);
      expect(farFence).toBe(tubeStepFence({ face, farEnd: true }));
      expect(farFence).not.toBe(nearFence);
      expect(tubeStepFence({ face, farEnd: true })).toBe(({ top: "back", front: "top", bottom: "front", back: "bottom" } as const)[face]);
    }
  });
  test("front and back swap across the fence for a flat face", () => {
    expect(tubeStepFence({ face: "top", farEnd: false })).toBe("front");
    expect(tubeStepFence({ face: "top", farEnd: true })).toBe("back");
  });
  test("a point mirrors along x and across y, and mirroring twice is the identity", () => {
    expect(endSwapPoint([11.5, 0.5], 12, 2)).toEqual([0.5, 1.5]);
    expect(endSwapPoint(endSwapPoint([3.2, 0.7], 12, 2), 12, 2)).toEqual([3.2, 0.7]);
    expect(isFarEndX(11.5, 12)).toBe(true);
    expect(isFarEndX(11, 12)).toBe(false);
  });
  test("steps: near faces in ring order, then far faces top, back, bottom, front", () => {
    expect(tubeSteps(["back", "top"], ["front", "top", "bottom"]).map((s) => `${s.face}${s.farEnd ? "*" : ""}`)).toEqual(["top", "back", "top*", "bottom*", "front*"]);
  });
  test("instructions: the end-swap is named, with the face mapping", () => {
    const t = tubeStepInstruction({ face: "top", farEnd: true }, { face: "top", farEnd: false });
    expect(t).toContain("END-SWAP");
    expect(t).toContain("VERTICAL axis");
    expect(t).toContain("BACK face is now against the fence");
    expect(t).not.toContain("quarter");
    const f = tubeStepInstruction({ face: "back", farEnd: true }, { face: "top", farEnd: true });
    expect(f).toContain("far end still on the stop");
    expect(tubeStepInstruction({ face: "front", farEnd: true }, { face: "back", farEnd: false })).toContain("END-SWAP");
    expect(tubeStepInstruction({ face: "top", farEnd: true }, null)).toContain("FAR end");
  });
});

describe("CAM: far-end holes run after the end-swap and are measured from the stop", () => {
  const feats = (holes: ReturnType<typeof hole>[]) => ({ holes, cutouts: [], pockets: [], insideCorners: [], webs: [] });
  test("a near and a far hole make two programs, the far one mirrored, no keep-out warning, checker passes", () => {
    const rep = tubeReport({ length: 12, faces: [{ face: "top", faceWidth: 2, features: feats([hole("n", 0.5, 0.5, 0.201, 0.0625), hole("f", 11.5, 0.5, 0.201, 0.0625), hole("g", 6, 1, 0.201, 0.0625)]) }] });
    const plan = generateCamPlan(rep, opts);
    expect(plan.result.ok).toBe(true);
    expect(plan.result.findings.some((f) => f.code === "tube_keepout")).toBe(false);
    expect(plan.result.programs.map((p) => p.setup)).toEqual(["top", "top (far end)"]);
    expect(plan.result.programs[1]!.filename).toBe("t-top-farend.ngc");
    const far = plan.result.programs[1]!;
    expect(far.gcode).toContain("FAR END");
    expect(far.gcode).toContain("TOP FACE UP, BACK FACE AGAINST THE FENCE, FAR END AGAINST THE STOP");
    expect(far.gcode).toContain("AFTER END-SWAP");
    expect(far.gcode).toContain("HOLE F DIA 0.201");
    expect(far.gcode).not.toContain("HOLE N ");
    expect(plan.result.programs[0]!.gcode).not.toContain("HOLE F ");
    expect(far.setupNotes[0]).toContain("FAR end");
    // the far hole (centre x 11.5, y 0.5) is cut at x = 0.5, y = 1.5 in the far program
    const pts = plan.specs[1]!.regions[0]!.polygon;
    const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length;
    const cy = pts.reduce((a, p) => a + p[1], 0) / pts.length;
    expect(cx).toBeCloseTo(0.5, 2);
    expect(cy).toBeCloseTo(1.5, 2);
    plan.result.programs.forEach((p, i) => expect(checkGcode(p.gcode, plan.specs[i]!).errors).toEqual([]));
  });
  test("a start-end hole in the first 0.5 in still warns (keep-out not relaxed)", () => {
    const rep = tubeReport({ length: 12, faces: [{ face: "top", faceWidth: 2, features: feats([hole("e", 0.3, 1, 0.201, 0.0625)]) }] });
    expect(generateCamPlan(rep, opts).result.findings.some((f) => f.code === "tube_keepout")).toBe(true);
  });
  test("a face with only far-end holes has just the far program; order is near faces, then far faces", () => {
    const rep = tubeReport({
      length: 12,
      faces: [
        { face: "bottom", faceWidth: 2, features: feats([hole("f", 11.5, 1, 0.201, 0.0625)]) },
        { face: "back", faceWidth: 1, features: feats([hole("b", 6, 0.5, 0.201, 0.0625), hole("bf", 11.5, 0.5, 0.201, 0.0625)]) },
        { face: "top", faceWidth: 2, features: feats([hole("t", 6, 1, 0.201, 0.0625), hole("tf", 11.5, 1, 0.201, 0.0625)]) },
      ],
    });
    const plan = generateCamPlan(rep, opts);
    expect(plan.result.programs.map((p) => p.setup)).toEqual(["top", "back", "top (far end)", "back (far end)", "bottom (far end)"]);
    expect(plan.result.programs[2]!.setupNotes[0]).toContain("END-SWAP");
    expect(plan.result.findings.some((f) => f.code === "tube_keepout")).toBe(false);
  });
});

describe("generator default plugs: clean CAM verdict (no tube_keepout), 2x1 and 1x1, 1 and 2 bolts, both ends", () => {
  const holesOf = (face: { holes: { center: [number, number]; diameter: number }[] }, wall: number) => face.holes.map((h, i) => hole(`h${i}`, h.center[0], h.center[1], h.diameter, wall));
  for (const size of ["2x1", "1x1"] as const) {
    for (const bolts of [1, 2] as const) {
      test(`${size}, ${bolts} bolt${bolts === 2 ? "s" : ""}`, () => {
        const base = defaultTubeSpec(size, 24);
        const spec: TubeSpec = { ...base, plugs: { start: { on: true, faces: ["top", "bottom"], bolts }, end: { on: true, faces: ["top", "bottom"], bolts } } };
        const res = buildTube(spec);
        expect(res.issues.filter((i) => i.severity === "error")).toEqual([]);
        const far = res.flipOrder.filter((s) => s.farEnd);
        expect(far.length).toBeGreaterThan(0);
        expect(res.flipOrder.find((s) => s.farEnd)!.instruction).toContain("END-SWAP");
        const rep = tubeReport({
          length: spec.length,
          width: spec.width,
          height: spec.height,
          wall: spec.wall,
          faces: res.faces.map((f) => ({ face: f.face, faceWidth: f.faceWidth, features: { holes: holesOf(f, spec.wall), cutouts: [], pockets: [], insideCorners: [], webs: [] } })),
        });
        const plan = generateCamPlan(rep, opts);
        expect(plan.result.findings.filter((f) => f.severity === "error")).toEqual([]);
        expect(plan.result.findings.some((f) => f.code === "tube_keepout")).toBe(false);
        // the CAM's program list is the generator's run order
        const camList = plan.result.programs.map((p) => p.setup.replace(" (far end)", "*"));
        expect(camList).toEqual(res.flipOrder.map((s) => `${s.face}${s.farEnd ? "*" : ""}`));
        // every plug hole of the far end is cut 0.5 in from the stop
        const farProgs = plan.result.programs.filter((p) => p.setup.includes("far end"));
        for (const p of farProgs) expect(p.gcode).toMatch(/HOLE H\d+ DIA 0\.201/);
        plan.result.programs.forEach((p, i) => expect(checkGcode(p.gcode, plan.specs[i]!).errors).toEqual([]));
      });
    }
  }
});
