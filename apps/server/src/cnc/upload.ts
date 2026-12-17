import { mkdir, rm } from "node:fs/promises";
import { materialIdSchema } from "@frckickoff/shared";
import { env } from "../config/env";
import { createLogger } from "../lib/logger";
import { type AdmissionDeps, LIMITS, checkAdmission, defaultAdmissionBase, recordAdmission } from "./admission";
import { reporter } from "./glitchtip";
import { MultipartError, boundaryOf, readMultipart, type PartInfo, type PartSink } from "./multipart";
import { settingsKey } from "./model";
import { FIXED_FILES, jobDir, jobFile, sanitizeDisplay, sanitizeJobName } from "./paths";
import { clientIp } from "./rate-limit";
import * as repo from "./repo";
import { runRetentionSoon, storedBytes, quotaBytes } from "./retention";

const logger = createLogger("cnc-upload");

/** multipart framing + the two small text fields */
const MULTIPART_OVERHEAD = 64 * 1024;
const MAX_TEXT_FIELD = 2000;

export { LIMITS };

export interface UploadDeps extends AdmissionDeps {
  maxBytes: number;
  proxyHops: number;
  /** uploads being received right now (shared counter) */
  inFlight: { n: number };
  insertJob?: typeof repo.insertJob;
}

export function defaultUploadDeps(queue: UploadDeps["queue"], unfinished: UploadDeps["unfinished"]): UploadDeps {
  return {
    queue,
    ...defaultAdmissionBase(),
    maxBytes: Math.floor(env.CNC_MAX_UPLOAD_MB * 1024 * 1024),
    proxyHops: env.CNC_PROXY_HOPS,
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
  const limit = deps.maxBytes + MULTIPART_OVERHEAD;
  const refusal = await checkAdmission(ip, deps, "upload", () => {
    const declared = Number(req.headers.get("content-length") ?? "");
    return Number.isFinite(declared) && declared > limit ? { status: 413, error: tooBig(deps.maxBytes).text, headers: {} } : null;
  });
  if (refusal) return json(refusal.status, { error: refusal.error }, refusal.headers);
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
    recordAdmission(ip, deps);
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
