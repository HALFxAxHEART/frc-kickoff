import { rm } from "node:fs/promises";
import { createLogger } from "../lib/logger";
import { reporter } from "./glitchtip";
import { dataRoot, jobDir } from "./paths";
import * as repo from "./repo";

const logger = createLogger("cnc-retention");

export interface RetentionResult {
  deleted: string[];
  errors: number;
}

/**
 * Delete expired jobs: files first, then mark the row deleted (the row stays for stats). Idempotent: a
 * job already deleted is skipped by the query, a missing folder is fine. keep_forever jobs are never listed.
 */
export async function runRetention(now: Date = new Date(), root: string = dataRoot()): Promise<RetentionResult> {
  const result: RetentionResult = { deleted: [], errors: 0 };
  const due = await repo.expiredJobs(now);
  for (const { id } of due) {
    try {
      await rm(jobDir(id, root), { recursive: true, force: true });
      await repo.markDeleted(id, now);
      result.deleted.push(id);
    } catch (err) {
      result.errors++;
      logger.error("could not delete an expired job", { id, error: err instanceof Error ? err.message : String(err) });
      void reporter.capture(err, { tags: { stage: "retention", jobId: id } });
    }
  }
  logger.info("retention pass", { deleted: result.deleted.length, errors: result.errors, ids: result.deleted });
  return result;
}

const HOUR_MS = 3_600_000;

/** At boot, then every hour. The timer doesn't keep the process alive by itself. */
export function startRetentionTimer(): () => void {
  const tick = () => {
    runRetention().catch((err: unknown) => {
      logger.error("retention pass failed", { error: err instanceof Error ? err.message : String(err) });
      void reporter.capture(err, { tags: { stage: "retention" } });
    });
  };
  tick();
  const timer = setInterval(tick, HOUR_MS);
  timer.unref();
  return () => clearInterval(timer);
}
