import { chmod, mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { analyzeResponseSchema, type AnalyzeResponse } from "@frckickoff/shared";
import { z } from "zod";
import { env } from "../config/env";
import { sanitizeDisplay } from "./paths";

/**
 * The geometry worker has no network: requests go through a shared folder (GEOMETRY_QUEUE_DIR).
 * Per request: <dir>/<uuid>/input.step, then request.json (written as .tmp and renamed, so the worker
 * never sees half a file). The worker answers with response.json. Heartbeat: <dir>/.heartbeat.json.
 */
export const GEOMETRY_TIMEOUT_MS = 150_000;
export const HEARTBEAT_MAX_AGE_MS = 30_000;
const POLL_MS = 500;

/** A failure with words a student can read. `detail` is for the logs and GlitchTip only. */
export class GeometryError extends Error {
  constructor(
    message: string,
    readonly detail: string,
  ) {
    super(message);
    this.name = "GeometryError";
  }
}

export interface GeometryOptions {
  queueDir?: string;
  timeoutMs?: number;
  pollMs?: number;
}

export async function analyzeStep(bytes: Uint8Array, displayName: string, opts: GeometryOptions = {}): Promise<AnalyzeResponse> {
  const root = resolve(opts.queueDir ?? env.GEOMETRY_QUEUE_DIR);
  const timeoutMs = opts.timeoutMs ?? GEOMETRY_TIMEOUT_MS;
  const pollMs = opts.pollMs ?? POLL_MS;
  const requestId = crypto.randomUUID();
  const dir = join(root, requestId);
  try {
    // The server runs as root and the worker as another user, so open the modes up explicitly (umask would trim them).
    await mkdir(dir, { recursive: true, mode: 0o777 });
    await chmod(dir, 0o777);
    await writeFile(join(dir, "input.step"), bytes, { mode: 0o666 });
    await chmod(join(dir, "input.step"), 0o666);
    const request = { requestId, filename: sanitizeDisplay(displayName), createdAt: new Date().toISOString() };
    await writeFile(join(dir, "request.json.tmp"), JSON.stringify(request), { mode: 0o666 });
    await chmod(join(dir, "request.json.tmp"), 0o666);
    await rename(join(dir, "request.json.tmp"), join(dir, "request.json"));
  } catch (err) {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    throw new GeometryError(
      "The part checker couldn't take this file right now. Try again in a few minutes.",
      `could not write to the geometry queue: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  try {
    const deadline = Date.now() + timeoutMs;
    const responsePath = join(dir, "response.json");
    for (;;) {
      const raw = await readIfExists(responsePath);
      if (raw !== null) return parseResponse(raw);
      if (Date.now() >= deadline) {
        throw new GeometryError(
          `The analyzer didn't answer within ${Math.round(timeoutMs / 1000)} seconds, so we stopped. Try again, or export a simpler STEP of just this one part.`,
          `geometry queue timeout for request ${requestId}`,
        );
      }
      await Bun.sleep(pollMs);
    }
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function readIfExists(path: string): Promise<string | null> {
  try {
    return await readFile(path, "utf8");
  } catch (err) {
    if (err instanceof Error && "code" in err && err.code === "ENOENT") return null;
    throw err;
  }
}

function parseResponse(raw: string): AnalyzeResponse {
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch (err) {
    throw new GeometryError("The part checker sent back something unreadable.", `geometry bad JSON: ${err instanceof Error ? err.message : String(err)}`);
  }
  const parsed = analyzeResponseSchema.safeParse(body);
  if (!parsed.success) {
    throw new GeometryError("The part checker sent back something unexpected.", `geometry schema mismatch: ${parsed.error.message.slice(0, 500)}`);
  }
  return parsed.data;
}

const heartbeatSchema = z.object({ at: z.string(), analyzerVersion: z.string().optional(), busy: z.boolean().optional(), queued: z.number().optional() });

export async function geometryHealthy(queueDir: string = env.GEOMETRY_QUEUE_DIR, now: number = Date.now()): Promise<{ ok: boolean; detail: string }> {
  const path = join(resolve(queueDir), ".heartbeat.json");
  try {
    const [raw, st] = await Promise.all([readFile(path, "utf8"), stat(path)]);
    const hb = heartbeatSchema.safeParse(JSON.parse(raw));
    const at = hb.success ? Date.parse(hb.data.at) : NaN;
    // Trust the timestamp inside the file; fall back to the file's mtime if it is unreadable.
    const ageMs = now - (Number.isFinite(at) ? at : st.mtimeMs);
    if (ageMs > HEARTBEAT_MAX_AGE_MS) return { ok: false, detail: `worker heartbeat is ${Math.round(ageMs / 1000)} s old` };
    return { ok: true, detail: hb.success && hb.data.analyzerVersion ? `ok (${hb.data.analyzerVersion})` : "ok" };
  } catch (err) {
    return { ok: false, detail: `no worker heartbeat: ${err instanceof Error ? err.message : String(err)}` };
  }
}
