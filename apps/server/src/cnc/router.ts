import { stat } from "node:fs/promises";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { publicProcedure, router } from "../trpc/trpc";
import { NotFoundError } from "../lib/errors";
import { fitOffsetsSchema, materialLabel, speedSchema, type CamSummary, type StoredCheck } from "./model";
import { testCoupons } from "./engine";
import { FIXED_FILES, isJobId, jobFile, sanitizeDisplay } from "./paths";
import { pinGuard } from "./pin";
import { createLogger } from "../lib/logger";
import { reporter } from "./glitchtip";
import * as repo from "./repo";
import { jobQueue } from "./service";
import { plateLightenSpecSchema, reportSchema, tubeSpecSchema, tubeVendorSchema } from "@frckickoff/shared";
import { lightenSourceFor, submitLighten, submitTube } from "./generated";
import { parseJson } from "./json";
import { verdictOf } from "./pipeline";

const logger = createLogger("cnc-settings");

/** The most jobs that can be kept forever (a mentor decision; keeps one person from pinning the disk). */
export const MAX_KEPT = 200;

const jobId = z.string().refine(isJobId, "Not a job id");

function summarizeReport(raw: unknown) {
  const parsed = reportSchema.safeParse(parseJson(raw));
  if (!parsed.success) return null;
  const r = parsed.data;
  return {
    kind: r.kind,
    size: r.size,
    thickness: r.plate?.thickness ?? r.tube?.wall ?? null,
    holes: r.plate?.features.holes.length ?? 0,
    analyzerVersion: r.analyzerVersion,
  };
}

async function fileExists(id: string, name: string): Promise<boolean> {
  try {
    return (await stat(jobFile(id, name))).isFile();
  } catch (err) {
    if (err instanceof Error && "code" in err && err.code === "ENOENT") return false;
    throw err;
  }
}

async function jobView(row: repo.JobRow) {
  const check: StoredCheck | null = repo.readCheck(row);
  const cam: CamSummary | null = repo.readCamSummary(row);
  const base = `/api/cnc/jobs/${row.id}`;
  const finished = row.status === "done";
  // Only point at pictures that exist: a can't-machine job has no top view, and a 404 would show in the console.
  const [hasIso, hasTop] = finished ? await Promise.all([fileExists(row.id, FIXED_FILES.iso), fileExists(row.id, FIXED_FILES.top)]) : [false, false];
  const hasDxf = finished ? await fileExists(row.id, FIXED_FILES.dxf) : false;
  const unfinished = row.status === "queued" || row.status === "analyzing";
  return {
    id: row.id,
    createdAt: row.createdAt,
    filename: row.filename,
    name: row.name,
    material: row.material,
    materialLabel: materialLabel(row.material),
    status: row.status,
    /** how many jobs are in front of this one (null: not in this server's line, or finished) */
    ahead: unfinished ? jobQueue.jobsAhead(row.id) : null,
    queueLength: jobQueue.length,
    // derived from the stored findings, so an error always means "can't machine"
    verdict: row.verdict == null || check == null ? row.verdict : verdictOf(check.findings),
    error: row.error,
    findings: check?.findings ?? [],
    part: row.report == null ? null : summarizeReport(row.report),
    stock: cam?.stock ?? null,
    programs: (cam?.programs ?? []).map((p) => ({ ...p, url: `${base}/${p.filename}` })),
    preview: cam?.preview ?? [],
    fits: cam?.fits ?? null,
    speed: cam?.speed ?? {},
    keepForever: row.keepForever,
    /** phase 6: where a lightened plate / generated tube came from (null for uploads) */
    origin: repo.readOrigin(row),
    sourceJobId: row.sourceJobId,
    expiresAt: row.expiresAt,
    urls: {
      iso: hasIso ? `${base}/iso.png` : null,
      top: hasTop ? `${base}/top.png` : null,
      spec: `${base}/spec.pdf`,
      dxf: hasDxf ? `${base}/${FIXED_FILES.dxf}` : null,
      input: row.inputDeleted ? null : `${base}/input.step`,
      share: `/cnc/job/${row.id}`,
    },
  };
}

function describeChange(oldS: Awaited<ReturnType<typeof repo.getSettings>>, fit: z.infer<typeof fitOffsetsSchema>, speed: z.infer<typeof speedSchema>, vendor: string): string {
  return `fit ${JSON.stringify(oldS.fitOffsets)} speed ${JSON.stringify(oldS.speed)} tube vendor ${oldS.tubeVendor} -> fit ${JSON.stringify(fit)} speed ${JSON.stringify(speed)} tube vendor ${vendor}`;
}

