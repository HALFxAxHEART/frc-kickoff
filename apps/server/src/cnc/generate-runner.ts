import { createLogger } from "../lib/logger";
import type { GenOutput, GenReply, GenRequest } from "./generate-protocol";

const logger = createLogger("cnc-generate");

/** A normal plate takes well under a second; this is the hard stop for anything else. */
export const GENERATE_TIMEOUT_MS = 10_000;

/** The pattern is the problem (bad layout, too detailed): `message` is for the student. */
export class PatternError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PatternError";
  }
}

/** Run a generator request in a worker thread with a hard time limit. */
export function runGeneratorInWorker(req: GenRequest, timeoutMs: number = GENERATE_TIMEOUT_MS): Promise<GenOutput> {
  return new Promise<GenOutput>((resolve, reject) => {
    const worker = new Worker(new URL("./generate-worker.ts", import.meta.url).href);
    const done = (fn: () => void) => {
      clearTimeout(timer);
      worker.terminate();
      fn();
    };
    const timer = setTimeout(() => {
      logger.warn("generator timed out", { kind: req.kind, timeoutMs });
      done(() => reject(new PatternError("That pattern took too long to work out. Use bigger cells, fewer ribs or fewer features.")));
    }, timeoutMs);
    worker.onmessage = (e: MessageEvent<GenReply>) =>
      done(() => {
        const reply = e.data;
        if (reply.ok) resolve(reply.output);
        else if (reply.user) reject(new PatternError(reply.error));
        else reject(new Error(`generator failed: ${reply.error}`));
      });
    worker.onerror = (e: ErrorEvent) => done(() => reject(new Error(`generator worker crashed: ${e.message}`)));
    worker.postMessage(req);
  });
}
