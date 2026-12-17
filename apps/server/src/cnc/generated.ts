import { copyFile, mkdir, rm, stat, writeFile } from "node:fs/promises";
import { TRPCError } from "@trpc/server";
import {
  type BuildRequest,
  type GeometryReport,
  type JobOrigin,
  type LightenSource,
  type MaterialId,
  type PlateLightenSpec,
  type TubeSpec,
  LIGHTEN_LIMITS,
  LIGHTEN_SCHEMA_VERSION,
  BuildRequestError,
  buildPlatePockets,
  buildRequestSchema,
  buildRequestSegments,
  autoLayout,
  buildTube,
  defaultClampX,
  defaultPlateParams,
  lightenSourceFromReport,
  plateBuildRequest,
  reportSchema,
  tubeBuildRequest,
} from "@frckickoff/shared";
import { createLogger } from "../lib/logger";
import { NotFoundError } from "../lib/errors";
import { type AdmissionDeps, type Refusal, checkAdmission, checkAttempt, getAdmissionDeps, recordAdmission } from "./admission";
import type { GenOutput, GenRequest } from "./generate-protocol";
import { runGeneratorHere } from "./generate-here";
import { PatternError, runGeneratorInWorker } from "./generate-runner";
import { reporter } from "./glitchtip";
import { parseJson } from "./json";
import { settingsKey } from "./model";
import { FIXED_FILES, jobDir, jobFile, sanitizeDisplay, sanitizeJobName } from "./paths";
import * as repo from "./repo";
import { runRetentionSoon, storedBytes, quotaBytes } from "./retention";

const logger = createLogger("cnc-generated");

/** The generator functions (packages/shared). A table, so tests can swap them at this one boundary. */
export const generators = { lightenSourceFromReport, defaultPlateParams, autoLayout, buildPlatePockets, plateBuildRequest, defaultClampX, buildTube, tubeBuildRequest, useWorker: true };

/** The most a build.json may weigh (the worker refuses more; see MAX_BUILD_JSON in apps/geometry/cnc_geometry/worker.py). */
export const generatedLimits = { maxBuildJsonBytes: 16 * 1024 * 1024 };

/** Run the plate / tube generator: in a worker thread with a hard time limit (always, in production). */
async function generate(req: GenRequest): Promise<GenOutput> {
  try {
    return generators.useWorker ? await runGeneratorInWorker(req) : runGeneratorHere(req, generators);
  } catch (err) {
    // The pattern is the problem: say so in the student's words (not a 500).
    if (err instanceof PatternError || err instanceof BuildRequestError) throw bad(err.message);
    throw err;
  }
}

/** Plate / tube generation runs on the main thread; only a couple at a time so a flood can't stall the site. */
const GENERATING_MAX = 2;
const generating = { n: 0 };

export const SOURCE_GONE = "The original file is gone, upload it again.";

/** Changes whenever the app is redeployed, so a later CAM / rules / analyzer fix is never bypassed by re-use. */
export function softwareVersion(): string {
  return process.env.SOURCE_COMMIT ?? process.env.GIT_SHA ?? "dev";
}

/** JSON with sorted keys, so the same spec always hashes the same. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function bad(message: string): TRPCError {
  return new TRPCError({ code: "BAD_REQUEST", message });
}

function refusalToError(r: Refusal): TRPCError {
  // tRPC has no 507; "storage full" is a 503 here, the words say what is wrong.
  const code = r.status === 429 ? "TOO_MANY_REQUESTS" : r.status === 413 ? "PAYLOAD_TOO_LARGE" : "SERVICE_UNAVAILABLE";
  return new TRPCError({ code, message: r.error });
}

/** The finished plate job a lightening starts from, with its report and source facts. */
async function loadSource(id: string): Promise<{ row: repo.JobRow; source: LightenSource; report: GeometryReport }> {
  const row = await repo.getJob(id);
  if (!row || row.deletedAt) throw new NotFoundError("Job");
  if (row.status !== "done") throw bad("That part hasn't finished being checked yet. Wait for its result, then lighten it.");
  const parsed = reportSchema.safeParse(row.report == null ? null : parseJson(row.report));
  if (!parsed.success) throw bad("That part has no readable result, so it can't be lightened. Upload it again.");
  const material = row.material as MaterialId;
  const made = generators.lightenSourceFromReport({ id: row.id, name: row.name, material }, parsed.data);
  if ("error" in made) throw bad(made.error);
  return { row, source: made, report: parsed.data };
}

