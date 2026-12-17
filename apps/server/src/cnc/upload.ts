import { mkdir, rm } from "node:fs/promises";
import { materialIdSchema } from "@frckickoff/shared";
import { env } from "../config/env";
import { createLogger } from "../lib/logger";
import { diskUsedPct } from "./disk";
import { geometryHealthy } from "./geometry";
import { reporter } from "./glitchtip";
import { MultipartError, boundaryOf, readMultipart, type PartInfo, type PartSink } from "./multipart";
import { settingsKey } from "./model";
import { FIXED_FILES, dataRoot, jobDir, jobFile, sanitizeDisplay, sanitizeJobName } from "./paths";
import type { UnfinishedByIp } from "./queue";
import { RateLimiter, clientIp } from "./rate-limit";
import * as repo from "./repo";
import { runRetentionSoon, storedBytes, quotaBytes } from "./retention";

const logger = createLogger("cnc-upload");

/** multipart framing + the two small text fields */
const MULTIPART_OVERHEAD = 64 * 1024;
const MAX_TEXT_FIELD = 2000;

/** Plain-words limits (see docs/cnc-ops.md) */
export const LIMITS = {
  perIp: { max: 30, windowMs: 10 * 60_000 },
  global: { max: 60, windowMs: 60 * 60_000 },
  queueMax: 20,
  unfinishedPerIp: 2,
  inFlight: 2,
} as const;

export interface UploadDeps {
  queue: { enqueue(id: string): void; readonly length?: number };
  /** accepted uploads per visitor (30 per 10 minutes) */
  limiter: RateLimiter;
  /** accepted uploads for the whole site (60 per hour) */
  globalLimiter: RateLimiter;
  maxBytes: number;
  diskMaxPct: number;
  proxyHops: number;
  root: string;
  /** uploads being received right now (shared counter) */
  inFlight: { n: number };
  unfinished: Pick<UnfinishedByIp, "add" | "count">;
  /** injectable for tests */
  diskUsed?: (dir: string) => Promise<number>;
  insertJob?: typeof repo.insertJob;
  workerHealthy?: () => Promise<{ ok: boolean; detail: string }>;
  /** called after an upload is stored: the default starts a cleanup pass when the folder is over its quota */
  afterStore?: () => Promise<void>;
}

export function defaultUploadDeps(queue: UploadDeps["queue"], unfinished: UploadDeps["unfinished"]): UploadDeps {
  return {
    queue,
    limiter: new RateLimiter(LIMITS.perIp.max, LIMITS.perIp.windowMs),
    globalLimiter: new RateLimiter(LIMITS.global.max, LIMITS.global.windowMs),
    maxBytes: Math.floor(env.CNC_MAX_UPLOAD_MB * 1024 * 1024),
    diskMaxPct: env.CNC_DISK_MAX_PCT,
    proxyHops: env.CNC_PROXY_HOPS,
    root: dataRoot(),
    inFlight: { n: 0 },
    unfinished,
  };
}

function json(status: number, body: Record<string, unknown>, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
}

