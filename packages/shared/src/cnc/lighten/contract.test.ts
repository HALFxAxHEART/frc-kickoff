// Contract check for the BuildRequest sent to the geometry worker: every good fixture must parse with the Zod
// schema, every bad-* fixture must be refused. apps/geometry/tests/test_build_request.py checks the same files with
// the Pydantic model (which is a little stricter: closed chains, finite numbers, arc radii, extra fields).
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { buildRequestSchema, buildRequestSegments, LIGHTEN_LIMITS } from "./contract";

const dir = join(import.meta.dir, "fixtures");
const names = readdirSync(dir).filter((f) => f.endsWith(".json"));

function read(name: string): unknown {
  return JSON.parse(readFileSync(join(dir, name), "utf8"));
}

describe("build request fixtures", () => {
  for (const name of names.filter((n) => !n.startsWith("bad-"))) {
    test(`${name} is accepted`, () => {
      const data = read(name);
      const parsed = buildRequestSchema.safeParse(data);
      if (!parsed.success) throw new Error(JSON.stringify(parsed.error.issues, null, 1));
      expect(parsed.data).toEqual(data as typeof parsed.data);
    });
  }
  for (const name of names.filter((n) => n.startsWith("bad-"))) {
    test(`${name} is refused`, () => {
      expect(buildRequestSchema.safeParse(read(name)).success).toBe(false);
    });
  }

  test("there are good and bad fixtures to check", () => {
    expect(names.filter((n) => !n.startsWith("bad-")).length).toBeGreaterThanOrEqual(2);
    expect(names.filter((n) => n.startsWith("bad-")).length).toBeGreaterThanOrEqual(5);
  });

  test("the caps are enforced", () => {
    const good = read("plate-cut-two-pockets.json") as { cuts: unknown[] };
    const many = { ...good, cuts: Array.from({ length: LIGHTEN_LIMITS.maxPockets + 1 }, () => good.cuts[0]) };
    expect(buildRequestSchema.safeParse(many).success).toBe(false);
    const tube = read("tube-2x1-four-faces.json") as { faces: { holes: unknown[] }[] };
    const hole = tube.faces[0]?.holes[0];
    const holes = Array.from({ length: LIGHTEN_LIMITS.maxTubeFeaturesPerFace + 1 }, () => hole);
    const first = tube.faces[0];
    if (!first) throw new Error("fixture has no faces");
    expect(buildRequestSchema.safeParse({ ...tube, faces: [{ ...first, holes }] }).success).toBe(false);
  });

  test("segment count helper", () => {
    const plate = buildRequestSchema.parse(read("plate-cut-two-pockets.json"));
    expect(buildRequestSegments(plate)).toBe(8 + 2 + 3);
    const tube = buildRequestSchema.parse(read("tube-2x1-four-faces.json"));
    expect(buildRequestSegments(tube)).toBe(2 + 4 + 1 + 4 + 1);
  });
});
