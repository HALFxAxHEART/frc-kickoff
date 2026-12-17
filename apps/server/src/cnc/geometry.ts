import { chmod, lstat, mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { analyzeResponseSchema, type AnalyzeResponse, type BuildRequest } from "@frckickoff/shared";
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
/** How often the server looks at the heartbeat while it waits for an answer */
const HEARTBEAT_CHECK_MS = 2_000;
/** The worker runs sandboxed; treat its answer as untrusted: a regular file, never huge. */
export const MAX_RESPONSE_BYTES = 20 * 1024 * 1024;
/** Longest PNG we accept from the worker, decoded. A render is a few hundred KB. */
export const MAX_PNG_BYTES = 8 * 1024 * 1024;

const WORKER_DOWN_TEXT = "The part checker's analyzer isn't running right now, so it can't take parts. A mentor has been told. Try again in a few minutes.";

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

/** What the server puts in a request folder: files first, then request.json (so the worker never sees half a request). */
interface QueuedRequest<T> {
  /** extra fields in request.json (op) */
  extra: Record<string, unknown>;
  files: { name: string; bytes: Uint8Array | string }[];
  displayName: string;
  /** called with the worker's answer while the request folder still exists (outputs are read here) */
  onResponse(response: AnalyzeResponse, dir: string): Promise<T>;
  /** words for "it took too long" */
  timeoutText(seconds: number): string;
}

/** Shared by analyzeStep and buildPart: health check, write the request, poll for the answer, always clean up. */
async function runQueued<T>(req: QueuedRequest<T>, opts: GeometryOptions): Promise<T> {
  const root = resolve(opts.queueDir ?? env.GEOMETRY_QUEUE_DIR);
  const timeoutMs = opts.timeoutMs ?? GEOMETRY_TIMEOUT_MS;
  const pollMs = opts.pollMs ?? POLL_MS;
  const requestId = crypto.randomUUID();
  const dir = join(root, requestId);
  // Fail fast: with no worker there is no point waiting two and a half minutes.
  const before = await geometryHealthy(root);
  if (!before.ok) throw new GeometryError(WORKER_DOWN_TEXT, `geometry worker not healthy before queuing: ${before.detail}`);
  try {
    // The server runs as root and the worker as another user, so open the modes up explicitly (umask would trim them).
    await mkdir(dir, { recursive: true, mode: 0o777 });
    await chmod(dir, 0o777);
    for (const f of req.files) {
      await writeFile(join(dir, f.name), f.bytes, { mode: 0o666 });
      await chmod(join(dir, f.name), 0o666);
    }
    const request = { requestId, ...req.extra, filename: sanitizeDisplay(req.displayName), createdAt: new Date().toISOString() };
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
    let lastBeatCheck = Date.now();
    for (;;) {
      const raw = await readResponse(responsePath);
      if (raw !== null) return await req.onResponse(parseResponse(raw), dir);
      if (Date.now() - lastBeatCheck >= HEARTBEAT_CHECK_MS) {
        lastBeatCheck = Date.now();
        // Worker died after we queued the file and nobody picked it up: stop waiting.
        if (await pathExists(join(dir, "request.json"))) {
          const hb = await geometryHealthy(root);
          if (!hb.ok) throw new GeometryError(WORKER_DOWN_TEXT, `geometry worker went away while request ${requestId} was unclaimed: ${hb.detail}`);
        }
      }
      if (Date.now() >= deadline) {
        throw new GeometryError(req.timeoutText(Math.round(timeoutMs / 1000)), `geometry queue timeout for request ${requestId}`);
      }
      await Bun.sleep(pollMs);
    }
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function analyzeStep(bytes: Uint8Array, displayName: string, opts: GeometryOptions = {}): Promise<AnalyzeResponse> {
  return runQueued(
    {
      extra: {},
      files: [{ name: "input.step", bytes }],
      displayName,
      onResponse: async (response) => response,
      timeoutText: (s) => `The analyzer didn't answer within ${s} seconds, so we stopped. Try again, or export a simpler STEP of just this one part.`,
    },
    opts,
  );
}

/** Biggest generated STEP and DXF we accept from the worker (a lightened plate is a few MB at most). */
export const MAX_OUTPUT_STEP_BYTES = 50 * 1024 * 1024;
export const MAX_OUTPUT_DXF_BYTES = 20 * 1024 * 1024;

const BUILD_FAILED_TEXT = "The part builder sent back something unexpected.";

/** A file the worker wrote: null when it isn't there; refuses symlinks, non-files and anything over `max` bytes. */
export async function readWorkerOutput(path: string, max: number, label: string): Promise<Uint8Array | null> {
  let info;
  try {
    info = await lstat(path);
  } catch (err) {
    if (err instanceof Error && "code" in err && err.code === "ENOENT") return null;
    throw err;
  }
  if (!info.isFile()) throw new GeometryError(BUILD_FAILED_TEXT, `geometry ${label} is not a regular file`);
  if (info.size > max) throw new GeometryError(BUILD_FAILED_TEXT, `geometry ${label} is ${info.size} bytes (limit ${max})`);
  return new Uint8Array(await readFile(path));
}

export interface BuiltPart {
  /** the analysis of the generated part (report + renders), exactly like an upload's */
  response: AnalyzeResponse;
  step: Uint8Array;
  /** plate cuts only */
  dxf: Uint8Array | null;
}

/**
 * Ask the worker to build a part (op "build"): build.json (+ input.step for plate cuts), then request.json. The worker
 * answers with the analysis of the generated part and leaves output.step (and output.dxf) in the request folder.
 */
export async function buildPart(build: BuildRequest, base: Uint8Array | null, displayName: string, opts: GeometryOptions = {}): Promise<BuiltPart> {
  if (build.kind === "plate_cut" && base === null) throw new GeometryError("The original file is gone, upload it again.", "plate_cut build without a base STEP");
  const files: { name: string; bytes: Uint8Array | string }[] = [{ name: "build.json", bytes: JSON.stringify(build) }];
  if (build.kind === "plate_cut" && base) files.push({ name: "input.step", bytes: base });
  return runQueued<BuiltPart>(
    {
      extra: { op: "build" },
      files,
      displayName,
      timeoutText: (s) => `Building the part took longer than ${s} seconds, so we stopped. Try fewer or simpler pockets.`,
      async onResponse(response, dir) {
        if (response.report.status !== "ok") {
          const why = response.report.error ?? "";
          // The worker's own words are plain; pass them on (bounded) so the student sees what to change.
          const words = why.replace(/\s+/g, " ").trim().slice(0, 300);
          throw new GeometryError(words ? `The part builder could not make this part: ${words}` : "The part builder could not make this part. Change the pattern a little and try again.", `geometry build failed: ${why}`);
        }
        const step = await readWorkerOutput(join(dir, "output.step"), MAX_OUTPUT_STEP_BYTES, "output.step");
        if (step === null || step.byteLength === 0) throw new GeometryError(BUILD_FAILED_TEXT, "geometry answered ok but wrote no output.step");
        const dxf = await readWorkerOutput(join(dir, "output.dxf"), MAX_OUTPUT_DXF_BYTES, "output.dxf");
        return { response, step, dxf };
      },
    },
    opts,
  );
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch (err) {
    if (err instanceof Error && "code" in err && err.code === "ENOENT") return false;
    throw err;
  }
}

/** The answer file, or null while it isn't there yet. Refuses symlinks and anything that isn't a plain file under 20 MB. */
export async function readResponse(path: string): Promise<string | null> {
  let info;
  try {
    info = await lstat(path);
  } catch (err) {
    if (err instanceof Error && "code" in err && err.code === "ENOENT") return null;
    throw err;
  }
  if (!info.isFile()) throw new GeometryError("The part checker sent back something unexpected.", "geometry response.json is not a regular file");
  if (info.size > MAX_RESPONSE_BYTES) throw new GeometryError("The part checker sent back something unexpected.", `geometry response.json is ${info.size} bytes (limit ${MAX_RESPONSE_BYTES})`);
  return readFile(path, "utf8");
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
