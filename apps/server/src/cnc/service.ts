import { createLogger } from "../lib/logger";
import { reporter } from "./glitchtip";
import { processJob } from "./pipeline";
import { JobQueue, UnfinishedByIp } from "./queue";
import { expiryFor } from "./retention-policy";
import * as repo from "./repo";

const logger = createLogger("cnc");

export const MAX_ATTEMPTS = 3;
export const RECOVER_EVERY_MS = 2 * 60_000;
export const GAVE_UP_TEXT = "This part stopped the checker three times, so we gave up on it. Export a simpler STEP of just this one part and try again, or ask a mentor.";

/** Unfinished jobs per visitor, so one person can't fill the line. */
export const unfinishedByIp = new UnfinishedByIp();

/** The one queue for this server process. */
export const jobQueue = new JobQueue(async (id) => {
  try {
    await processJob(id);
  } finally {
    unfinishedByIp.release(id);
  }
});

/**
 * Jobs left in queued/analyzing (a restart, or a database hiccup while a job was finishing) go back in the queue,
 * oldest first. A job that already started 3 times is failed for good so a file that kills the server can't loop.
 */
export async function recoverJobs(queue: Pick<JobQueue, "recover"> = jobQueue, now: () => Date = () => new Date()): Promise<number> {
  const stuck = await repo.unfinishedJobs();
  const retry: string[] = [];
  for (const job of stuck) {
    if (job.attempts >= MAX_ATTEMPTS) {
      await repo.failJob(job.id, GAVE_UP_TEXT, expiryFor("failed", now()));
      logger.error("gave up on a job after repeated crashes", { id: job.id, attempts: job.attempts });
      void reporter.capture(new Error(`CNC job ${job.id} gave up after ${job.attempts} attempts`), { tags: { kind: "attempts" } });
    } else {
      retry.push(job.id);
    }
  }
  queue.recover(retry);
  return stuck.length;
}

/** At boot and then every 2 minutes. The timer doesn't keep the process alive by itself. */
export function startCnc(everyMs: number = RECOVER_EVERY_MS): () => void {
  const tick = () => {
    recoverJobs().catch((err: unknown) => logger.error("could not recover unfinished jobs", { error: err instanceof Error ? err.message : String(err) }));
  };
  tick();
  const timer = setInterval(tick, everyMs);
  timer.unref();
  return () => clearInterval(timer);
}
