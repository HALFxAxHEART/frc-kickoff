import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import {
  type CamOptions,
  type CamResult,
  type CheckResult,
  type Finding,
  type GeometryReport,
  type MaterialId,
  type Verdict,
  type AnalyzeResponse,
  type JobOrigin,
  buildRequestSchema,
  materialIdSchema,
} from "@frckickoff/shared";
import { createLogger } from "../lib/logger";
import { checkPart } from "./engine";
import { buildSpecPdfInWorker, generateCamInWorker } from "./cam-runner";
import { analyzeStep, buildPart, GeometryError, MAX_PNG_BYTES, type GeometryOptions } from "./geometry";
import { reporter } from "./glitchtip";
import { FIXED_FILES, jobDir, jobFile, sanitizeJobName } from "./paths";
import { expiryFor } from "./retention-policy";
import * as repo from "./repo";
import { settingsKey, type CamSummary } from "./model";

const logger = createLogger("cnc-pipeline");

export interface PipelineOptions {
  /** data root (jobs/<id>/ lives under it); defaults to CNC_DATA_DIR */
  root?: string;
  geometry?: GeometryOptions;
  now?: () => Date;
  /** time limit for the G-code generator (default 60 s) */
  camTimeoutMs?: number;
  /** a job that already started this many times is failed for good instead of run again (default 3) */
  maxAttempts?: number;
}

const GAVE_UP = "This part stopped the checker three times, so we gave up on it. Export a simpler STEP of just this one part and try again, or ask a mentor.";

/** A render from the analyzer, decoded, or null when it is missing or suspiciously large. */
function decodePng(base64: string | null | undefined, label: string): Buffer | null {
  if (!base64) return null;
  if (base64.length > Math.ceil((MAX_PNG_BYTES * 4) / 3) + 8) {
    logger.warn("skipping an oversized render from the analyzer", { label, base64Length: base64.length });
    return null;
  }
  return Buffer.from(base64, "base64");
}

/** verdict of a combined list: any error -> cannot_machine, any warning -> warnings */
export function verdictOf(findings: Finding[]): Verdict {
  if (findings.some((f) => f.severity === "error")) return "cannot_machine";
  if (findings.some((f) => f.severity === "warning")) return "warnings";
  return "pass";
}

/**
 * Run one job to the end. Every outcome is a finished job: `done` (with a verdict, even
 * "can't machine" for a file we couldn't read) or `failed` with a plain-words error. Never a hung "analyzing".
 */
export async function processJob(id: string, opts: PipelineOptions = {}): Promise<void> {
  const now = opts.now ?? (() => new Date());
  try {
    await runJob(id, opts, now);
  } catch (err) {
    const plain = err instanceof GeometryError ? err.message : "Something went wrong while checking this part. Please try again; if it keeps happening, tell a mentor.";
    const detail = err instanceof GeometryError ? err.detail : err instanceof Error ? err.message : String(err);
    logger.error("job failed", { id, detail });
    void reporter.capture(err, { message: `CNC job failed: ${detail}`, tags: { jobId: id } });
    try {
      await repo.failJob(id, plain, expiryFor("failed", now()));
      await dropBase(id, opts.root);
    } catch (dbErr) {
      logger.error("could not record the failure", { id, error: dbErr instanceof Error ? dbErr.message : String(dbErr) });
      void reporter.capture(dbErr, { tags: { jobId: id, stage: "failJob" } });
    }
  }
}

