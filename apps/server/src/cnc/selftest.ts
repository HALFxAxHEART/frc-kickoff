import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { env } from "../config/env";
import { checkPart } from "./engine";
import { generateCamInWorker } from "./cam-runner";
import { analyzeStep, type GeometryOptions } from "./geometry";
import { verdictOf } from "./pipeline";
import { RateLimiter } from "./rate-limit";
import { DEFAULT_FIT_OFFSETS } from "./model";

/** The numbers a known-good part must keep producing. Stored next to the STEP by the geometry service. */
export const expectedSchema = z.object({
  kind: z.enum(["plate", "tube"]),
  thickness: z.number(),
  /** diameters of the round holes, any order */
  holeDiameters: z.array(z.number()),
  verdict: z.enum(["pass", "warnings", "cannot_machine"]),
  programCount: z.number().int(),
  /** deepest Z over all programs, negative inches */
  minZ: z.number(),
});
export type Expected = z.infer<typeof expectedSchema>;

const TOL = 0.002;
const TOL_Z = 0.005;

export function selftestDir(): string {
  return resolve(env.CNC_SELFTEST_DIR ?? new URL("../../../geometry/selftest", import.meta.url).pathname);
}

export const selftestLimiter = new RateLimiter(1, 60_000);

export interface SelftestResult {
  ok: boolean;
  diff: string[];
  actual?: Expected;
}

export function compare(actual: Expected, expected: Expected): string[] {
  const diff: string[] = [];
  const eq = (name: string, a: unknown, b: unknown) => {
    if (a !== b) diff.push(`${name}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
  };
  const near = (name: string, a: number, b: number, tol: number) => {
    if (Math.abs(a - b) > tol) diff.push(`${name}: expected ${b}, got ${a}`);
  };
  eq("kind", actual.kind, expected.kind);
  near("thickness", actual.thickness, expected.thickness, TOL);
  eq("hole count", actual.holeDiameters.length, expected.holeDiameters.length);
  if (actual.holeDiameters.length === expected.holeDiameters.length) {
    const a = [...actual.holeDiameters].sort((x, y) => x - y);
    const b = [...expected.holeDiameters].sort((x, y) => x - y);
    b.forEach((d, i) => near(`hole ${i + 1} diameter`, a[i] ?? NaN, d, TOL));
  }
  eq("verdict", actual.verdict, expected.verdict);
  eq("program count", actual.programCount, expected.programCount);
  near("minZ", actual.minZ, expected.minZ, TOL_Z);
  return diff;
}

/** Run the bundled known-good part through geometry + rules + CAM and compare the key numbers. */
export async function runSelftest(opts: { dir?: string; geometry?: GeometryOptions; camTimeoutMs?: number } = {}): Promise<SelftestResult> {
  const dir = opts.dir ?? selftestDir();
  let step: Uint8Array;
  let expected: Expected;
  try {
    step = new Uint8Array(await readFile(join(dir, "selftest-plate.step")));
    expected = expectedSchema.parse(JSON.parse(await readFile(join(dir, "selftest-plate.expected.json"), "utf8")));
  } catch (err) {
    return { ok: false, diff: [`self-test files unreadable in ${dir}: ${err instanceof Error ? err.message : String(err)}`] };
  }
  try {
    const res = await analyzeStep(step, "selftest-plate.step", opts.geometry);
    const report = res.report;
    if (report.status !== "ok") return { ok: false, diff: [`analyzer could not read the self-test part: ${report.error ?? "unknown"}`] };
    const check = checkPart(report, "al6061");
    const cam = check.verdict === "cannot_machine" ? null : await generateCamInWorker(report, { material: "al6061", fits: DEFAULT_FIT_OFFSETS, spotSmallHoles: true, jobName: "selftest" }, opts.camTimeoutMs);
    const verdict = cam ? verdictOf([...check.findings, ...cam.findings]) : check.verdict;
    const actual: Expected = {
      kind: report.kind === "tube" ? "tube" : "plate",
      thickness: report.plate?.thickness ?? report.tube?.wall ?? 0,
      holeDiameters: (report.plate?.features.holes ?? []).map((h) => h.diameter),
      verdict,
      programCount: cam?.programs.length ?? 0,
      minZ: cam && cam.programs.length > 0 ? Math.min(...cam.programs.map((p) => p.stats.minZ)) : 0,
    };
    const diff = compare(actual, expected);
    return { ok: diff.length === 0, diff, actual };
  } catch (err) {
    return { ok: false, diff: [`self-test crashed: ${err instanceof Error ? err.message : String(err)}`] };
  }
}

/** True when `given` equals the configured CNC_SELFTEST_TOKEN (constant-time). Unset token = nobody matches. */
export function selftestTokenOk(given: string | null, expected: string | undefined = env.CNC_SELFTEST_TOKEN): boolean {
  if (!expected || given === null) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  // timingSafeEqual needs equal lengths; compare against ourselves when they differ so the time doesn't depend on the match.
  const lengthsMatch = a.length === b.length;
  return timingSafeEqual(lengthsMatch ? a : b, b) && lengthsMatch;
}
