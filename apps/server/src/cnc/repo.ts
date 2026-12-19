import { and, asc, count, desc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { db, schema } from "@frckickoff/db";
import {
  DEFAULT_FIT_OFFSETS,
  DEFAULT_TUBE_VENDOR,
  tubeVendorSchema,
  type FitOffsets,
  type TubeVendorId,
} from "@frckickoff/shared";
import { jobOriginSchema, type JobOrigin } from "@frckickoff/shared";
import { createLogger } from "../lib/logger";
import { camSummarySchema, checkSchema, fitOffsetsSchema, speedSchema, type SpeedSettings, type CamSummary, type JobStatus, type StoredCheck } from "./model";
import { parseJson } from "./json";

const logger = createLogger("cnc-repo");

export type JobRow = typeof schema.cncJobs.$inferSelect;

const jobs = schema.cncJobs;

export async function insertJob(values: {
  id: string;
  filename: string;
  sha256: string;
  bytes: number;
  material: string;
  name: string;
  origin?: JobOrigin | null;
  sourceJobId?: string | null;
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

/** The pipeline starts a job: status analyzing and attempts + 1 (returns the new count). */
export async function startJob(id: string): Promise<number> {
  const [row] = await db.update(jobs).set({ status: "analyzing", attempts: sql`${jobs.attempts} + 1` }).where(eq(jobs.id, id)).returning({ attempts: jobs.attempts });
  return row?.attempts ?? 0;
}

export async function finishJob(
  id: string,
  v: { verdict: string; report: unknown; check: StoredCheck; camSummary: CamSummary | null; expiresAt: Date; settingsKey: string },
): Promise<void> {
  await db
    .update(jobs)
    .set({ status: "done", verdict: v.verdict, error: null, report: v.report, check: v.check, camSummary: v.camSummary, expiresAt: v.expiresAt, settingsKey: v.settingsKey })
    .where(eq(jobs.id, id));
}

export async function failJob(id: string, error: string, expiresAt: Date): Promise<void> {
  await db.update(jobs).set({ status: "failed", error, expiresAt }).where(eq(jobs.id, id));
}

/** Summaries of the jobs this browser says it uploaded (ids come from the visitor, so they are only looked up, never trusted). */
export async function jobsByIds(ids: string[]): Promise<JobRow[]> {
  if (ids.length === 0) return [];
  return db.select().from(jobs).where(and(inArray(jobs.id, ids), isNull(jobs.deletedAt))).orderBy(desc(jobs.createdAt));
}

export async function setKeepForever(id: string, keep: boolean): Promise<boolean> {
  const rows = await db.update(jobs).set({ keepForever: keep }).where(and(eq(jobs.id, id), isNull(jobs.deletedAt))).returning({ id: jobs.id });
  return rows.length > 0;
}

export async function countKept(): Promise<number> {
  const [row] = await db.select({ n: count() }).from(jobs).where(and(eq(jobs.keepForever, true), isNull(jobs.deletedAt)));
  return row?.n ?? 0;
}

/** A finished, still-stored job for the same file + material made with the same settings: reuse it instead of storing again. */
export async function findDuplicate(sha256: string, material: string, settingsKey: string): Promise<JobRow | null> {
  const [row] = await db
    .select()
    .from(jobs)
    .where(and(eq(jobs.sha256, sha256), eq(jobs.material, material), eq(jobs.settingsKey, settingsKey), eq(jobs.status, "done"), isNull(jobs.deletedAt)))
    .orderBy(desc(jobs.createdAt))
    .limit(1);
  return row ?? null;
}

/** Jobs a restart interrupted (the in-process queue is gone): oldest first. */
export async function unfinishedJobs(): Promise<{ id: string; status: string; attempts: number }[]> {
  return db
    .select({ id: jobs.id, status: jobs.status, attempts: jobs.attempts })
    .from(jobs)
    .where(and(inArray(jobs.status, ["queued", "analyzing"]), isNull(jobs.deletedAt)))
    .orderBy(jobs.createdAt);
}

/** Age of the oldest queued/analyzing job, or null when nothing is waiting. */
export async function oldestUnfinishedAgeMs(now: Date = new Date()): Promise<number | null> {
  const [row] = await db
    .select({ at: jobs.createdAt })
    .from(jobs)
    .where(and(inArray(jobs.status, ["queued", "analyzing"]), isNull(jobs.deletedAt)))
    .orderBy(asc(jobs.createdAt))
    .limit(1);
  return row ? now.getTime() - row.at.getTime() : null;
}

/**
 * Failed jobs, and finished can't-machine jobs whose file the analyzer could not read, older than `before`, whose
 * input.step is still on disk. (The "unreadable" check is done in code: the report column can come back as a JSON string.)
 */
export async function staleInputJobs(before: Date): Promise<{ id: string }[]> {
  const rows = await db
    .select({ id: jobs.id, status: jobs.status, report: jobs.report })
    .from(jobs)
    .where(
      and(
        isNull(jobs.deletedAt),
        eq(jobs.inputDeleted, false),
        eq(jobs.keepForever, false),
        lt(jobs.createdAt, before),
        or(eq(jobs.status, "failed"), and(eq(jobs.status, "done"), eq(jobs.verdict, "cannot_machine"))),
      ),
    );
  return rows.filter((r) => r.status === "failed" || reportStatus(r.report) !== "ok").map((r) => ({ id: r.id }));
}

function reportStatus(raw: unknown): string | null {
  const parsed = parseJson(raw);
  return typeof parsed === "object" && parsed !== null && "status" in parsed && typeof parsed.status === "string" ? parsed.status : null;
}

export async function markInputDeleted(id: string): Promise<void> {
  await db.update(jobs).set({ inputDeleted: true }).where(eq(jobs.id, id));
}

/** Ids of every job that still has a row and a folder (for the orphan sweep). */
export async function liveJobIds(): Promise<Set<string>> {
  const rows = await db.select({ id: jobs.id }).from(jobs).where(isNull(jobs.deletedAt));
  return new Set(rows.map((r) => r.id));
}

/** Finished jobs that may be deleted to make room: not kept, not deleted. failed / can't-machine first, then oldest first. */
export async function quotaCandidates(): Promise<{ id: string; rank: number }[]> {
  const rows = await db
    .select({ id: jobs.id, status: jobs.status, verdict: jobs.verdict })
    .from(jobs)
    .where(and(isNull(jobs.deletedAt), eq(jobs.keepForever, false), inArray(jobs.status, ["done", "failed"])))
    .orderBy(asc(jobs.createdAt));
  return rows.map((r) => ({ id: r.id, rank: r.status === "failed" || r.verdict === "cannot_machine" || r.verdict === null ? 0 : 1 }));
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

/** A database round trip, giving up after `timeoutMs`. */
export async function pingDb(timeoutMs = 2000): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`database did not answer within ${timeoutMs} ms`)), timeoutMs);
  });
  try {
    await Promise.race([db.execute(sql`select 1`), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export function readCheck(row: JobRow): StoredCheck | null {
  return row.check == null ? null : checkSchema.parse(parseJson(row.check));
}

/** The stored origin of a generated job. Bad JSON never crashes a page: it is logged and read as "no origin". */
export function readOrigin(row: JobRow): JobOrigin | null {
  if (row.origin == null) return null;
  try {
    const parsed = jobOriginSchema.safeParse(parseJson(row.origin));
    if (parsed.success) return parsed.data;
    logger.error("stored job origin is not valid", { id: row.id, problem: parsed.error.message.slice(0, 300) });
  } catch (err) {
    logger.error("stored job origin is not readable", { id: row.id, error: err instanceof Error ? err.message : String(err) });
  }
  return null;
}

export function readCamSummary(row: JobRow): CamSummary | null {
  return row.camSummary == null ? null : camSummarySchema.parse(parseJson(row.camSummary));
}

export async function getSettings(): Promise<{ fitOffsets: FitOffsets; speed: SpeedSettings; tubeVendor: TubeVendorId; updatedAt: Date | null; updatedBy: string }> {
  const [row] = await db.select().from(schema.cncSettings).where(eq(schema.cncSettings.id, 1));
  if (!row) return { fitOffsets: DEFAULT_FIT_OFFSETS, speed: {}, tubeVendor: DEFAULT_TUBE_VENDOR, updatedAt: null, updatedBy: "" };
  const vendor = tubeVendorSchema.safeParse(row.tubeVendor);
  return { fitOffsets: fitOffsetsSchema.parse(parseJson(row.fitOffsets)), speed: speedSchema.parse(parseJson(row.speed)), tubeVendor: vendor.success ? vendor.data : DEFAULT_TUBE_VENDOR, updatedAt: row.updatedAt, updatedBy: row.updatedBy };
}

/** `tubeVendor` undefined = leave the team's vendor as it is. */
export async function saveSettings(fitOffsets: FitOffsets, speed: SpeedSettings, updatedBy: string, tubeVendor?: TubeVendorId): Promise<void> {
  const now = new Date();
  await db
    .insert(schema.cncSettings)
    .values({ id: 1, fitOffsets, speed, ...(tubeVendor ? { tubeVendor } : {}), updatedAt: now, updatedBy })
    .onConflictDoUpdate({ target: schema.cncSettings.id, set: { fitOffsets, speed, ...(tubeVendor ? { tubeVendor } : {}), updatedAt: now, updatedBy } });
}