async function inputStillThere(row: repo.JobRow): Promise<boolean> {
  if (row.inputDeleted) return false;
  try {
    return (await stat(jobFile(row.id, FIXED_FILES.input))).isFile();
  } catch (err) {
    if (err instanceof Error && "code" in err && err.code === "ENOENT") return false;
    throw err;
  }
}

/** cnc.lighten.source */
export async function lightenSourceFor(ip: string, id: string, deps: AdmissionDeps = getAdmissionDeps()): Promise<LightenSource> {
  const tooMany = checkAttempt(ip, deps);
  if (tooMany) throw refusalToError(tooMany);
  const { row, source } = await loadSource(id);
  if (!(await inputStillThere(row))) throw bad(SOURCE_GONE);
  return source;
}

interface NewJob {
  name: string;
  material: MaterialId;
  build: BuildRequest;
  origin: JobOrigin;
  sourceJobId: string | null;
  /** the source job whose input.step is the base to cut (plate lightening) */
  base: repo.JobRow | null;
  keyParts: unknown;
}

/** Same checks and same stores as an upload: admission, then re-use or a new job row + folder, then the queue. */
async function admitAndStore(ip: string, deps: AdmissionDeps, prepare: () => Promise<NewJob>): Promise<{ id: string; reused?: true }> {
  if (generating.n >= GENERATING_MAX) throw new TRPCError({ code: "SERVICE_UNAVAILABLE", message: "Other parts are being built right now. Try again in a few seconds." });
  generating.n++;
  const id = crypto.randomUUID();
  let keepFolder = false;
  try {
    const refusal = await checkAdmission(ip, deps, "build");
    if (refusal) throw refusalToError(refusal);
    // Every try counts, success or not (looser than the cap on accepted jobs), so a stream of heavy bad specs is stopped too.
    const tooMany = checkAttempt(ip, deps);
    if (tooMany) throw refusalToError(tooMany);
    // Only after the limits say yes does the generator run (it is the expensive part).
    const job = await prepare();

    // The size check comes first: it is cheap and gives the better words for an oversized pattern.
    if (buildRequestSegments(job.build) > LIGHTEN_LIMITS.maxSegments) throw bad("That pattern is too detailed to build. Use bigger cells or fewer features.");
    const build = buildRequestSchema.safeParse(job.build);
    if (!build.success) throw bad("That pattern can't be built. Change the settings and try again.");

    if (job.base && !(await inputStillThere(job.base))) throw bad(SOURCE_GONE);

    // Re-use: the same spec, name, material and settings on the same software version. The name is part of the key,
    // so a visitor only ever gets back a job whose name they typed themselves (no one else's names leak).
    const settings = await repo.getSettings();
    const sha256 = new Bun.CryptoHasher("sha256")
      .update(canonicalJson({ version: LIGHTEN_SCHEMA_VERSION, software: softwareVersion(), name: job.name, material: job.material, spec: job.keyParts }))
      .digest("hex");
    const duplicate = await repo.findDuplicate(sha256, job.material, settingsKey(settings.fitOffsets, settings.speed));
    recordAdmission(ip, deps);
    if (duplicate) {
      logger.info("generated job matched a finished job", { id: duplicate.id });
      return { id: duplicate.id, reused: true };
    }

    await mkdir(jobDir(id, deps.root), { recursive: true });
    let bytes = 0;
    if (job.base) {
      await copyFile(jobFile(job.base.id, FIXED_FILES.input, deps.root), jobFile(id, FIXED_FILES.base, deps.root));
      bytes = (await stat(jobFile(id, FIXED_FILES.base, deps.root))).size;
    }
    const buildJson = JSON.stringify(build.data);
    if (Buffer.byteLength(buildJson) > generatedLimits.maxBuildJsonBytes) throw bad("That pattern is too detailed to build. Use bigger cells or fewer features.");
    await writeFile(jobFile(id, FIXED_FILES.build, deps.root), buildJson);
    try {
      await repo.insertJob({
        id,
        filename: `${sanitizeJobName(job.name, "part")}.step`,
        sha256,
        bytes,
        material: job.material,
        name: job.name,
        origin: job.origin,
        sourceJobId: job.sourceJobId,
      });
    } catch (err) {
      logger.error("could not store a generated job", { error: err instanceof Error ? err.message : String(err) });
      void reporter.capture(err, { tags: { stage: "generate-store" } });
      throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "We couldn't save that. Please try again." });
    }
    keepFolder = true;
    deps.unfinished.add(ip, id);
    deps.queue.enqueue(id);
    logger.info("generated job accepted", { id, kind: job.origin.kind, material: job.material });
    void (deps.afterStore ?? afterStore)().catch((err: unknown) => logger.error("post-store check failed", { error: err instanceof Error ? err.message : String(err) }));
    return { id };
  } finally {
    generating.n--;
    if (!keepFolder) await rm(jobDir(id, deps.root), { recursive: true, force: true }).catch((e: unknown) => logger.warn("could not clean up a job folder", { error: e instanceof Error ? e.message : String(e) }));
  }
}

