import { env } from "../config/env";
import { createLogger } from "../lib/logger";
import { diskUsedPct } from "./disk";
import { geometryHealthy } from "./geometry";
import { reporter } from "./glitchtip";
import type { UnfinishedByIp } from "./queue";
import { RateLimiter } from "./rate-limit";
import { dataRoot } from "./paths";

const logger = createLogger("cnc-admission");

/** Plain-words limits (see docs/cnc-ops.md). Uploads and generated (lightened / tube) jobs share every one of them. */
export const LIMITS = {
  perIp: { max: 30, windowMs: 10 * 60_000 },
  global: { max: 60, windowMs: 60 * 60_000 },
  queueMax: 20,
  unfinishedPerIp: 2,
  inFlight: 2,
} as const;

/** Everything "may this visitor put one more job in the line?" needs. UploadDeps extends it. */
export interface AdmissionDeps {
  queue: { enqueue(id: string): void; readonly length?: number };
  /** accepted jobs per visitor (30 per 10 minutes) */
  limiter: RateLimiter;
  /** accepted jobs for the whole site (60 per hour) */
  globalLimiter: RateLimiter;
  diskMaxPct: number;
  root: string;
  unfinished: Pick<UnfinishedByIp, "add" | "count">;
  /** injectable for tests */
  diskUsed?: (dir: string) => Promise<number>;
  workerHealthy?: () => Promise<{ ok: boolean; detail: string }>;
  /** every TRY (accepted or not) at a generated job or a lightening source: a looser cap than the one on accepted jobs */
  attempts?: { perIp: RateLimiter; global: RateLimiter };
  /** called after a job is stored: the default starts a cleanup pass when the folder is over its quota */
  afterStore?: () => Promise<void>;
}

/** Tries (not just accepted jobs) per visitor and site-wide for the generate routes. A try is expensive even when it fails. */
export const ATTEMPT_LIMITS = { perIp: { max: 90, windowMs: 10 * 60_000 }, global: { max: 400, windowMs: 60 * 60_000 } } as const;

export function newAttempts(): { perIp: RateLimiter; global: RateLimiter } {
  return { perIp: new RateLimiter(ATTEMPT_LIMITS.perIp.max, ATTEMPT_LIMITS.perIp.windowMs), global: new RateLimiter(ATTEMPT_LIMITS.global.max, ATTEMPT_LIMITS.global.windowMs) };
}

/** Count one try; refuse when the visitor (or the site) has made too many. */
export function checkAttempt(ip: string, deps: Pick<AdmissionDeps, "attempts">): Refusal | null {
  const a = deps.attempts;
  if (!a) return null;
  if (!a.perIp.peek(ip)) return refuse(429, "Too many tries from your network. Wait a few minutes and try again.", { "retry-after": "300" });
  if (!a.global.peek("all")) return refuse(429, "The part builder has had a lot of tries this hour. Try again in a little while.", { "retry-after": "600" });
  a.perIp.hit(ip);
  a.global.hit("all");
  return null;
}

export interface Refusal {
  status: number;
  error: string;
  headers: Record<string, string>;
}

const refuse = (status: number, error: string, headers: Record<string, string> = {}): Refusal => ({ status, error, headers });

/** The limiters of this server process. The upload route and the tRPC generate routes use the SAME ones. */
export function newLimiters(): { limiter: RateLimiter; globalLimiter: RateLimiter } {
  return { limiter: new RateLimiter(LIMITS.perIp.max, LIMITS.perIp.windowMs), globalLimiter: new RateLimiter(LIMITS.global.max, LIMITS.global.windowMs) };
}

/**
 * THE admission check for every new job (upload, lightened plate, generated tube): per-visitor rate, site-wide rate,
 * (upload only: size announced by the client), disk guard, worker alive, queue cap, unfinished jobs per visitor.
 * Returns null when the job may go in, else the refusal to send. Records nothing: call `recordAdmission` once the job
 * is accepted, so a refused request never uses up the allowance.
 */
export async function checkAdmission(ip: string, deps: AdmissionDeps, noun: "upload" | "build", early?: () => Refusal | null): Promise<Refusal | null> {
  const plural = noun === "upload" ? "uploads" : "builds";
  if (!deps.limiter.peek(ip)) {
    return refuse(429, `Too many ${plural} from your network. Wait a few minutes and try again.`, { "retry-after": "600" });
  }
  if (!deps.globalLimiter.peek("all")) {
    return refuse(429, `The part checker has had a lot of ${plural} this hour. Try again in a little while.`, { "retry-after": "900" });
  }
  const early1 = early?.() ?? null;
  if (early1) return early1;

  const used = await (deps.diskUsed ?? diskUsedPct)(deps.root);
  if (used > deps.diskMaxPct) {
    logger.error("disk guard: refusing new jobs", { usedPct: used, maxPct: deps.diskMaxPct });
    void reporter.captureThrottled("disk-guard", 3_600_000, new Error(`CNC disk is ${used}% full (limit ${deps.diskMaxPct}%)`), { tags: { kind: "disk-guard" } });
    return refuse(507, `The part checker is out of storage space right now, so it can't take ${plural}. A mentor has been alerted.`);
  }

  const worker = await (deps.workerHealthy ?? (() => geometryHealthy()))();
  if (!worker.ok) {
    logger.error("refusing a job: the analyzer is not running", { detail: worker.detail });
    return refuse(503, "The part checker's analyzer isn't running right now. Try again in a few minutes; a mentor has been told.", { "retry-after": "120" });
  }
  if ((deps.queue.length ?? 0) >= LIMITS.queueMax) {
    return refuse(503, "The part checker is very busy (the line is full). Try again in a few minutes.", { "retry-after": "180" });
  }
  if (deps.unfinished.count(ip) >= LIMITS.unfinishedPerIp) {
    return refuse(429, `You already have ${LIMITS.unfinishedPerIp} parts waiting to be checked. Wait for one to finish, then ${noun === "upload" ? "upload" : "build"} the next.`, { "retry-after": "60" });
  }
  return null;
}

/** Count an accepted job against the visitor and the whole site. */
export function recordAdmission(ip: string, deps: Pick<AdmissionDeps, "limiter" | "globalLimiter">): void {
  deps.limiter.hit(ip);
  deps.globalLimiter.hit("all");
}

/** The process-wide admission state. index.ts builds it once; the upload route and the tRPC routes read it. */
let shared: AdmissionDeps | null = null;

export function setAdmissionDeps(deps: AdmissionDeps): void {
  shared = deps;
}

export function getAdmissionDeps(): AdmissionDeps {
  if (!shared) throw new Error("admission is not set up yet (index.ts calls setAdmissionDeps at boot)");
  return shared;
}

export function defaultAdmissionBase(): Pick<AdmissionDeps, "limiter" | "globalLimiter" | "attempts" | "diskMaxPct" | "root"> {
  return { ...newLimiters(), attempts: newAttempts(), diskMaxPct: env.CNC_DISK_MAX_PCT, root: dataRoot() };
}