class Rejected extends Error {
  constructor(readonly status: number, readonly text: string) {
    super(text);
  }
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

const tooBig = (maxBytes: number): Rejected => new Rejected(413, `That file is too big. The limit is ${Math.round(maxBytes / 1024 / 1024)} MB.`);
const notStep = (): Rejected => new Rejected(400, "That doesn't look like a STEP file (it should start with ISO-10303-21). Export a STEP from Onshape.");

/** What the multipart reader collected: the file went to disk, the small fields stayed as text. */
interface Received {
  fileName: string | null;
  bytes: number;
  sha256: string | null;
  fields: Map<string, string>;
}

async function receive(req: Request, contentType: string, id: string, deps: UploadDeps): Promise<Received> {
  const boundary = boundaryOf(contentType);
  if (!boundary || !req.body) throw new Rejected(400, "Upload the STEP file as a form (multipart).");
  const limit = deps.maxBytes + MULTIPART_OVERHEAD;
  const out: Received = { fileName: null, bytes: 0, sha256: null, fields: new Map() };
  let seen = 0;
  const open: { writer: { end(): number | Promise<number> } | null } = { writer: null };
  // The whole request body is capped even when the client sends no Content-Length (the stream is cut off here).
  const capped = req.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        seen += chunk.byteLength;
        if (seen > limit) throw tooBig(deps.maxBytes);
        controller.enqueue(chunk);
      },
    }),
  );

  const onPart = async (info: PartInfo): Promise<PartSink | null> => {
    if (info.filename !== null && info.name === "file" && out.fileName === null) {
      out.fileName = info.filename;
      await mkdir(jobDir(id, deps.root), { recursive: true });
      const writer = Bun.file(jobFile(id, FIXED_FILES.input, deps.root)).writer();
      open.writer = writer;
      const hasher = new Bun.CryptoHasher("sha256");
      const head: number[] = [];
      let magicChecked = false;
      const checkMagic = () => {
        magicChecked = true;
        if (!looksLikeStep(Uint8Array.from(head))) throw notStep();
      };
      return {
        async write(chunk) {
          out.bytes += chunk.byteLength;
          if (out.bytes > deps.maxBytes) throw tooBig(deps.maxBytes);
          // Look at the first bytes right away so a wrong file is turned away before the rest is stored.
          if (!magicChecked) {
            for (let i = 0; i < chunk.byteLength && head.length < 64; i++) head.push(chunk[i] as number);
            if (head.length >= 64) checkMagic();
          }
          hasher.update(chunk);
          writer.write(chunk);
          await writer.flush();
        },
        async end() {
          if (!magicChecked) checkMagic();
          open.writer = null;
          await writer.end();
          out.sha256 = hasher.digest("hex");
        },
      };
    }
    if (info.filename === null && info.name !== null && !out.fields.has(info.name)) {
      const name = info.name;
      const pieces: Buffer[] = [];
      let size = 0;
      return {
        write(chunk) {
          size += chunk.byteLength;
          if (size > MAX_TEXT_FIELD) throw new Rejected(400, "That upload could not be read. Try again.");
          pieces.push(Buffer.from(chunk));
        },
        end() {
          out.fields.set(name, Buffer.concat(pieces).toString("utf8"));
        },
      };
    }
    return null;
  };

  try {
    await readMultipart(capped, boundary, onPart);
  } catch (err) {
    // Close the half-written file so no handle is left open; the caller deletes the folder.
    await Promise.resolve(open.writer?.end()).catch(() => undefined);
    // A throw inside the TransformStream arrives here as the same error object.
    if (err instanceof Rejected) throw err;
    if (err instanceof MultipartError) throw new Rejected(400, "That upload could not be read. Try again.");
    logger.warn("upload body read failed", { error: err instanceof Error ? err.message : String(err) });
    throw new Rejected(400, "The upload was cut off. Try again.");
  }
  return out;
}