export const cncRouter = router({
  job: publicProcedure.input(z.object({ id: jobId })).query(async ({ input }) => {
    const row = await repo.getJob(input.id);
    if (!row || row.deletedAt) throw new NotFoundError("Job");
    return await jobView(row);
  }),

  /** The jobs this browser says it uploaded (it keeps the ids in localStorage). There is no public list of everyone's parts. */
  mine: publicProcedure.input(z.object({ ids: z.array(jobId).max(30) })).query(async ({ input }) => {
    const rows = await repo.jobsByIds([...new Set(input.ids.map((i) => i.toLowerCase()))]);
    return rows.map((r) => ({
      id: r.id,
      createdAt: r.createdAt,
      name: r.name,
      material: r.material,
      status: r.status,
      verdict: r.verdict,
      keepForever: r.keepForever,
    }));
  }),

  setKeepForever: publicProcedure.input(z.object({ id: jobId, keep: z.boolean(), pin: z.string().min(1).max(200) })).mutation(async ({ input, ctx }) => {
    await pinGuard.verify(input.pin, ctx.ip);
    if (input.keep && (await repo.countKept()) >= MAX_KEPT) {
      throw new TRPCError({ code: "BAD_REQUEST", message: `${MAX_KEPT} parts are already kept forever. Un-keep one first, or ask a mentor.` });
    }
    const ok = await repo.setKeepForever(input.id, input.keep);
    if (!ok) throw new NotFoundError("Job");
    logger.info("keep-forever changed", { id: input.id, keep: input.keep, ip: ctx.ip });
    return { id: input.id, keepForever: input.keep };
  }),

  settings: router({
    get: publicProcedure.query(async () => {
      const s = await repo.getSettings();
      return { fitOffsets: s.fitOffsets, speed: s.speed, tubeVendor: s.tubeVendor, updatedAt: s.updatedAt, updatedBy: s.updatedBy, canChange: pinGuard.configured };
    }),
    set: publicProcedure
      .input(z.object({ fitOffsets: fitOffsetsSchema, speed: speedSchema.default({}), tubeVendor: tubeVendorSchema.optional(), by: z.string().trim().min(1, "Type your name.").max(40), pin: z.string().min(1).max(200) }))
      .mutation(async ({ input, ctx }) => {
        await pinGuard.verify(input.pin, ctx.ip);
        const old = await repo.getSettings();
        const by = sanitizeDisplay(input.by, 40) || "unknown";
        await repo.saveSettings(input.fitOffsets, input.speed, by, input.tubeVendor);
        // A settings change is never silent: it goes to the log and, through GlitchTip, to Discord.
        const change = describeChange(old, input.fitOffsets, input.speed, input.tubeVendor ?? old.tubeVendor);
        logger.warn("CNC settings changed", { by, ip: ctx.ip, change });
        void reporter.captureMessage(`CNC settings changed by ${by} (from ${ctx.ip}): ${change}`, { kind: "settings-change" });
        const now = await repo.getSettings();
        return { fitOffsets: now.fitOffsets, speed: now.speed, tubeVendor: now.tubeVendor, updatedAt: now.updatedAt, updatedBy: now.updatedBy, canChange: pinGuard.configured };
      }),
  }),

  testCoupon: publicProcedure.query(() =>
    testCoupons().map((c) => ({
      id: c.id,
      title: c.title,
      material: c.material,
      thickness: c.thickness,
      size: c.size,
      bores: c.bores,
      notes: c.notes,
      gcodeUrl: `/api/cnc/test-coupon/${c.id}.ngc`,
      pdfUrl: `/api/cnc/test-coupon/${c.id}.pdf`,
    })),
  ),

  /** Phase 6 lightening: the plate facts the editor needs, and the submit that builds a new job. */
  lighten: router({
    source: publicProcedure.input(z.object({ id: jobId })).query(({ input, ctx }) => lightenSourceFor(ctx.ip, input.id)),
    submit: publicProcedure
      .input(z.object({ spec: plateLightenSpecSchema, name: z.string().max(200).optional() }))
      .mutation(({ input, ctx }) => submitLighten(ctx.ip, input)),
  }),

  tube: router({
    submit: publicProcedure.input(z.object({ spec: tubeSpecSchema })).mutation(({ input, ctx }) => submitTube(ctx.ip, input)),
  }),

  queueLength: publicProcedure.query(() => ({ length: jobQueue.length })),
});
