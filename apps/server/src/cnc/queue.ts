import { createLogger } from "../lib/logger";

const logger = createLogger("cnc-queue");

/**
 * In-process FIFO queue, one job at a time. It survives nothing: on boot the server asks the DB for
 * jobs stuck in queued/analyzing and enqueues them again (recover()).
 */
export class JobQueue {
  private readonly waiting: string[] = [];
  private running: string | null = null;
  private idleWaiters: (() => void)[] = [];

  constructor(private readonly run: (id: string) => Promise<void>) {}

  get length(): number {
    return this.waiting.length + (this.running ? 1 : 0);
  }

  /** How many jobs are ahead of this one (the running one counts), or null when it isn't in the queue. */
  jobsAhead(id: string): number | null {
    if (this.running === id) return 0;
    const i = this.waiting.indexOf(id);
    return i < 0 ? null : i + (this.running ? 1 : 0);
  }

  enqueue(id: string): void {
    if (this.running === id || this.waiting.includes(id)) return;
    this.waiting.push(id);
    void this.pump();
  }

  /** Re-queue jobs a restart interrupted. */
  recover(ids: string[]): void {
    for (const id of ids) this.enqueue(id);
    if (ids.length > 0) logger.info("re-queued unfinished jobs", { count: ids.length });
  }

  /** Resolves when nothing is queued or running (for tests). */
  idle(): Promise<void> {
    if (this.length === 0) return Promise.resolve();
    return new Promise((resolve) => this.idleWaiters.push(resolve));
  }

  private async pump(): Promise<void> {
    if (this.running) return;
    const next = this.waiting.shift();
    if (!next) {
      for (const w of this.idleWaiters.splice(0)) w();
      return;
    }
    this.running = next;
    try {
      await this.run(next);
    } catch (err) {
      // The runner turns its own failures into a failed job; this is the last line of defence.
      logger.error("job runner threw", { id: next, error: err instanceof Error ? err.message : String(err) });
    } finally {
      this.running = null;
      void this.pump();
    }
  }
}

/** Which unfinished jobs each visitor has (in memory; a restart forgets it, which only ever lets someone through). */
export class UnfinishedByIp {
  private readonly ipOf = new Map<string, string>();

  add(ip: string, jobId: string): void {
    this.ipOf.set(jobId, ip);
  }

  release(jobId: string): void {
    this.ipOf.delete(jobId);
  }

  count(ip: string): number {
    let n = 0;
    for (const v of this.ipOf.values()) if (v === ip) n++;
    return n;
  }
}
