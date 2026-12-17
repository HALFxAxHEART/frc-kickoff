// Contract check: every fixture must parse with the Zod schema (apps/geometry/tests/test_contract.py
// checks the same files with the Pydantic model).
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { reportSchema } from "./report";

const dir = join(import.meta.dir, "fixtures");

describe("geometry report fixtures", () => {
  for (const name of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
    test(name, () => {
      const data: unknown = JSON.parse(readFileSync(join(dir, name), "utf8"));
      const parsed = reportSchema.safeParse(data);
      if (!parsed.success) throw new Error(JSON.stringify(parsed.error.issues, null, 1));
      expect(parsed.data).toEqual(data as typeof parsed.data);
    });
  }

  test("kind/payload mismatch is rejected", () => {
    const data = JSON.parse(readFileSync(join(dir, "plate-simple.json"), "utf8")) as Record<string, unknown>;
    expect(reportSchema.safeParse({ ...data, kind: "tube" }).success).toBe(false);
  });
});
