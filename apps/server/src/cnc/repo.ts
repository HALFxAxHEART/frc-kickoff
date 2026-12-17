import { and, desc, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { db, schema } from "@frckickoff/db";
import {
  DEFAULT_FIT_OFFSETS,
  type FitOffsets,
} from "@frckickoff/shared";
import { camSummarySchema, checkSchema, fitOffsetsSchema, speedSchema, type SpeedSettings, type CamSummary, type JobStatus, type StoredCheck } from "./model";
import { parseJson } from "./json";

export type JobRow = typeof schema.cncJobs.$inferSelect;

const jobs = schema.cncJobs;

export async function insertJob(values: {
  id: string;
  filename: string;
  sha256: string;
  bytes: number;
  material: string;
  name: string;
}): Promise<void> {
  await db.insert(jobs).values(values);
}

export async function getJob(id: string): Promise<JobRow | null> {
  const [row] = await db.select().from(jobs).where(eq(jobs.id, id));
  return row ?? null;
}

export async function setStatus(id: string, status: JobStatus): Promise<void> {
  await db.update(jobs).set({ status }).where(eq(jobs.id, id));
}

export async function finishJob(
  id: string,
  v: { verdict: string; report: unknown; check: StoredCheck; camSummary: CamSummary | null; expiresAt: Date },
): Promise<void> {
  await db
    .update(jobs)
    .set({ status: "done", verdict: v.verdict, error: null, report: v.report, check: v.check, camSummary: v.camSummary, expiresAt: v.expiresAt })
    .where(eq(jobs.id, id));
}

export async function failJob(id: string, error: string, expiresAt: Date): Promise<void> {
  await db.update(jobs).set({ status: "failed", error, expiresAt }).where(eq(jobs.id, id));
}

export async function recentJobs(limit = 20): Promise<JobRow[]> {
  return db.select().from(jobs).where(isNull(jobs.deletedAt)).orderBy(desc(jobs.createdAt)).limit(limit);
}

export async function setKeepForever(id: string, keep: boolean): Promise<boolean> {
  const rows = await db.update(jobs).set({ keepForever: keep }).where(and(eq(jobs.id, id), isNull(jobs.deletedAt))).returning({ id: jobs.id });
  return rows.length > 0;
}

/** Jobs a restart interrupted (the in-process queue is gone): oldest first. */
export async function unfinishedJobs(): Promise<{ id: string; status: string }[]> {
  return db
    .select({ id: jobs.id, status: jobs.status })
    .from(jobs)
    .where(and(inArray(jobs.status, ["queued", "analyzing"]), isNull(jobs.deletedAt)))
    .orderBy(jobs.createdAt);
}

export async function expiredJobs(now: Date): Promise<{ id: string }[]> {
  return db
    .select({ id: jobs.id })
    .from(jobs)
    .where(and(isNull(jobs.deletedAt), eq(jobs.keepForever, false), lt(jobs.expiresAt, now)));
}

export async function markDeleted(id: string, now: Date): Promise<void> {
  await db.update(jobs).set({ deletedAt: now }).where(eq(jobs.id, id));
}

export async function pingDb(): Promise<void> {
  await db.execute(sql`select 1`);
}

export function readCheck(row: JobRow): StoredCheck | null {
  return row.check == null ? null : checkSchema.parse(parseJson(row.check));
}

export function readCamSummary(row: JobRow): CamSummary | null {
  return row.camSummary == null ? null : camSummarySchema.parse(parseJson(row.camSummary));
}

export async function getSettings(): Promise<{ fitOffsets: FitOffsets; speed: SpeedSettings; updatedAt: Date | null; updatedBy: string }> {
  const [row] = await db.select().from(schema.cncSettings).where(eq(schema.cncSettings.id, 1));
  if (!row) return { fitOffsets: DEFAULT_FIT_OFFSETS, speed: {}, updatedAt: null, updatedBy: "" };
  return { fitOffsets: fitOffsetsSchema.parse(parseJson(row.fitOffsets)), speed: speedSchema.parse(parseJson(row.speed)), updatedAt: row.updatedAt, updatedBy: row.updatedBy };
}

export async function saveSettings(fitOffsets: FitOffsets, speed: SpeedSettings, updatedBy: string): Promise<void> {
  const now = new Date();
  await db
    .insert(schema.cncSettings)
    .values({ id: 1, fitOffsets, speed, updatedAt: now, updatedBy })
    .onConflictDoUpdate({ target: schema.cncSettings.id, set: { fitOffsets, speed, updatedAt: now, updatedBy } });
}
