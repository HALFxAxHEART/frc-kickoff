import { readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { env } from "../config/env";
import { createLogger } from "../lib/logger";
import { reporter } from "./glitchtip";
import { FIXED_FILES, dataRoot, isJobId, jobDir, jobFile } from "./paths";
import * as repo from "./repo";
import { dirSizeBytes } from "./storage";

const logger = createLogger("cnc-retention");

const DAY_MS = 86_400_000;
/** failed / unreadable jobs keep their STEP file only this long (nothing useful is in it) */
export const FAILED_INPUT_DAYS = 7;
/** a job folder with no database row is only swept once it is older than this (an upload may still be mid-write) */
export const ORPHAN_MIN_AGE_MS = 3_600_000;

export interface RetentionResult {
  /** every job whose folder was deleted this pass (expired + made room for the quota) */
  deleted: string[];
  /** deleted only to get under CNC_MAX_TOTAL_GB */
  quotaDeleted: string[];
  /** folders with no row, removed */
  orphans: string[];
  /** failed / unreadable jobs whose input.step was removed early */
  inputsRemoved: string[];
  errors: number;
}

export interface RetentionOptions {
  /** quota for the jobs folder, bytes; default CNC_MAX_TOTAL_GB */
  maxTotalBytes?: number;
}

export function quotaBytes(): number {
  return Math.floor(env.CNC_MAX_TOTAL_GB * 1024 * 1024 * 1024);
}

/**
 * One cleanup pass, idempotent:
 *  1. delete expired jobs (files first, then mark the row deleted; the row stays for stats). keep_forever is never listed.
 *  2. remove input.step of failed / unreadable jobs older than 7 days.
 *  3. sweep job folders that have no row and are older than an hour.
 *  4. enforce the storage quota: delete the oldest non-kept jobs, failed / can't-machine first, then pass / warnings.
 */
export async function runRetention(now: Date = new Date(), root: string = dataRoot(), opts: RetentionOptions = {}): Promise<RetentionResult> {
  const result: RetentionResult = { deleted: [], quotaDeleted: [], orphans: [], inputsRemoved: [], errors: 0 };
  const fail = (what: string, id: string, err: unknown) => {
    result.errors++;
    logger.error(what, { id, error: err instanceof Error ? err.message : String(err) });
    void reporter.capture(err, { tags: { stage: "retention", jobId: id } });
  };

  for (const { id } of await repo.expiredJobs(now)) {
    try {
      await rm(jobDir(id, root), { recursive: true, force: true });
      await repo.markDeleted(id, now);
      result.deleted.push(id);
    } catch (err) {
      fail("could not delete an expired job", id, err);
    }
  }

  for (const { id } of await repo.staleInputJobs(new Date(now.getTime() - FAILED_INPUT_DAYS * DAY_MS))) {
    try {
      await rm(jobFile(id, FIXED_FILES.input, root), { force: true });
      await repo.markInputDeleted(id);
      result.inputsRemoved.push(id);
    } catch (err) {
      fail("could not remove the STEP of a failed job", id, err);
    }
  }

  try {
    const live = await repo.liveJobIds();
    for (const name of await readdir(join(root, "jobs")).catch((err: unknown) => {
      if (err instanceof Error && "code" in err && err.code === "ENOENT") return [] as string[];
      throw err;
    })) {
      if (!isJobId(name) || live.has(name.toLowerCase())) continue;
      const dir = jobDir(name, root);
      const info = await stat(dir);
      if (now.getTime() - info.mtimeMs < ORPHAN_MIN_AGE_MS) continue;
      await rm(dir, { recursive: true, force: true });
      result.orphans.push(name);
    }
  } catch (err) {
    fail("orphan sweep failed", "-", err);
  }

  try {
    const limit = opts.maxTotalBytes ?? quotaBytes();
    let total = await dirSizeBytes(join(root, "jobs"));
    if (total > limit) {
      const candidates = (await repo.quotaCandidates()).sort((a, b) => a.rank - b.rank);
      for (const { id } of candidates) {
        if (total <= limit) break;
        try {
          const size = await dirSizeBytes(jobDir(id, root));
          await rm(jobDir(id, root), { recursive: true, force: true });
          await repo.markDeleted(id, now);
          total -= size;
          result.deleted.push(id);
          result.quotaDeleted.push(id);
        } catch (err) {
          fail("could not delete a job to free space", id, err);
        }
      }
      if (total > limit) {
        logger.error("still over the storage quota after deleting every job that may go", { totalBytes: total, limitBytes: limit });
        void reporter.captureThrottled("quota", 3_600_000, new Error("CNC storage is over its quota and nothing more can be deleted (everything left is kept or running)"), { tags: { stage: "quota" } });
      }
    }
  } catch (err) {
    fail("storage quota pass failed", "-", err);
  }

  logger.info("retention pass", { deleted: result.deleted.length, quotaDeleted: result.quotaDeleted.length, orphans: result.orphans.length, inputsRemoved: result.inputsRemoved.length, errors: result.errors });
  return result;
}

const HOUR_MS = 3_600_000;

/** Total size of everything stored, bytes (used by the upload path to decide when to run a pass). */
export async function storedBytes(root: string = dataRoot()): Promise<number> {
  return dirSizeBytes(join(root, "jobs"));
}

let passRunning = false;
/** Start a pass in the background unless one is already running (an upload that pushed the folder over the quota calls this). */
export function runRetentionSoon(): void {
  if (passRunning) return;
  passRunning = true;
  runRetention()
    .catch((err: unknown) => {
      logger.error("retention pass failed", { error: err instanceof Error ? err.message : String(err) });
      void reporter.capture(err, { tags: { stage: "retention" } });
    })
    .finally(() => {
      passRunning = false;
    });
}

/** At boot, then every hour. The timer doesn't keep the process alive by itself. */
export function startRetentionTimer(): () => void {
  runRetentionSoon();
  const timer = setInterval(runRetentionSoon, HOUR_MS);
  timer.unref();
  return () => clearInterval(timer);
}
