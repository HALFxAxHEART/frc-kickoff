import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { env } from "../config/env";
import { diskUsedPct } from "./disk";
import { geometryHealthy } from "./geometry";
import { dataRoot } from "./paths";
import * as repo from "./repo";

export interface HealthReport {
  ok: boolean;
  db: { ok: boolean; detail: string };
  dataDir: { ok: boolean; detail: string; usedPct: number | null };
  geometry: { ok: boolean; detail: string };
  queueLength: number;
}

export async function cncHealth(queueLength: number): Promise<HealthReport> {
  const db = await repo
    .pingDb()
    .then(() => ({ ok: true, detail: "ok" }))
    .catch((err: unknown) => ({ ok: false, detail: err instanceof Error ? err.message : String(err) }));

  const root = dataRoot();
  let usedPct: number | null = null;
  const dataDir = await (async () => {
    try {
      await mkdir(root, { recursive: true });
      const probe = join(root, `.health-${randomUUID()}`);
      await writeFile(probe, "ok");
      await rm(probe, { force: true });
      usedPct = await diskUsedPct(root);
      if (usedPct > env.CNC_DISK_MAX_PCT) return { ok: false, detail: `disk ${usedPct}% full (limit ${env.CNC_DISK_MAX_PCT}%)`, usedPct };
      return { ok: true, detail: `writable, disk ${usedPct}% used`, usedPct };
    } catch (err) {
      return { ok: false, detail: err instanceof Error ? err.message : String(err), usedPct };
    }
  })();

  const geometry = await geometryHealthy();
  return { ok: db.ok && dataDir.ok && geometry.ok, db, dataDir, geometry, queueLength };
}
