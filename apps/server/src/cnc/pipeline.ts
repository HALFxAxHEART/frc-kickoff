import { mkdir, readFile, writeFile } from "node:fs/promises";
import {
  type CamOptions,
  type CamResult,
  type CheckResult,
  type Finding,
  type GeometryReport,
  type MaterialId,
  type Verdict,
  materialIdSchema,
} from "@frckickoff/shared";
import { createLogger } from "../lib/logger";
import { checkPart, generateCam } from "./engine";
import { analyzeStep, GeometryError, type GeometryOptions } from "./geometry";
import { reporter } from "./glitchtip";
import { FIXED_FILES, jobDir, jobFile, sanitizeJobName } from "./paths";
import { expiryFor } from "./retention-policy";
import * as repo from "./repo";
import type { CamSummary } from "./model";
import { buildSpecPdf } from "./spec-pdf";

const logger = createLogger("cnc-pipeline");

export interface PipelineOptions {
  /** data root (jobs/<id>/ lives under it); defaults to CNC_DATA_DIR */
  root?: string;
  geometry?: GeometryOptions;
  now?: () => Date;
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
  await repo.setStatus(id, "analyzing");

  const dir = jobDir(id, opts.root);
  const input = new Uint8Array(await readFile(jobFile(id, FIXED_FILES.input, opts.root)));
  const material: MaterialId = materialIdSchema.parse(job.material);

  const analysis = await analyzeStep(input, job.filename, opts.geometry);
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
    };
    cam = generateCam(report, options);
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
  const iso = analysis.renders.iso ? Buffer.from(analysis.renders.iso, "base64") : null;
  const top = analysis.renders.top ? Buffer.from(analysis.renders.top, "base64") : null;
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
        }
      : null;

  const stored = { verdict, findings };
  const pdf = await buildSpecPdf({
    jobName: job.name,
    displayFilename: job.filename,
    material,
    createdAt: job.createdAt,
    report,
    check: stored,
    cam: camSummary,
    iso,
    top,
  });
  await writeFile(jobFile(id, FIXED_FILES.spec, opts.root), pdf);

  await repo.finishJob(id, { verdict, report, check: stored, camSummary, expiresAt: expiryFor(verdict, now()) });
  logger.info("job done", { id, verdict, programs: programs.length, kind: report.kind });
}