async function runJob(id: string, opts: PipelineOptions, now: () => Date): Promise<void> {
  const job = await repo.getJob(id);
  if (!job || job.deletedAt) return;
  if (job.status === "done" || job.status === "failed") return;
  const attempts = await repo.startJob(id);
  if (attempts > (opts.maxAttempts ?? 3)) {
    await repo.failJob(id, GAVE_UP, expiryFor("failed", now()));
    await dropBase(id, opts.root);
    return;
  }

  const dir = jobDir(id, opts.root);
  const material: MaterialId = materialIdSchema.parse(job.material);
  // A generated job (lightened plate, tube) is built from build.json by the worker first; an upload is analysed as sent.
  const generated = job.origin != null;
  const origin: JobOrigin | null = generated ? repo.readOrigin(job) : null;
  const analysis: AnalyzeResponse = generated
    ? await buildGenerated(id, job.filename, opts)
    : await analyzeStep(new Uint8Array(await readFile(jobFile(id, FIXED_FILES.input, opts.root))), job.filename, opts.geometry);
  const report: GeometryReport = analysis.report;

  const check: CheckResult = checkPart(report, material);
  let cam: CamResult | null = null;
  let findings: Finding[] = check.findings;
  // The verdict is always derived from the findings that are listed, so a banner can never disagree with them.
  let verdict: Verdict = verdictOf(findings);
  const settings = await repo.getSettings();

  if (verdict !== "cannot_machine") {
    const options: CamOptions = {
      material,
      fits: settings.fitOffsets,
      speed: settings.speed,
      spotSmallHoles: true,
      jobName: sanitizeJobName(job.name, "part"),
      // a generated tube is cut with the clamps where its spec put them
      ...(origin?.kind === "tube" ? { clampX: origin.spec.clampX } : {}),
    };
    cam = await generateCamInWorker(report, options, opts.camTimeoutMs);
    findings = [...check.findings, ...cam.findings];
    verdict = verdictOf(findings);
    if (!cam.ok && verdict !== "cannot_machine") {
      // The CAM said no without saying why: never show "pass" for a part with no program.
      findings = [
        ...findings,
        {
          code: "cam_failed",
          severity: "error",
          message: "The G-code generator could not make a program for this part.",
          fix: "Check the findings above, or ask a mentor to look at it.",
          rule: null,
          at: null,
          featureId: null,
        },
      ];
      verdict = "cannot_machine";
    }
  }

  await mkdir(dir, { recursive: true });
  await writeFile(jobFile(id, FIXED_FILES.report, opts.root), JSON.stringify(report));
  const iso = decodePng(analysis.renders.iso, "iso");
  const top = decodePng(analysis.renders.top, "top");
  if (iso) await writeFile(jobFile(id, FIXED_FILES.iso, opts.root), iso);
  if (top) await writeFile(jobFile(id, FIXED_FILES.top, opts.root), top);

  const programs = verdict === "cannot_machine" || !cam ? [] : cam.programs;
  for (const p of programs) await writeFile(jobFile(id, p.filename, opts.root), p.gcode);

  const camSummary: CamSummary | null =
    cam && programs.length > 0
      ? {
          stock: cam.stock,
          programs: programs.map(({ gcode: _gcode, ...rest }) => rest),
          preview: cam.preview,
          fits: settings.fitOffsets,
          speed: settings.speed,
          speedSetAt: settings.updatedAt ? settings.updatedAt.toISOString() : null,
          speedSetBy: settings.updatedBy,
        }
      : null;

  const stored = { verdict, findings };
  const pdf = await buildSpecPdfInWorker({
    jobName: job.name,
    displayFilename: job.filename,
    material,
    createdAt: job.createdAt,
    report,
    check: stored,
    cam: camSummary,
    iso,
    top,
    origin,
    sourceName: origin?.kind === "lighten" && job.sourceJobId ? ((await repo.getJob(job.sourceJobId))?.name ?? null) : null,
  }, opts.camTimeoutMs);
  await writeFile(jobFile(id, FIXED_FILES.spec, opts.root), pdf);

  await repo.finishJob(id, { verdict, report, check: stored, camSummary, expiresAt: expiryFor(verdict, now()), settingsKey: settingsKey(settings.fitOffsets, settings.speed) });
  if (generated) await dropBase(id, opts.root);
  logger.info("job done", { id, verdict, programs: programs.length, kind: report.kind });
}

/**
 * Build a generated job's part: build.json (+ base.step for a plate cut) -> worker -> input.step (the generated STEP) and
 * lightened.dxf. Runs again from build.json after a restart; base.step stays until the job is finished or failed.
 * Returns the worker's analysis of the generated part, which is used as the report (nothing is analysed twice).
 */
async function buildGenerated(id: string, displayName: string, opts: PipelineOptions): Promise<AnalyzeResponse> {
  const build = buildRequestSchema.parse(JSON.parse(await readFile(jobFile(id, FIXED_FILES.build, opts.root), "utf8")));
  const base = build.kind === "plate_cut" ? new Uint8Array(await readFile(jobFile(id, FIXED_FILES.base, opts.root))) : null;
  const built = await buildPart(build, base, displayName, opts.geometry);
  await writeFile(jobFile(id, FIXED_FILES.input, opts.root), built.step);
  if (built.dxf) await writeFile(jobFile(id, FIXED_FILES.dxf, opts.root), built.dxf);
  return built.response;
}

/** The copy of the source plate is only needed while the part is being built. */
async function dropBase(id: string, root: string | undefined): Promise<void> {
  try {
    await rm(jobFile(id, FIXED_FILES.base, root), { force: true });
  } catch (err) {
    logger.warn("could not remove a job's base copy", { id, error: err instanceof Error ? err.message : String(err) });
  }
}