export async function handleUpload(req: Request, socketIp: string | null, deps: UploadDeps): Promise<Response> {
  if (req.method !== "POST") return json(405, { error: "Use POST to upload." }, { allow: "POST" });

  const ip = clientIp(req.headers.get("x-forwarded-for"), socketIp, deps.proxyHops);
  if (!deps.limiter.peek(ip)) {
    return json(429, { error: "Too many uploads from your network. Wait a few minutes and try again." }, { "retry-after": "600" });
  }
  if (!deps.globalLimiter.peek("all")) {
    return json(429, { error: "The part checker has had a lot of uploads this hour. Try again in a little while." }, { "retry-after": "900" });
  }

  const limit = deps.maxBytes + MULTIPART_OVERHEAD;
  const declared = Number(req.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > limit) return json(413, { error: tooBig(deps.maxBytes).text });

  const used = await (deps.diskUsed ?? diskUsedPct)(deps.root);
  if (used > deps.diskMaxPct) {
    logger.error("disk guard: refusing uploads", { usedPct: used, maxPct: deps.diskMaxPct });
    void reporter.captureThrottled("disk-guard", 3_600_000, new Error(`CNC disk is ${used}% full (limit ${deps.diskMaxPct}%)`), { tags: { kind: "disk-guard" } });
    return json(507, { error: "The part checker is out of storage space right now, so it can't take uploads. A mentor has been alerted." });
  }

  const worker = await (deps.workerHealthy ?? (() => geometryHealthy()))();
  if (!worker.ok) {
    logger.error("refusing an upload: the analyzer is not running", { detail: worker.detail });
    return json(503, { error: "The part checker's analyzer isn't running right now. Try again in a few minutes; a mentor has been told." }, { "retry-after": "120" });
  }
  if ((deps.queue.length ?? 0) >= LIMITS.queueMax) {
    return json(503, { error: "The part checker is very busy (the line is full). Try again in a few minutes." }, { "retry-after": "180" });
  }
  if (deps.unfinished.count(ip) >= LIMITS.unfinishedPerIp) {
    return json(429, { error: `You already have ${LIMITS.unfinishedPerIp} parts waiting to be checked. Wait for one to finish, then upload the next.` }, { "retry-after": "60" });
  }
  if (deps.inFlight.n >= LIMITS.inFlight) {
    return json(503, { error: "Other uploads are arriving right now. Try again in a few seconds." }, { "retry-after": "10" });
  }

  const contentType = req.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("multipart/form-data")) {
    return json(400, { error: "Upload the STEP file as a form (multipart)." });
  }

  deps.inFlight.n++;
  const id = crypto.randomUUID();
  let keepFolder = false;
  try {
    const got = await receive(req, contentType, id, deps);
    if (got.fileName === null) throw new Rejected(400, "Choose a .step file to upload.");
    if (!/\.(step|stp)$/i.test(got.fileName)) throw new Rejected(400, "Only .step or .stp files can be checked.");
    if (got.bytes === 0 || got.sha256 === null) throw new Rejected(400, "That file is empty.");
    const material = materialIdSchema.safeParse(got.fields.get("material"));
    if (!material.success) throw new Rejected(400, "Pick a material.");

    const displayFilename = sanitizeDisplay(got.fileName) || "part.step";
    const nameText = sanitizeDisplay(got.fields.get("name") ?? "", 80);
    const name = nameText || sanitizeJobName(displayFilename, "part");

    // Same file + material + settings as a finished job: hand back that job, store nothing new.
    const settings = await repo.getSettings();
    const duplicate = await repo.findDuplicate(got.sha256, material.data, settingsKey(settings.fitOffsets, settings.speed));
    deps.limiter.hit(ip);
    deps.globalLimiter.hit("all");
    if (duplicate) {
      logger.info("upload matched a finished job", { id: duplicate.id });
      return json(202, { id: duplicate.id, reused: true });
    }

    try {
      await (deps.insertJob ?? repo.insertJob)({ id, filename: displayFilename, sha256: got.sha256, bytes: got.bytes, material: material.data, name });
    } catch (err) {
      logger.error("could not store an upload", { error: err instanceof Error ? err.message : String(err) });
      void reporter.capture(err, { tags: { stage: "upload-store" } });
      throw new Rejected(500, "We couldn't save that upload. Please try again.");
    }
    keepFolder = true;
    deps.unfinished.add(ip, id);
    deps.queue.enqueue(id);
    // Never log the file contents or the client file name.
    logger.info("upload accepted", { id, bytes: got.bytes, material: material.data });
    void (deps.afterStore ?? afterStore)().catch((err: unknown) => logger.error("post-upload check failed", { error: err instanceof Error ? err.message : String(err) }));
    return json(202, { id });
  } catch (err) {
    if (err instanceof Rejected) return json(err.status, { error: err.text });
    logger.error("upload failed", { error: err instanceof Error ? err.message : String(err) });
    void reporter.capture(err, { tags: { stage: "upload" } });
    return json(500, { error: "We couldn't save that upload. Please try again." });
  } finally {
    deps.inFlight.n--;
    if (!keepFolder) await rm(jobDir(id, deps.root), { recursive: true, force: true }).catch((e: unknown) => logger.warn("could not clean up an upload folder", { error: e instanceof Error ? e.message : String(e) }));
  }
}

/** When this upload pushed the stored data over the quota, free space right away instead of waiting for the hourly pass. */
async function afterStore(): Promise<void> {
  if ((await storedBytes()) > quotaBytes()) runRetentionSoon();
}
