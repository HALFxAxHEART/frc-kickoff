import { mkdir, rm, writeFile } from "node:fs/promises";
import { materialIdSchema } from "@frckickoff/shared";
import { env } from "../config/env";
import { createLogger } from "../lib/logger";
import { diskUsedPct } from "./disk";
import { reporter } from "./glitchtip";
import { FIXED_FILES, dataRoot, jobDir, jobFile, sanitizeDisplay, sanitizeJobName } from "./paths";
import type { JobQueue } from "./queue";
import { RateLimiter, clientIp } from "./rate-limit";
import * as repo from "./repo";

const logger = createLogger("cnc-upload");

/** multipart framing + the two small text fields */
const MULTIPART_OVERHEAD = 64 * 1024;

export interface UploadDeps {
  queue: Pick<JobQueue, "enqueue">;
  limiter: RateLimiter;
  maxBytes: number;
  diskMaxPct: number;
  proxyHops: number;
  root: string;
  /** injectable for tests */
  diskUsed?: (dir: string) => Promise<number>;
  insertJob?: typeof repo.insertJob;
}

export function defaultUploadDeps(queue: Pick<JobQueue, "enqueue">): UploadDeps {
  return {
    queue,
    limiter: new RateLimiter(10, 10 * 60_000),
    maxBytes: Math.floor(env.CNC_MAX_UPLOAD_MB * 1024 * 1024),
    diskMaxPct: env.CNC_DISK_MAX_PCT,
    proxyHops: env.CNC_PROXY_HOPS,
    root: dataRoot(),
  };
}

function json(status: number, body: Record<string, unknown>, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
}

class TooLarge extends Error {}

/** Read the body but stop (and cancel the upload) the moment it passes `limit` bytes. */
async function readCapped(req: Request, limit: number): Promise<Uint8Array<ArrayBuffer>> {
  if (!req.body) return new Uint8Array(0);
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel().catch(() => undefined);
      throw new TooLarge();
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}

const STEP_MAGIC = "ISO-10303-21";

export function looksLikeStep(bytes: Uint8Array): boolean {
  // Allow a UTF-8 BOM and leading whitespace; the header must then start with the STEP magic.
  let i = 0;
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) i = 3;
  while (i < bytes.length && (bytes[i] === 0x20 || bytes[i] === 0x09 || bytes[i] === 0x0a || bytes[i] === 0x0d)) i++;
  const head = new TextDecoder("latin1").decode(bytes.subarray(i, i + STEP_MAGIC.length));
  return head === STEP_MAGIC;
}

export async function handleUpload(req: Request, socketIp: string | null, deps: UploadDeps): Promise<Response> {
  if (req.method !== "POST") return json(405, { error: "Use POST to upload." }, { allow: "POST" });

  const ip = clientIp(req.headers.get("x-forwarded-for"), socketIp, deps.proxyHops);
  if (!deps.limiter.allow(ip)) {
    return json(429, { error: "Too many uploads from your network. Wait a few minutes and try again." }, { "retry-after": "600" });
  }

  const limit = deps.maxBytes + MULTIPART_OVERHEAD;
  const declared = Number(req.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > limit) {
    return json(413, { error: `That file is too big. The limit is ${Math.round(deps.maxBytes / 1024 / 1024)} MB.` });
  }

  const used = await (deps.diskUsed ?? diskUsedPct)(deps.root);
  if (used > deps.diskMaxPct) {
    logger.error("disk guard: refusing uploads", { usedPct: used, maxPct: deps.diskMaxPct });
    void reporter.capture(new Error(`CNC disk is ${used}% full (limit ${deps.diskMaxPct}%)`), { tags: { kind: "disk-guard" } });
    return json(507, { error: "The part checker is out of storage space right now, so it can't take uploads. A mentor has been alerted." });
  }

  const contentType = req.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("multipart/form-data")) {
    return json(400, { error: "Upload the STEP file as a form (multipart)." });
  }

  let body: Uint8Array<ArrayBuffer>;
  try {
    body = await readCapped(req, limit);
  } catch (err) {
    if (err instanceof TooLarge) return json(413, { error: `That file is too big. The limit is ${Math.round(deps.maxBytes / 1024 / 1024)} MB.` });
    logger.warn("upload body read failed", { error: err instanceof Error ? err.message : String(err) });
    return json(400, { error: "The upload was cut off. Try again." });
  }

  let form: FormData;
  try {
    form = await new Response(new Blob([body]), { headers: { "content-type": contentType } }).formData();
  } catch {
    return json(400, { error: "That upload could not be read. Try again." });
  }

  const file = form.get("file");
  if (!(file instanceof File)) return json(400, { error: "Choose a .step file to upload." });
  if (!/\.(step|stp)$/i.test(file.name)) return json(400, { error: "Only .step or .stp files can be checked." });
  if (file.size === 0) return json(400, { error: "That file is empty." });
  if (file.size > deps.maxBytes) return json(413, { error: `That file is too big. The limit is ${Math.round(deps.maxBytes / 1024 / 1024)} MB.` });

  const material = materialIdSchema.safeParse(form.get("material"));
  if (!material.success) return json(400, { error: "Pick a material." });

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!looksLikeStep(bytes)) return json(400, { error: "That doesn't look like a STEP file (it should start with ISO-10303-21). Export a STEP from Onshape." });

  const rawName = form.get("name");
  const displayFilename = sanitizeDisplay(file.name) || "part.step";
  const nameText = typeof rawName === "string" ? sanitizeDisplay(rawName, 80) : "";
  const name = nameText || sanitizeJobName(displayFilename, "part");

  const id = crypto.randomUUID();
  const sha256 = new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
  try {
    await mkdir(jobDir(id, deps.root), { recursive: true });
    await writeFile(jobFile(id, FIXED_FILES.input, deps.root), bytes);
    await (deps.insertJob ?? repo.insertJob)({ id, filename: displayFilename, sha256, bytes: bytes.byteLength, material: material.data, name });
  } catch (err) {
    await rm(jobDir(id, deps.root), { recursive: true, force: true }).catch(() => undefined);
    logger.error("could not store an upload", { error: err instanceof Error ? err.message : String(err) });
    void reporter.capture(err, { tags: { stage: "upload-store" } });
    return json(500, { error: "We couldn't save that upload. Please try again." });
  }
  deps.queue.enqueue(id);
  // Never log the file contents or the client file name.
  logger.info("upload accepted", { id, bytes: bytes.byteLength, material: material.data });
  return json(202, { id });
}
