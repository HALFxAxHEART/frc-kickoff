import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { env } from "../config/env";
import { checkPart } from "./engine";
import { generateCamInWorker } from "./cam-runner";
import {
  type GeometryReport,
  type MaterialId,
  type TubeSpec,
} from "@frckickoff/shared";
import { generators } from "./generated";
import { analyzeStep, buildPart, type GeometryOptions } from "./geometry";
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

/** What a generated part must keep producing (stored next to the STEP, captured from the REAL worker). */
export const buildExpectedSchema = z.object({
  /** cutouts + pockets in the report */
  cutCount: z.number().int(),
  holeCount: z.number().int(),
  /** program setups in the order they run */
  programs: z.array(z.string()),
  minZ: z.number(),
  /** cubic inches */
  volume: z.number(),
  verdict: z.enum(["pass", "warnings", "cannot_machine"]),
});
export type BuildExpected = z.infer<typeof buildExpectedSchema>;

const VOLUME_REL_TOL = 0.005;

export function compareBuild(actual: BuildExpected, expected: BuildExpected): string[] {
  const diff: string[] = [];
  if (actual.cutCount !== expected.cutCount) diff.push(`cutouts+pockets: expected ${expected.cutCount}, got ${actual.cutCount}`);
  if (actual.holeCount !== expected.holeCount) diff.push(`holes: expected ${expected.holeCount}, got ${actual.holeCount}`);
  if (JSON.stringify(actual.programs) !== JSON.stringify(expected.programs)) diff.push(`programs: expected ${JSON.stringify(expected.programs)}, got ${JSON.stringify(actual.programs)}`);
  if (Math.abs(actual.minZ - expected.minZ) > TOL_Z) diff.push(`minZ: expected ${expected.minZ}, got ${actual.minZ}`);
  if (Math.abs(actual.volume - expected.volume) > expected.volume * VOLUME_REL_TOL) diff.push(`volume: expected ${expected.volume}, got ${actual.volume}`);
  if (actual.verdict !== expected.verdict) diff.push(`verdict: expected ${expected.verdict}, got ${actual.verdict}`);
  return diff;
}

/** The fixed tube of the self-test: 2 x 1 x 1/8 x 24 in, grid holes on top, round holes on the front. */
export function selftestTubeSpec(): TubeSpec {
  const faces: TubeSpec["faces"] = [
    { face: "top", pattern: { kind: "grid_holes", diameter: 0.201, rows: 1, every: 2 }, startOffset: 1, endOffset: 1, edgeMargin: 0.25 },
    { face: "front", pattern: { kind: "circles", diameter: 0.4, pitch: 2 }, startOffset: 1, endOffset: 1, edgeMargin: 0.25 },
  ];
  return { version: 1, name: "selftest tube", width: 2, height: 1, wall: 0.125, length: 24, faces, clampX: generators.defaultClampX(24, faces) };
}

/** Rules + CAM on a report, summarised for the comparison. */
async function summarise(report: GeometryReport, material: MaterialId, jobName: string, camTimeoutMs?: number): Promise<BuildExpected> {
  const check = checkPart(report, material);
  const cam = check.verdict === "cannot_machine" ? null : await generateCamInWorker(report, { material, fits: DEFAULT_FIT_OFFSETS, spotSmallHoles: true, jobName }, camTimeoutMs);
  const faces = report.tube?.faces ?? [];
  const features = report.plate ? [report.plate.features] : faces.map((f) => f.features);
  return {
    cutCount: features.reduce((n, f) => n + f.cutouts.length + f.pockets.length, 0),
    holeCount: features.reduce((n, f) => n + f.holes.length, 0),
    programs: cam?.programs.map((p) => p.setup) ?? [],
    minZ: cam && cam.programs.length > 0 ? Math.min(...cam.programs.map((p) => p.stats.minZ)) : 0,
    volume: report.volume,
    verdict: cam ? verdictOf([...check.findings, ...cam.findings]) : check.verdict,
  };
}

async function readExpected<T>(dir: string, file: string, schema: z.ZodType<T>): Promise<T> {
  return schema.parse(JSON.parse(await readFile(join(dir, file), "utf8")));
}

