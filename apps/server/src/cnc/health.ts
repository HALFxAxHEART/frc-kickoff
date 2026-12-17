import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { env } from "../config/env";
import { createLogger } from "../lib/logger";
import { diskUsedPct } from "./disk";
import { geometryHealthy } from "./geometry";
import { dataRoot } from "./paths";
import * as repo from "./repo";

const logger = createLogger("cnc-health");

/** A queued or analyzing job older than this means the pipeline is stuck. */
export const STUCK_JOB_MS = 10 * 60_000;

/** Public answer: short fixed words only. The reasons go to the log. */
export interface HealthReport {
  ok: boolean;
  db: "ok" | "down";
  dataDir: "ok" | "disk full" | "problem";
  geometry: "ok" | "down";
  jobs: "ok" | "stuck";
  queueLength: number;
  /** age of the oldest queued/analyzing job in minutes, or null */
  oldestJobMinutes: number | null;
}

/** The plain /health: is the database answering (2 s limit)? */
export async function basicHealth(): Promise<boolean> {
  try {
    await repo.pingDb(2000);
    return true;
  } catch (err) {
    logger.error("health check: database is not answering", { error: err instanceof Error ? err.message : String(err) });
    return false;
  }
}

export async function cncHealth(queueLength: number): Promise<HealthReport> {
  let dbOk = true;
  let oldestMs: number | null = null;
  try {
    await repo.pingDb(2000);
    oldestMs = await repo.oldestUnfinishedAgeMs();
  } catch (err) {
    dbOk = false;
    logger.error("health: database problem", { error: err instanceof Error ? err.message : String(err) });
  }

  const root = dataRoot();
  let dataDir: HealthReport["dataDir"] = "ok";
  try {
    await mkdir(root, { recursive: true });
    const probe = join(root, `.health-${randomUUID()}`);
    await writeFile(probe, "ok");
    await rm(probe, { force: true });
    const usedPct = await diskUsedPct(root);
    if (usedPct > env.CNC_DISK_MAX_PCT) {
      dataDir = "disk full";
      logger.error("health: disk too full", { usedPct, limit: env.CNC_DISK_MAX_PCT });
    }
  } catch (err) {
    dataDir = "problem";
    logger.error("health: data folder problem", { error: err instanceof Error ? err.message : String(err) });
  }

  const geo = await geometryHealthy();
  if (!geo.ok) logger.error("health: analyzer problem", { detail: geo.detail });

  const jobs = oldestMs !== null && oldestMs > STUCK_JOB_MS ? "stuck" : "ok";
  if (jobs === "stuck") logger.error("health: a job has been waiting too long", { minutes: Math.round((oldestMs ?? 0) / 60_000) });

  return {
    ok: dbOk && dataDir === "ok" && geo.ok && jobs === "ok",
    db: dbOk ? "ok" : "down",
    dataDir,
    geometry: geo.ok ? "ok" : "down",
    jobs,
    queueLength,
    oldestJobMinutes: oldestMs === null ? null : Math.round(oldestMs / 60_000),
  };
}
