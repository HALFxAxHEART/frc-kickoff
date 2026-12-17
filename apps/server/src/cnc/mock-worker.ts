/**
 * DEV/TEST ONLY: a stand-in for the Python geometry worker. It speaks the same file-queue protocol
 * (see geometry.ts) but answers from the fixture reports in packages/shared/src/cnc/fixtures instead
 * of reading the STEP. Which fixture: a `FIXTURE <name>` marker inside the file; none = plate-simple.
 */
import { readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { analyzeResponseSchema, reportSchema, type AnalyzeResponse } from "@frckickoff/shared";

const FIXTURES = new URL("../../../../packages/shared/src/cnc/fixtures/", import.meta.url).pathname;

function crc32(buf: Uint8Array): number {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(new TextEncoder().encode(type), 4);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/** A small valid RGB PNG (a gradient with a border) so renders have something to show. */
export function makePng(w: number, h: number, label: number): Uint8Array {
  const raw = new Uint8Array((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const i = y * (w * 3 + 1) + 1 + x * 3;
      const edge = x < 3 || y < 3 || x >= w - 3 || y >= h - 3;
      raw[i] = edge ? 200 : 40 + ((x * 90) / w) * (label === 0 ? 1 : 0.4);
      raw[i + 1] = edge ? 200 : 60 + (y * 90) / h;
      raw[i + 2] = edge ? 200 : 110;
    }
  }
  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, w);
  v.setUint32(4, h);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", new Uint8Array())];
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export async function fixtureResponse(name: string): Promise<AnalyzeResponse> {
  const report = reportSchema.parse(JSON.parse(await readFile(join(FIXTURES, `${name}.json`), "utf8")));
  const ok = report.status === "ok";
  return analyzeResponseSchema.parse({
    report,
    renders: {
      iso: ok ? Buffer.from(makePng(480, 360, 0)).toString("base64") : null,
      top: ok ? Buffer.from(makePng(480, 360, 1)).toString("base64") : null,
    },
  });
}

export function fixtureNameFor(input: Uint8Array): string {
  const text = new TextDecoder("latin1").decode(input.subarray(0, 4096));
  const m = /FIXTURE ([a-z0-9-]+)/.exec(text);
  return m?.[1] ?? "plate-simple";
}

export interface MockWorker {
  stop(): Promise<void>;
}

/** Poll `dir` for requests; write a heartbeat; answer each with `respond`. Stops on stop(). */
export function startMockWorker(
  dir: string,
  opts: { pollMs?: number; respond?: (input: Uint8Array) => Promise<AnalyzeResponse | null>; heartbeat?: boolean } = {},
): MockWorker {
  const pollMs = opts.pollMs ?? 50;
  const respond = opts.respond ?? (async (input) => fixtureResponse(fixtureNameFor(input)));
  let stopped = false;
  let current: Promise<void> = Promise.resolve();

  const beat = async () => {
    if (opts.heartbeat === false) return;
    const body = JSON.stringify({ at: new Date().toISOString(), analyzerVersion: "mock-worker", busy: false, queued: 0 });
    await writeFile(join(dir, ".heartbeat.json.tmp"), body);
    await rename(join(dir, ".heartbeat.json.tmp"), join(dir, ".heartbeat.json"));
  };

  const loop = async () => {
    let lastBeat = 0;
    while (!stopped) {
      try {
        if (Date.now() - lastBeat > 2000) {
          await beat();
          lastBeat = Date.now();
        }
        const entries = await readdir(dir, { withFileTypes: true });
        for (const e of entries) {
          if (!e.isDirectory() || !/^[0-9a-f-]{36}$/.test(e.name)) continue;
          const req = join(dir, e.name, "request.json");
          const claimed = join(dir, e.name, "processing.json");
          try {
            await rename(req, claimed);
          } catch {
            continue; // not a request yet, or already claimed
          }
          const input = new Uint8Array(await readFile(join(dir, e.name, "input.step")));
          const res = await respond(input);
          if (res) {
            await writeFile(join(dir, e.name, "response.json.tmp"), JSON.stringify(res));
            await rename(join(dir, e.name, "response.json.tmp"), join(dir, e.name, "response.json"));
          }
          await rm(join(dir, e.name, "input.step"), { force: true });
          await rm(claimed, { force: true });
        }
      } catch (err) {
        // The folder can vanish between listing and reading (the server deletes finished requests): keep going.
        if (!(err instanceof Error && "code" in err && err.code === "ENOENT")) console.error("mock worker:", err);
      }
      await Bun.sleep(pollMs);
    }
  };
  current = loop();
  return {
    async stop() {
      stopped = true;
      await current;
    },
  };
}
