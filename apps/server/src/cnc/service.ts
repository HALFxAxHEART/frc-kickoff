import { createLogger } from "../lib/logger";
import { processJob } from "./pipeline";
import { JobQueue } from "./queue";
import * as repo from "./repo";

const logger = createLogger("cnc");

/** The one queue for this server process. */
export const jobQueue = new JobQueue((id) => processJob(id));

/** On boot: jobs left in queued/analyzing by a restart go back in the queue (oldest first). */
export async function recoverJobs(queue: Pick<JobQueue, "recover"> = jobQueue): Promise<number> {
  const stuck = await repo.unfinishedJobs();
  queue.recover(stuck.map((j) => j.id));
  return stuck.length;
}

export function startCnc(): void {
  recoverJobs().catch((err: unknown) => logger.error("could not recover unfinished jobs", { error: err instanceof Error ? err.message : String(err) }));
}
