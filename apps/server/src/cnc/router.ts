import { z } from "zod";
import { publicProcedure, router } from "../trpc/trpc";
import { NotFoundError } from "../lib/errors";
import { MATERIAL_LABELS, fitOffsetsSchema, speedSchema, type CamSummary, type StoredCheck } from "./model";
import { testCoupons } from "./engine";
import { isJobId } from "./paths";
import * as repo from "./repo";
import { jobQueue } from "./service";
import { reportSchema } from "@frckickoff/shared";
import { parseJson } from "./json";
import { verdictOf } from "./pipeline";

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

function jobView(row: repo.JobRow) {
  const check: StoredCheck | null = repo.readCheck(row);
  const cam: CamSummary | null = repo.readCamSummary(row);
  const base = `/api/cnc/jobs/${row.id}`;
  return {
    id: row.id,
    createdAt: row.createdAt,
    filename: row.filename,
    name: row.name,
    material: row.material,
    materialLabel: MATERIAL_LABELS[row.material as keyof typeof MATERIAL_LABELS] ?? row.material,
    status: row.status,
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
    expiresAt: row.expiresAt,
    urls: {
      iso: `${base}/iso.png`,
      top: `${base}/top.png`,
      spec: `${base}/spec.pdf`,
      input: `${base}/input.step`,
      share: `/cnc/job/${row.id}`,
    },
  };
}

export const cncRouter = router({
  job: publicProcedure.input(z.object({ id: jobId })).query(async ({ input }) => {
    const row = await repo.getJob(input.id);
    if (!row || row.deletedAt) throw new NotFoundError("Job");
    return jobView(row);
  }),

  recent: publicProcedure.query(async () => {
    const rows = await repo.recentJobs(20);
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

  setKeepForever: publicProcedure.input(z.object({ id: jobId, keep: z.boolean() })).mutation(async ({ input }) => {
    const ok = await repo.setKeepForever(input.id, input.keep);
    if (!ok) throw new NotFoundError("Job");
    return { id: input.id, keepForever: input.keep };
  }),

  settings: router({
    get: publicProcedure.query(async () => {
      const s = await repo.getSettings();
      return { fitOffsets: s.fitOffsets, speed: s.speed, updatedAt: s.updatedAt, updatedBy: s.updatedBy };
    }),
    set: publicProcedure
      .input(z.object({ fitOffsets: fitOffsetsSchema, speed: speedSchema.default({}), by: z.string().trim().max(40).default("") }))
      .mutation(async ({ input }) => {
        await repo.saveSettings(input.fitOffsets, input.speed, input.by);
        return repo.getSettings();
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

  queueLength: publicProcedure.query(() => ({ length: jobQueue.length })),
});