async function afterStore(): Promise<void> {
  if ((await storedBytes()) > quotaBytes()) runRetentionSoon();
}

function firstError(issues: { severity: string; message: string }[]): string | null {
  return issues.find((i) => i.severity === "error")?.message ?? null;
}

/** cnc.lighten.submit */
export async function submitLighten(ip: string, input: { spec: PlateLightenSpec; name?: string | undefined }, deps: AdmissionDeps = getAdmissionDeps()): Promise<{ id: string; reused?: true }> {
  return admitAndStore(ip, deps, async () => {
    const { row, source } = await loadSource(input.spec.sourceJobId);
    const out = await generate({ kind: "lighten", source, params: input.spec.params, layout: input.spec.layout });
    if (out.kind !== "lighten") throw new Error("generator answered the wrong kind");
    const { result } = out;
    const error = firstError(result.issues);
    if (error) throw bad(error);
    if (result.pockets.length === 0 || out.build === null) throw bad("That pattern doesn't cut anything. Change the settings so some pockets appear.");
    return {
      name: sanitizeDisplay(input.name ?? "", 80) || sanitizeDisplay(`${row.name} lightened`, 80),
      material: row.material as MaterialId,
      build: out.build,
      origin: { kind: "lighten", spec: input.spec, stats: result.stats },
      sourceJobId: row.id,
      base: row,
      keyParts: { kind: "lighten", spec: input.spec, sourceSha: row.sha256 },
    };
  });
}

/** cnc.tube.submit */
export async function submitTube(ip: string, input: { spec: TubeSpec }, deps: AdmissionDeps = getAdmissionDeps()): Promise<{ id: string; reused?: true }> {
  return admitAndStore(ip, deps, async () => {
    const out = await generate({ kind: "tube", spec: input.spec });
    if (out.kind !== "tube") throw new Error("generator answered the wrong kind");
    const { result } = out;
    const error = firstError(result.issues);
    if (error) throw bad(error);
    if (out.build === null) throw bad("That tube can't be built. Change the settings and try again.");
    return {
      name: sanitizeDisplay(input.spec.name, 80) || "tube",
      material: "al6061_tube",
      build: out.build,
      origin: { kind: "tube", spec: input.spec, stats: result.stats, flipOrder: result.flipOrder },
      sourceJobId: null,
      base: null,
      keyParts: { kind: "tube", spec: input.spec },
    };
  });
}