/** The summary a generated part produced, from its own analysis (what gets stored as the expected file). */
async function runBuild(
  label: string,
  make: () => Promise<{ report: GeometryReport; material: MaterialId } | string>,
  expected: BuildExpected,
  camTimeoutMs: number | undefined,
  timings: Record<string, number>,
  diff: string[],
  keep: (actual: BuildExpected) => void,
): Promise<void> {
  const t0 = performance.now();
  try {
    const built = await make();
    if (typeof built === "string") {
      diff.push(`${label}: ${built}`);
      return;
    }
    const actual = await summarise(built.report, built.material, `selftest-${label}`, camTimeoutMs);
    keep(actual);
    for (const d of compareBuild(actual, expected)) diff.push(`${label}: ${d}`);
  } catch (err) {
    diff.push(`${label}: crashed: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    timings[label] = Math.round(performance.now() - t0);
  }
}

export interface SelftestResult {
  ok: boolean;
  diff: string[];
  actual?: Expected;
  /** milliseconds per sub-test (plate, lighten, tube) */
  timings?: Record<string, number>;
  /** what the generated parts produced (this is what the expected files are captured from) */
  builds?: { lighten?: BuildExpected; tube?: BuildExpected };
}

/**
 * Run the bundled known-good part through geometry + rules + CAM and compare the key numbers, then (phase 6) lighten
 * the same plate with a fixed truss pattern and build a fixed tube, and compare those too. The diff names which
 * sub-test failed ("plate", "lighten:", "tube:").
 */
export async function runSelftest(opts: { dir?: string; geometry?: GeometryOptions; camTimeoutMs?: number } = {}): Promise<SelftestResult> {
  const dir = opts.dir ?? selftestDir();
  let step: Uint8Array;
  let expected: Expected;
  let lightenExpected: BuildExpected;
  let tubeExpected: BuildExpected;
  try {
    step = new Uint8Array(await readFile(join(dir, "selftest-plate.step")));
    expected = await readExpected(dir, "selftest-plate.expected.json", expectedSchema);
    lightenExpected = await readExpected(dir, "selftest-lighten.expected.json", buildExpectedSchema);
    tubeExpected = await readExpected(dir, "selftest-tube.expected.json", buildExpectedSchema);
  } catch (err) {
    return { ok: false, diff: [`self-test files unreadable in ${dir}: ${err instanceof Error ? err.message : String(err)}`] };
  }
  const timings: Record<string, number> = {};
  const t0 = performance.now();
  let report: GeometryReport;
  let actual: Expected | undefined;
  try {
    const res = await analyzeStep(step, "selftest-plate.step", opts.geometry);
    report = res.report;
    if (report.status !== "ok") return { ok: false, diff: [`plate: analyzer could not read the self-test part: ${report.error ?? "unknown"}`], timings };
    const check = checkPart(report, "al6061");
    const cam = check.verdict === "cannot_machine" ? null : await generateCamInWorker(report, { material: "al6061", fits: DEFAULT_FIT_OFFSETS, spotSmallHoles: true, jobName: "selftest" }, opts.camTimeoutMs);
    const verdict = cam ? verdictOf([...check.findings, ...cam.findings]) : check.verdict;
    actual = {
      kind: report.kind === "tube" ? "tube" : "plate",
      thickness: report.plate?.thickness ?? report.tube?.wall ?? 0,
      holeDiameters: (report.plate?.features.holes ?? []).map((h) => h.diameter),
      verdict,
      programCount: cam?.programs.length ?? 0,
      minZ: cam && cam.programs.length > 0 ? Math.min(...cam.programs.map((p) => p.stats.minZ)) : 0,
    };
  } catch (err) {
    return { ok: false, diff: [`plate: self-test crashed: ${err instanceof Error ? err.message : String(err)}`], timings };
  }
  timings.plate = Math.round(performance.now() - t0);
  const diff = compare(actual, expected).map((d) => `plate: ${d}`);
  const sourceReport = report;
  const builds: NonNullable<SelftestResult["builds"]> = {};

  await runBuild(
    "lighten",
    async () => {
      const source = generators.lightenSourceFromReport({ id: "selftest", name: "selftest", material: "al6061" }, sourceReport);
      if ("error" in source) return `source refused: ${source.error}`;
      // Pinned to a blind 0.1875 pocket (the captured expected file, and it keeps blind pockets covered); defaults are through now.
      const params = { ...generators.defaultPlateParams(source, "truss"), depth: { kind: "pocket" as const, depth: 0.1875 } };
      const result = generators.buildPlatePockets(source, params, generators.autoLayout(source, params));
      const bad = result.issues.find((i) => i.severity === "error");
      if (bad) return `generator refused: ${bad.message}`;
      const built = await buildPart(generators.plateBuildRequest(result), step, "selftest-lighten.step", opts.geometry);
      return { report: built.response.report, material: "al6061" };
    },
    lightenExpected,
    opts.camTimeoutMs,
    timings,
    diff,
    (a) => void (builds.lighten = a),
  );
  await runBuild(
    "tube",
    async () => {
      const spec = selftestTubeSpec();
      const result = generators.buildTube(spec);
      const bad = result.issues.find((i) => i.severity === "error");
      if (bad) return `generator refused: ${bad.message}`;
      const built = await buildPart(generators.tubeBuildRequest(spec, result), null, "selftest-tube.step", opts.geometry);
      return { report: built.response.report, material: "al6061_tube" };
    },
    tubeExpected,
    opts.camTimeoutMs,
    timings,
    diff,
    (a) => void (builds.tube = a),
  );
  return { ok: diff.length === 0, diff, actual, timings, builds };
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
