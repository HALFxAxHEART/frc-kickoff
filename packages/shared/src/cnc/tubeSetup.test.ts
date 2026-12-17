import { describe, expect, test } from "bun:test";
import type { Tube } from "./report";
import { generateCamPlan } from "./cam/index";
import { DEFAULT_FIT_OFFSETS } from "./types";
import type { CamOptions } from "./types";
import { hole, tubeReport } from "./testFactory";
import { sortTubeFaces, TUBE_FACE_ORDER, TUBE_FENCE_FACE, tubeFlipInstruction, tubeSetupInstruction } from "./tubeSetup";

const features = (x: number) => ({ holes: [hole("h", x, 0.5, 0.201, 0.0625)], cutouts: [], pockets: [], insideCorners: [], webs: [] });

describe("tube setup (shared by the CAM and the generator)", () => {
  test("the fence face of each face is the next face in the ring", () => {
    TUBE_FACE_ORDER.forEach((f, i) => expect<string>(TUBE_FENCE_FACE[f]).toBe(TUBE_FACE_ORDER[(i + 1) % 4] as string));
  });
  test("instruction names the face up and the face against the fence", () => {
    expect(tubeSetupInstruction("front")).toContain("the FRONT face (a 1 in side of a 2x1) UP");
    expect(tubeSetupInstruction("front")).toContain("BOTTOM face against the fence");
    expect(tubeSetupInstruction("bottom")).toContain("BACK face against the fence");
  });
  test("the next program is a quarter turn, skipping a face is a half turn", () => {
    expect(tubeFlipInstruction("front", "top")).toContain("quarter turn");
    expect(tubeFlipInstruction("bottom", "top")).toContain("half turn");
    expect(tubeFlipInstruction("top", null)).toBe(tubeSetupInstruction("top"));
  });
  test("sortTubeFaces gives top, front, bottom, back", () => {
    expect(sortTubeFaces([{ face: "back" }, { face: "top" }, { face: "bottom" }, { face: "front" }]).map((f) => f.face)).toEqual(["top", "front", "bottom", "back"]);
  });
  test("the CAM runs the programs in that order and the setup notes use the shared text", () => {
    const tube: Partial<Tube> = {
      length: 12,
      faces: [
        { face: "back", faceWidth: 1, features: features(4) },
        { face: "bottom", faceWidth: 2, features: features(4) },
        { face: "front", faceWidth: 1, features: features(4) },
        { face: "top", faceWidth: 2, features: features(4) },
      ],
    };
    const opts: CamOptions = { material: "al6061_tube", jobName: "t", fits: DEFAULT_FIT_OFFSETS, spotSmallHoles: false };
    const progs = generateCamPlan(tubeReport(tube), opts).result.programs;
    expect(progs.map((p) => p.setup)).toEqual(["top", "front", "bottom", "back"]);
    expect(progs[0]!.setupNotes[0]).toBe(tubeSetupInstruction("top"));
    expect(progs[1]!.setupNotes[0]).toContain(tubeSetupInstruction("front"));
    expect(progs[1]!.setupNotes[0]).toContain("quarter turn");
    expect(progs[1]!.gcode).toContain("(FRONT FACE UP, BOTTOM FACE AGAINST THE FENCE, START END AGAINST THE STOP)");
  });
});
