/**
 * A small streaming multipart/form-data reader. It never holds more than one network chunk plus a few
 * bytes in memory, so a file goes from the socket to disk without being copied four times (the old way:
 * join the chunks, wrap in a Blob, parse with formData(), copy again).
 */
export class MultipartError extends Error {}

export interface PartInfo {
  /** the form field name */
  name: string | null;
  /** set for file parts */
  filename: string | null;
}

export interface PartSink {
  write(chunk: Uint8Array): void | Promise<void>;
  end(): void | Promise<void>;
}

const MAX_HEADER_BYTES = 16 * 1024;

export function boundaryOf(contentType: string): string | null {
  const m = /boundary=(?:"([^"]{1,200})"|([^;\s]{1,200}))/i.exec(contentType);
  return m?.[1] ?? m?.[2] ?? null;
}

function parseHeaders(text: string): PartInfo {
  let name: string | null = null;
  let filename: string | null = null;
  for (const line of text.split("\r\n")) {
    const colon = line.indexOf(":");
    if (colon < 0 || line.slice(0, colon).trim().toLowerCase() !== "content-disposition") continue;
    const value = line.slice(colon + 1);
    const n = /(?:^|[;\s])name="((?:[^"\\]|\\.)*)"/i.exec(value);
    const f = /filename="((?:[^"\\]|\\.)*)"/i.exec(value);
    name = n?.[1] ?? null;
    filename = f?.[1] ?? null;
  }
  return { name, filename };
}

/**
 * Read a multipart body. `onPart` is called at the start of each part and returns where to send its bytes
 * (or null to skip the part). Throws MultipartError for a malformed body, and whatever a sink throws.
 */
export async function readMultipart(
  body: ReadableStream<Uint8Array>,
  boundary: string,
  onPart: (info: PartInfo) => PartSink | null | Promise<PartSink | null>,
): Promise<void> {
  const first = Buffer.from(`--${boundary}`);
  const delim = Buffer.from(`\r\n--${boundary}`);
  type State = "preamble" | "after-delimiter" | "headers" | "body" | "done";
  const box: { state: State } = { state: "preamble" };
  let buf: Buffer = Buffer.alloc(0);
  let sink: PartSink | null = null;
  const reader = body.getReader();

  const step = async (): Promise<boolean> => {
    switch (box.state) {
      case "preamble": {
        const i = buf.indexOf(first);
        if (i < 0) {
          buf = buf.subarray(Math.max(0, buf.length - first.length + 1));
          return false;
        }
        buf = buf.subarray(i + first.length);
        box.state = "after-delimiter";
        return true;
      }
      case "after-delimiter": {
        if (buf.length < 2) return false;
        if (buf[0] === 0x2d && buf[1] === 0x2d) {
          box.state = "done";
          return false;
        }
        if (buf[0] === 0x0d && buf[1] === 0x0a) {
          buf = buf.subarray(2);
          box.state = "headers";
          return true;
        }
        throw new MultipartError("malformed multipart boundary");
      }
      case "headers": {
        const i = buf.indexOf("\r\n\r\n");
        if (i < 0) {
          if (buf.length > MAX_HEADER_BYTES) throw new MultipartError("multipart part headers too long");
          return false;
        }
        if (i > MAX_HEADER_BYTES) throw new MultipartError("multipart part headers too long");
        const info = parseHeaders(buf.subarray(0, i).toString("utf8"));
        buf = buf.subarray(i + 4);
        sink = await onPart(info);
        box.state = "body";
        return true;
      }
      case "body": {
        const i = buf.indexOf(delim);
        if (i >= 0) {
          if (sink && i > 0) await sink.write(buf.subarray(0, i));
          if (sink) await sink.end();
          sink = null;
          buf = buf.subarray(i + delim.length);
          box.state = "after-delimiter";
          return true;
        }
        const safe = buf.length - (delim.length - 1);
        if (safe > 0) {
          if (sink) await sink.write(buf.subarray(0, safe));
          buf = buf.subarray(safe);
        }
        return false;
      }
      case "done":
        return false;
    }
  };

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    // The kept tail is tiny, so this copy is one chunk (a few dozen KB), not the whole upload.
    buf = buf.length === 0 ? Buffer.from(value.buffer, value.byteOffset, value.byteLength) : Buffer.concat([buf, value]);
    while (await step()) {
      /* keep stepping until the buffer needs more bytes */
    }
    if (box.state === "done") {
      await reader.cancel().catch(() => undefined);
      return;
    }
  }
  while (await step()) {
    /* drain */
  }
  if (box.state !== "done") throw new MultipartError("the upload ended early");
}
