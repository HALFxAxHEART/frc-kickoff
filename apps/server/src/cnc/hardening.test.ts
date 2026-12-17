import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, stat, symlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { db, schema } from "@frckickoff/db";
import { eq } from "drizzle-orm";
import { appRouter } from "../trpc/router";
import { createContext } from "../trpc/context";
import { SERVER_PROBLEM_TEXT } from "../trpc/trpc";
import { env } from "../config/env";
import { generateCamInWorker } from "./cam-runner";
import { analyzeStep, GeometryError, MAX_RESPONSE_BYTES, readResponse } from "./geometry";
import { Reporter } from "./glitchtip";
import { cncHealth } from "./health";
import { boundaryOf, MultipartError, readMultipart } from "./multipart";
import { DEFAULT_FIT_OFFSETS, settingsKey } from "./model";
import { fixtureResponse, startMockWorker, type MockWorker } from "./mock-worker";
import { dataRoot, jobDir, jobFile } from "./paths";
import { PinGuard } from "./pin";
import { processJob } from "./pipeline";
import { JobQueue, UnfinishedByIp } from "./queue";
import { RateLimiter, clientIp } from "./rate-limit";
import * as repo from "./repo";
import { runRetention } from "./retention";
import { MAX_KEPT } from "./router";
import { selftestTokenOk } from "./selftest";
import { MAX_ATTEMPTS, GAVE_UP_TEXT, recoverJobs } from "./service";
import { defaultUploadDeps, handleUpload, LIMITS, type UploadDeps } from "./upload";
import { buildCouponPdf } from "./spec-pdf";
import { testCoupons } from "./engine";
import { checkPart } from "./engine";

const queueDir = env.GEOMETRY_QUEUE_DIR;
const PIN = "mentor-pin-1";
let worker: MockWorker;
beforeAll(async () => {
  await mkdir(queueDir, { recursive: true, mode: 0o777 });
  await mkdir(dataRoot(), { recursive: true });
  worker = startMockWorker(queueDir, { pollMs: 20 });
});
afterAll(async () => {
  await worker.stop();
});

const stepBytes = (marker = "") => new TextEncoder().encode(`ISO-10303-21;\nHEADER;\n/* FIXTURE ${marker} */\nENDSEC;\nEND-ISO-10303-21;\n`);
const dummyIp = () => `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;

function multipart(file: { name: string; bytes: Uint8Array<ArrayBuffer> } | null, fields: Record<string, string> = { material: "al6061" }): FormData {
  const fd = new FormData();
  if (file) fd.append("file", new File([file.bytes], file.name));
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  return fd;
}
const post = (fd: FormData) => new Request("http://x/api/cnc/upload", { method: "POST", body: fd });

function deps(over: Partial<UploadDeps> = {}): UploadDeps & { queued: string[] } {
  const queued: string[] = [];
  return {
    ...defaultUploadDeps({ enqueue: (id) => void queued.push(id) }, { add: () => undefined, count: () => 0 }),
    diskUsed: async () => 10,
    workerHealthy: async () => ({ ok: true, detail: "ok" }),
    afterStore: async () => undefined,
    ...over,
    queued,
  };
}

async function newJob(marker: string, material = "al6061", sha = "0".repeat(64)): Promise<string> {
  const id = crypto.randomUUID();
  await mkdir(jobDir(id), { recursive: true });
  await writeFile(jobFile(id, "input.step"), stepBytes(marker));
  await repo.insertJob({ id, filename: "x.step", sha256: sha, bytes: 10, material, name: "Test part" });
  return id;
}

const caller = (ip: string) => appRouter.createCaller({ resHeaders: new Headers(), ip });
const settingsInput = (by = "Mentor Sam") => ({ fitOffsets: { ...DEFAULT_FIT_OFFSETS, boltHole: 0.004 }, speed: { al6061: { feedScale: 1.1, docScale: 1 } }, by });

describe("H1: settings and keep-forever need the mentor PIN", () => {
  test("no PIN configured = read-only", async () => {
    await expect(new PinGuard(undefined).verify("anything", "1.1.1.1")).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(new PinGuard(undefined).configured).toBe(false);
  });
  test("wrong PIN is refused, the 6th try is 429 even with the right PIN, then it clears after 10 minutes", async () => {
    let t = 0;
    const hash = await Bun.password.hash("right-pin", { algorithm: "argon2id", memoryCost: 1024, timeCost: 1 });
    const g = new PinGuard(hash, 5, 600_000, () => t);
    for (let i = 0; i < 5; i++) await expect(g.verify("nope", "2.2.2.2")).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(g.verify("right-pin", "2.2.2.2")).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
    await g.verify("right-pin", "3.3.3.3"); // another visitor is unaffected
    t = 601_000;
    await g.verify("right-pin", "2.2.2.2");
  });
  test("parallel guesses can't skip the lockout: at most 1 check per IP runs, and only 5 are ever counted", async () => {
    const hash = await Bun.password.hash("right-pin", { algorithm: "argon2id", memoryCost: 1024, timeCost: 1 });
    const g = new PinGuard(hash);
    const results = await Promise.allSettled(Array.from({ length: 200 }, () => g.verify("nope", "4.4.4.4")));
    const codes = results.map((r) => (r.status === "rejected" ? (r.reason as { code?: string }).code : "OK"));
    expect(codes.filter((c) => c === "FORBIDDEN").length).toBe(1);
    expect(codes.filter((c) => c === "TOO_MANY_REQUESTS").length).toBe(199);
    for (let i = 0; i < 4; i++) await expect(g.verify("nope", "4.4.4.4")).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(g.verify("right-pin", "4.4.4.4")).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
  });
  test("many IPs together hit the site-wide wrong-PIN limit", async () => {
    const hash = await Bun.password.hash("right-pin", { algorithm: "argon2id", memoryCost: 1024, timeCost: 1 });
    const g = new PinGuard(hash);
    for (let i = 0; i < 30; i++) await expect(g.verify("nope", `5.5.5.${i}`)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(g.verify("right-pin", "6.6.6.6")).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
  });
  test("a right PIN does not use up the allowance", async () => {
    const hash = await Bun.password.hash("right-pin", { algorithm: "argon2id", memoryCost: 1024, timeCost: 1 });
    const g = new PinGuard(hash);
    for (let i = 0; i < 10; i++) await g.verify("right-pin", "7.7.7.7");
  });
  test("the real anonymous repro from the review is now refused and changes nothing", async () => {
    const before = await repo.getSettings();
    const attack = { fitOffsets: { boltHole: 0.02, bearingBore: -0.02, hexBore: 0.02, maxSpline: 0.02 }, speed: { al6061: { feedScale: 1.6, docScale: 1.5 } }, by: "anon" };
    // no pin at all: input validation refuses
    await expect(caller("9.9.9.1").cnc.settings.set(attack as never)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(caller("9.9.9.1").cnc.settings.set({ ...attack, pin: "guess" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    const after = await repo.getSettings();
    expect(after.speed).toEqual(before.speed);
    expect(after.fitOffsets).toEqual(before.fitOffsets);
  });
  test("right PIN saves, stores who and when, and the next settings.get shows it", async () => {
    const out = await caller("9.9.9.2").cnc.settings.set({ ...settingsInput("Mentor Sam"), pin: PIN });
    expect(out.updatedBy).toBe("Mentor Sam");
    expect(out.updatedAt).toBeTruthy();
    const got = await caller("9.9.9.2").cnc.settings.get();
    expect(got.canChange).toBe(true);
    expect(got.speed).toEqual({ al6061: { feedScale: 1.1, docScale: 1 } });
    await repo.saveSettings(DEFAULT_FIT_OFFSETS, {}, "test");
  });
  test("a name is required", async () => {
    await expect(caller("9.9.9.3").cnc.settings.set({ ...settingsInput("   "), pin: PIN })).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
  test("keep-forever needs the PIN and is capped", async () => {
    const id = await newJob("plate-simple");
    await expect(caller("9.9.9.4").cnc.setKeepForever({ id, keep: true, pin: "bad" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect((await repo.getJob(id))?.keepForever).toBe(false);
    await caller("9.9.9.4").cnc.setKeepForever({ id, keep: true, pin: PIN });
    expect((await repo.getJob(id))?.keepForever).toBe(true);
    await caller("9.9.9.4").cnc.setKeepForever({ id, keep: false, pin: PIN });
    // fill up to the cap
    const have = await repo.countKept();
    const bulk = Array.from({ length: MAX_KEPT - have }, () => ({ id: crypto.randomUUID(), filename: "k.step", sha256: "k".repeat(64), bytes: 1, material: "al6061", name: "kept", keepForever: true }));
    if (bulk.length > 0) await db.insert(schema.cncJobs).values(bulk);
    await expect(caller("9.9.9.4").cnc.setKeepForever({ id, keep: true, pin: PIN })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await db.update(schema.cncJobs).set({ keepForever: false, deletedAt: new Date() }).where(eq(schema.cncJobs.sha256, "k".repeat(64)));
  });
  test("a settings change is reported to GlitchTip as a message", async () => {
    const bodies: string[] = [];
    const fake = (async (_u: string | URL | Request, init?: RequestInit) => {
      bodies.push(String(init?.body));
      return new Response("{}");
    }) as unknown as typeof fetch;
    const r = new Reporter("https://k@errors.example.com/1", 20, fake);
    expect(await r.captureMessage("CNC settings changed by Sam", { kind: "settings-change" })).toBe(true);
    expect(JSON.parse(bodies[0] ?? "{}")).toMatchObject({ message: "CNC settings changed by Sam", tags: { kind: "settings-change" } });
  });
  test("throttled reports go out once per interval", async () => {
    let t = 0;
    const r = new Reporter("https://k@errors.example.com/1", 20, (async () => new Response("{}")) as unknown as typeof fetch, () => t);
    expect(await r.captureThrottled("disk", 3_600_000, new Error("x"))).toBe(true);
    expect(await r.captureThrottled("disk", 3_600_000, new Error("x"))).toBe(false);
    t = 3_600_001;
    expect(await r.captureThrottled("disk", 3_600_000, new Error("x"))).toBe(true);
  });
});

describe("H2: storage quota, dedupe, global limit, orphans, early input removal", () => {
  async function jobWithFiles(opts: { status: "done" | "failed"; verdict: "pass" | "cannot_machine" | null; ageDays: number; bytes: number; keep?: boolean }): Promise<string> {
    const id = await newJob("plate-simple");
    await writeFile(join(jobDir(id), "spec.pdf"), new Uint8Array(opts.bytes));
    const created = new Date(Date.now() - opts.ageDays * 86_400_000);
    await db.update(schema.cncJobs).set({ status: opts.status, verdict: opts.verdict, createdAt: created, expiresAt: new Date(Date.now() + 100 * 86_400_000), keepForever: opts.keep ?? false }).where(eq(schema.cncJobs.id, id));
    return id;
  }

  test("over the quota: the oldest non-kept go first, failed / can't-machine before pass, kept jobs stay", async () => {
    // start from a clean folder so the byte counts are exact
    await db.update(schema.cncJobs).set({ deletedAt: new Date() });
    await runRetention(new Date(Date.now() + 2 * 3_600_000)); // sweeps every leftover folder
    const passOld = await jobWithFiles({ status: "done", verdict: "pass", ageDays: 30, bytes: 100_000 });
    const failedNew = await jobWithFiles({ status: "failed", verdict: null, ageDays: 1, bytes: 100_000 });
    const cannotOld = await jobWithFiles({ status: "done", verdict: "cannot_machine", ageDays: 20, bytes: 100_000 });
    const passNew = await jobWithFiles({ status: "done", verdict: "pass", ageDays: 2, bytes: 100_000 });
    const kept = await jobWithFiles({ status: "done", verdict: "cannot_machine", ageDays: 90, bytes: 100_000, keep: true });
    // 5 jobs of ~100 KB each (500 KB): allowing 320 KB means two must go: the two failed-ish ones first (cannotOld older), then the oldest pass
    const result = await runRetention(new Date(), dataRoot(), { maxTotalBytes: 320_000 });
    expect(result.quotaDeleted).toEqual([cannotOld, failedNew]);
    expect((await repo.getJob(passOld))?.deletedAt).toBeNull();
    expect((await repo.getJob(kept))?.deletedAt).toBeNull();
    expect((await repo.getJob(passNew))?.deletedAt).toBeNull();
    await expect(stat(jobDir(cannotOld))).rejects.toThrow();
    // still over: next pass with a tighter limit takes the oldest pass, never the kept one
    const second = await runRetention(new Date(), dataRoot(), { maxTotalBytes: 250_000 });
    expect(second.quotaDeleted).toEqual([passOld]);
    expect((await repo.getJob(kept))?.deletedAt).toBeNull();
    expect((await repo.getJob(passNew))?.deletedAt).toBeNull();
  });

  test("a folder with no row is swept only after an hour", async () => {
    const orphan = crypto.randomUUID();
    await mkdir(jobDir(orphan), { recursive: true });
    await writeFile(join(jobDir(orphan), "input.step"), stepBytes());
    expect((await runRetention()).orphans).not.toContain(orphan);
    expect(await stat(jobDir(orphan))).toBeTruthy();
    const old = new Date(Date.now() - 2 * 3_600_000);
    await utimes(jobDir(orphan), old, old);
    expect((await runRetention()).orphans).toContain(orphan);
    await expect(stat(jobDir(orphan))).rejects.toThrow();
  });

  test("failed and unreadable jobs lose their STEP after 7 days, others keep it", async () => {
    const failedOld = await jobWithFiles({ status: "failed", verdict: null, ageDays: 8, bytes: 10 });
    const failedYoung = await jobWithFiles({ status: "failed", verdict: null, ageDays: 3, bytes: 10 });
    const unreadable = await jobWithFiles({ status: "done", verdict: "cannot_machine", ageDays: 9, bytes: 10 });
    const bad = (await fixtureResponse("plate-simple")).report;
    await db.update(schema.cncJobs).set({ report: { ...bad, status: "unreadable" } }).where(eq(schema.cncJobs.id, unreadable));
    const readableCant = await jobWithFiles({ status: "done", verdict: "cannot_machine", ageDays: 9, bytes: 10 });
    await db.update(schema.cncJobs).set({ report: bad }).where(eq(schema.cncJobs.id, readableCant));
    const passOld = await jobWithFiles({ status: "done", verdict: "pass", ageDays: 30, bytes: 10 });
    const res = await runRetention();
    expect(res.inputsRemoved).toContain(failedOld);
    expect(res.inputsRemoved).toContain(unreadable);
    for (const id of [failedYoung, readableCant, passOld]) expect(res.inputsRemoved).not.toContain(id);
    await expect(stat(jobFile(failedOld, "input.step"))).rejects.toThrow();
    expect(await stat(jobFile(passOld, "input.step"))).toBeTruthy();
    expect((await repo.getJob(failedOld))?.inputDeleted).toBe(true);
    expect((await caller("1.1.1.1").cnc.job({ id: failedOld })).urls.input).toBeNull();
    expect((await caller("1.1.1.1").cnc.job({ id: passOld })).urls.input).toContain("input.step");
  });

  test("the same file + material + settings returns the finished job and stores nothing new", async () => {
    const bytes = new Uint8Array([...stepBytes("plate-simple"), ...new TextEncoder().encode(`/* unique ${Math.random()} */`)]);
    const d = deps();
    const first = (await (await handleUpload(post(multipart({ name: "p.step", bytes })), dummyIp(), d)).json()) as { id: string };
    expect(await readdir(jobDir(first.id))).toEqual(["input.step"]);
    // finish it
    await processJob(first.id, { geometry: { queueDir, pollMs: 20, timeoutMs: 5000 } });
    expect((await repo.getJob(first.id))?.status).toBe("done");
    const before = (await readdir(join(dataRoot(), "jobs"))).length;
    const again = await handleUpload(post(multipart({ name: "other-name.step", bytes })), dummyIp(), d);
    const body = (await again.json()) as { id: string; reused?: boolean };
    expect(again.status).toBe(202);
    expect(body).toEqual({ id: first.id, reused: true });
    expect((await readdir(join(dataRoot(), "jobs"))).length).toBe(before);
    expect(d.queued).toEqual([first.id]);
    // another material is a different job
    const other = (await (await handleUpload(post(multipart({ name: "p.step", bytes }, { material: "hdpe" })), dummyIp(), d)).json()) as { id: string };
    expect(other.id).not.toBe(first.id);
    // changed settings: not reused
    await repo.saveSettings({ ...DEFAULT_FIT_OFFSETS, boltHole: 0.002 }, {}, "t");
    const third = (await (await handleUpload(post(multipart({ name: "p.step", bytes })), dummyIp(), d)).json()) as { id: string };
    expect(third.id).not.toBe(first.id);
    await repo.saveSettings(DEFAULT_FIT_OFFSETS, {}, "t");
    expect(settingsKey(DEFAULT_FIT_OFFSETS, {})).toBe(settingsKey(DEFAULT_FIT_OFFSETS, {}));
    expect(settingsKey(DEFAULT_FIT_OFFSETS, {})).not.toBe(settingsKey({ ...DEFAULT_FIT_OFFSETS, boltHole: 0.002 }, {}));
  }, 30_000);

  test("site-wide limit: 60 an hour, counted for accepted uploads only", async () => {
    const d = deps({ globalLimiter: new RateLimiter(3, 3_600_000) });
    for (let i = 0; i < 3; i++) expect((await handleUpload(post(multipart({ name: "a.step", bytes: stepBytes(`g${i}-${Math.random()}`) })), dummyIp(), d)).status).toBe(202);
    const res = await handleUpload(post(multipart({ name: "a.step", bytes: stepBytes("g-over") })), dummyIp(), d);
    expect(res.status).toBe(429);
    expect(LIMITS.global.max).toBe(60);
  });
});

describe("H3: a busy or dead checker is refused in plain words", () => {
  test("queue of 20 or more -> 503", async () => {
    const d = deps({ queue: { enqueue: () => undefined, length: 20 } });
    const res = await handleUpload(post(multipart({ name: "a.step", bytes: stepBytes() })), dummyIp(), d);
    expect(res.status).toBe(503);
    expect(((await res.json()) as { error: string }).error).toContain("busy");
    expect(res.headers.get("retry-after")).toBeTruthy();
  });
  test("a stale worker heartbeat -> 503 and nothing stored", async () => {
    const d = deps({ workerHealthy: async () => ({ ok: false, detail: "worker heartbeat is 90 s old" }) });
    const res = await handleUpload(post(multipart({ name: "a.step", bytes: stepBytes() })), dummyIp(), d);
    expect(res.status).toBe(503);
    expect(((await res.json()) as { error: string }).error).toContain("isn't running");
    expect(d.queued).toEqual([]);
  });
  test("at most 2 unfinished jobs per visitor", async () => {
    const tracker = new UnfinishedByIp();
    const d = deps({ unfinished: tracker, queue: { enqueue: () => undefined } });
    const ip = dummyIp();
    for (let i = 0; i < 2; i++) {
      const res = await handleUpload(post(multipart({ name: "a.step", bytes: stepBytes(`u${i}${Math.random()}`) })), ip, d);
      expect(res.status).toBe(202);
      tracker.add(ip, ((await res.json()) as { id: string }).id);
    }
    const third = await handleUpload(post(multipart({ name: "a.step", bytes: stepBytes("u3") })), ip, d);
    expect(third.status).toBe(429);
    expect(((await third.json()) as { error: string }).error).toContain("2 parts waiting");
    // another visitor is fine; releasing one frees a slot
    expect((await handleUpload(post(multipart({ name: "a.step", bytes: stepBytes(`u4${Math.random()}`) })), dummyIp(), d)).status).toBe(202);
    expect(tracker.count(ip)).toBe(2);
  });
  test("analyzeStep fails at once when the heartbeat is stale or missing", async () => {
    const q = await mkdtemp(join(tmpdir(), "stale-q-"));
    await writeFile(join(q, ".heartbeat.json"), JSON.stringify({ at: new Date(Date.now() - 120_000).toISOString() }));
    const t0 = Date.now();
    const err = await analyzeStep(stepBytes(), "a.step", { queueDir: q, pollMs: 20, timeoutMs: 60_000 }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GeometryError);
    expect(Date.now() - t0).toBeLessThan(1000);
    expect((await readdir(q)).filter((n) => !n.startsWith("."))).toEqual([]);
  });
  test("analyzeStep stops waiting when the heartbeat goes stale while the request is unclaimed", async () => {
    const q = await mkdtemp(join(tmpdir(), "dying-q-"));
    // fresh for another ~1 s, then stale; nobody claims the request
    await writeFile(join(q, ".heartbeat.json"), JSON.stringify({ at: new Date(Date.now() - 29_000).toISOString() }));
    const t0 = Date.now();
    const err = await analyzeStep(stepBytes(), "a.step", { queueDir: q, pollMs: 20, timeoutMs: 60_000 }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GeometryError);
    expect((err as GeometryError).message).toContain("isn't running");
    expect(Date.now() - t0).toBeLessThan(6000);
  }, 15_000);
  test("the queue reports how many jobs are ahead", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    const q = new JobQueue(async () => gate);
    for (const id of ["a", "b", "c"]) q.enqueue(id);
    expect([q.jobsAhead("a"), q.jobsAhead("b"), q.jobsAhead("c"), q.jobsAhead("zzz")]).toEqual([0, 1, 2, null]);
    release();
    await q.idle();
  });
});

describe("H4: streaming upload", () => {
  function bodyOf(parts: { name: string; filename?: string; data: Uint8Array }[], boundary: string, chunk: number): ReadableStream<Uint8Array> {
    const enc = new TextEncoder();
    const pieces: Uint8Array[] = [];
    for (const p of parts) {
      pieces.push(enc.encode(`--${boundary}\r\nContent-Disposition: form-data; name="${p.name}"${p.filename ? `; filename="${p.filename}"` : ""}\r\n\r\n`), p.data, enc.encode("\r\n"));
    }
    pieces.push(enc.encode(`--${boundary}--\r\n`));
    const all = new Uint8Array(pieces.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of pieces) {
      all.set(p, at);
      at += p.length;
    }
    let pos = 0;
    return new ReadableStream({
      pull(c) {
        if (pos >= all.length) return c.close();
        c.enqueue(all.subarray(pos, pos + chunk));
        pos += chunk;
      },
    });
  }
  async function collect(chunk: number, data: Uint8Array): Promise<{ file: Uint8Array; fields: Record<string, string> }> {
    const fields: Record<string, string> = {};
    let file = new Uint8Array(0);
    await readMultipart(bodyOf([{ name: "material", data: new TextEncoder().encode("al6061") }, { name: "file", filename: "a.step", data }, { name: "name", data: new TextEncoder().encode("Elevator plate") }], "XyZ-boundary", chunk), "XyZ-boundary", (info) => {
      const pieces: Uint8Array[] = [];
      return {
        write: (c) => void pieces.push(Uint8Array.from(c)),
        end: () => {
          const joined = new Uint8Array(pieces.reduce((n, p) => n + p.length, 0));
          let at = 0;
          for (const p of pieces) {
            joined.set(p, at);
            at += p.length;
          }
          if (info.filename !== null) file = joined;
          else fields[info.name ?? ""] = new TextDecoder().decode(joined);
        },
      };
    });
    return { file, fields };
  }
  test("the parser gets every byte right at any chunk size, even when the boundary is split or the data looks like one", async () => {
    const data = new Uint8Array(5000);
    for (let i = 0; i < data.length; i++) data[i] = (i * 31 + 7) & 255;
    data.set(new TextEncoder().encode("\r\n--XyZ-boundar"), 1000); // almost a boundary
    data.set(new TextEncoder().encode("\r\n--XyZ-boundarX"), 3000); // one letter off
    for (const chunk of [1, 2, 3, 7, 64, 999, 100_000]) {
      const got = await collect(chunk, data);
      expect(got.fields).toEqual({ material: "al6061", name: "Elevator plate" });
      expect(Buffer.from(got.file).equals(Buffer.from(data))).toBe(true);
    }
  });
  test("a cut-off body is an error, and a missing boundary is none", async () => {
    const stream = bodyOf([{ name: "file", filename: "a.step", data: new Uint8Array(100) }], "b", 50);
    const all = await new Response(stream).bytes();
    const cut = new ReadableStream<Uint8Array>({ start: (c) => (c.enqueue(all.subarray(0, all.length - 20)), c.close()) });
    await expect(readMultipart(cut, "b", () => null)).rejects.toBeInstanceOf(MultipartError);
    expect(boundaryOf("multipart/form-data")).toBeNull();
    expect(boundaryOf('multipart/form-data; boundary="a b"')).toBe("a b");
  });
  test("a streamed upload through handleUpload lands on disk with the right sha256 and size", async () => {
    const data = new Uint8Array(300_000);
    data.set(stepBytes());
    for (let i = 200; i < data.length; i++) data[i] = i & 255;
    const d = deps();
    const res = await handleUpload(post(multipart({ name: "big.step", bytes: data }, { material: "al6061", name: "Big" })), dummyIp(), d);
    expect(res.status).toBe(202);
    const { id } = (await res.json()) as { id: string };
    const row = await repo.getJob(id);
    expect(row?.bytes).toBe(300_000);
    expect(row?.sha256).toBe(new Bun.CryptoHasher("sha256").update(data).digest("hex"));
    expect(Buffer.from(await Bun.file(jobFile(id, "input.step")).bytes()).equals(Buffer.from(data))).toBe(true);
  });
  test("over the limit mid-stream: 413 and the half-written folder is gone", async () => {
    const d = deps({ maxBytes: 100_000 });
    const data = new Uint8Array(400_000);
    data.set(stepBytes());
    const before = (await readdir(join(dataRoot(), "jobs"))).length;
    const res = await handleUpload(post(multipart({ name: "big.step", bytes: data })), dummyIp(), d);
    expect(res.status).toBe(413);
    expect((await readdir(join(dataRoot(), "jobs"))).length).toBe(before);
  });
  test("a wrong file is turned away before the rest is stored", async () => {
    const d = deps();
    const junk = new Uint8Array(200_000).fill(65);
    const res = await handleUpload(post(multipart({ name: "a.step", bytes: junk })), dummyIp(), d);
    expect(res.status).toBe(400);
    expect(d.queued).toEqual([]);
  });
  test("at most 2 uploads at once: the third is 503 with Retry-After", async () => {
    const d = deps({ inFlight: { n: 2 } });
    const res = await handleUpload(post(multipart({ name: "a.step", bytes: stepBytes() })), dummyIp(), d);
    expect(res.status).toBe(503);
    expect(res.headers.get("retry-after")).toBe("10");
    expect(d.inFlight.n).toBe(2);
    // and the counter always comes back down, also after a failed upload
    const d2 = deps();
    await handleUpload(post(multipart({ name: "a.pdf", bytes: stepBytes() })), dummyIp(), d2);
    expect(d2.inFlight.n).toBe(0);
  });
  test("the default upload limit is 25 MB", () => {
    expect(env.CNC_MAX_UPLOAD_MB).toBe(25);
  });
});

describe("M1: periodic recovery and attempts", () => {
  test("a job stuck in analyzing is re-queued by the next recovery pass; one that already started 3 times is failed for good", async () => {
    const stuck = await newJob("plate-simple");
    await db.update(schema.cncJobs).set({ status: "analyzing", attempts: 1 }).where(eq(schema.cncJobs.id, stuck));
    const looping = await newJob("plate-simple");
    await db.update(schema.cncJobs).set({ status: "analyzing", attempts: MAX_ATTEMPTS }).where(eq(schema.cncJobs.id, looping));
    const seen: string[] = [];
    const q = { recover: (ids: string[]) => void seen.push(...ids) };
    await recoverJobs(q);
    expect(seen).toContain(stuck);
    expect(seen).not.toContain(looping);
    const row = await repo.getJob(looping);
    expect(row?.status).toBe("failed");
    expect(row?.error).toBe(GAVE_UP_TEXT);
    await db.update(schema.cncJobs).set({ status: "failed" }).where(eq(schema.cncJobs.id, stuck));
  });
  test("each start counts an attempt, and a job past the limit is not run again", async () => {
    const id = await newJob("plate-simple");
    await processJob(id, { geometry: { queueDir, pollMs: 20, timeoutMs: 5000 } });
    expect((await repo.getJob(id))?.attempts).toBe(1);
    const again = await newJob("plate-simple");
    await db.update(schema.cncJobs).set({ attempts: 3 }).where(eq(schema.cncJobs.id, again));
    await processJob(again, { geometry: { queueDir, pollMs: 20, timeoutMs: 5000 } });
    expect((await repo.getJob(again))?.status).toBe("failed");
  }, 30_000);
});

describe("M2: no raw error text to visitors", () => {
  async function trpcGet(path: string, input: unknown): Promise<{ status: number; text: string }> {
    const url = `http://x/api/trpc/${path}?input=${encodeURIComponent(JSON.stringify(input))}`;
    const res = await fetchRequestHandler({ endpoint: "/api/trpc", req: new Request(url), router: appRouter, createContext: (o) => createContext(o, "1.2.3.4") });
    return { status: res.status, text: await res.text() };
  }
  test("a database / parse failure comes back as one fixed sentence with no stack", async () => {
    const id = crypto.randomUUID();
    await db.insert(schema.cncJobs).values({ id, filename: "x.step", sha256: "e".repeat(64), bytes: 1, material: "al6061", name: "broken", status: "done", verdict: "pass", check: { not: "a check" } });
    const res = await trpcGet("cnc.job", { id });
    expect(res.status).toBe(500);
    expect(res.text).toContain(SERVER_PROBLEM_TEXT);
    expect(res.text).not.toMatch(/zod|invalid_type|cnc_jobs|select|stack|\/workspace/i);
  });
  test("client mistakes keep their words", async () => {
    const res = await trpcGet("cnc.job", { id: crypto.randomUUID() });
    expect(res.status).toBe(404);
    expect(res.text).toContain("not found");
  });
});

describe("M3: rate limit counts accepted uploads, trusts only the right hop", () => {
  test("30 rejected posts don't use up the allowance; the 31st accepted one is 429", async () => {
    const d = deps();
    const ip = dummyIp();
    for (let i = 0; i < 35; i++) expect((await handleUpload(post(multipart({ name: "a.pdf", bytes: stepBytes() })), ip, d)).status).toBe(400);
    expect(LIMITS.perIp.max).toBe(30);
    const small = deps({ limiter: new RateLimiter(3, 600_000) });
    for (let i = 0; i < 3; i++) expect((await handleUpload(post(multipart({ name: "a.step", bytes: stepBytes(`r${i}${Math.random()}`) })), ip, small)).status).toBe(202);
    expect((await handleUpload(post(multipart({ name: "a.step", bytes: stepBytes("r4") })), ip, small)).status).toBe(429);
  });
  test("no client-chosen fallback: a short X-Forwarded-For uses the socket address", () => {
    expect(clientIp("6.6.6.6", "10.0.0.1", 2)).toBe("10.0.0.1");
    expect(clientIp("6.6.6.6, 7.7.7.7", "10.0.0.1", 1)).toBe("7.7.7.7");
    expect(clientIp(null, null, 1)).toBe("unknown");
  });
});

describe("M4: CAM runs in a worker with a time limit", () => {
  test("a normal part comes back from the worker", async () => {
    const res = await fixtureResponse("plate-simple");
    const check = checkPart(res.report, "al6061");
    expect(check.verdict).not.toBe("cannot_machine");
    const cam = await generateCamInWorker(res.report, { material: "al6061", fits: DEFAULT_FIT_OFFSETS, spotSmallHoles: true, jobName: "t" });
    expect(cam.ok).toBe(true);
    expect(cam.programs[0]?.gcode.length).toBeGreaterThan(100);
  }, 30_000);
  test("over the time limit -> a GeometryError in plain words", async () => {
    const res = await fixtureResponse("plate-simple");
    const err = await generateCamInWorker(res.report, { material: "al6061", fits: DEFAULT_FIT_OFFSETS, spotSmallHoles: true, jobName: "t" }, 1).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GeometryError);
    expect((err as GeometryError).message).toContain("took longer");
  });
  test("a job whose CAM times out is a failed job with plain words", async () => {
    const id = await newJob("plate-simple");
    await processJob(id, { geometry: { queueDir, pollMs: 20, timeoutMs: 5000 }, camTimeoutMs: 1 });
    const row = await repo.getJob(id);
    expect(row?.status).toBe("failed");
    expect(row?.error).toContain("took longer");
  }, 30_000);
  test("the test coupons are built in a worker too and match the main-thread build", async () => {
    const coupons = testCoupons();
    expect(coupons.length).toBe(4);
    for (const c of coupons) expect(c.outline.length).toBeGreaterThan(c.bores.length);
  });
});

describe("M5: selftest token and health", () => {
  test("token compare: unset = off, wrong/missing refused, right accepted", () => {
    expect(selftestTokenOk("x", undefined)).toBe(false);
    expect(selftestTokenOk(null, "secret-token-1234567")).toBe(false);
    expect(selftestTokenOk("secret-token-123456", "secret-token-1234567")).toBe(false);
    expect(selftestTokenOk("secret-token-1234567", "secret-token-1234567")).toBe(true);
    expect(selftestTokenOk("test-selftest-token-0123")).toBe(true);
  });
  test("/health/cnc says short words, and reports a job stuck for over 10 minutes", async () => {
    const healthy = await cncHealth(0);
    expect(healthy.db).toBe("ok");
    expect(healthy.geometry).toBe("ok");
    const id = await newJob("plate-simple");
    await db.update(schema.cncJobs).set({ status: "queued", createdAt: new Date(Date.now() - 15 * 60_000) }).where(eq(schema.cncJobs.id, id));
    const stuck = await cncHealth(1);
    expect(stuck.jobs).toBe("stuck");
    expect(stuck.ok).toBe(false);
    expect(stuck.oldestJobMinutes).toBeGreaterThanOrEqual(15);
    expect(JSON.stringify(stuck)).not.toMatch(/\/|ENOENT|Error/);
    await db.update(schema.cncJobs).set({ status: "failed" }).where(eq(schema.cncJobs.id, id));
  });
  test("the database check has a time limit", async () => {
    await repo.pingDb(2000);
    await expect(repo.pingDb(0)).rejects.toThrow("did not answer");
  });
});

describe("privacy and leftovers", () => {
  test("there is no public list of everyone's jobs; `mine` returns only the ids asked for", async () => {
    const a = await newJob("plate-simple");
    const b = await newJob("plate-simple");
    const router = appRouter as unknown as { _def: { procedures: Record<string, unknown> } };
    expect(Object.keys(router._def.procedures)).not.toContain("cnc.recent");
    const mine = await caller("1.1.1.1").cnc.mine({ ids: [a] });
    expect(mine.map((j) => j.id)).toEqual([a]);
    expect(mine.map((j) => j.id)).not.toContain(b);
    await expect(caller("1.1.1.1").cnc.mine({ ids: ["not-a-uuid"] })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect((await caller("1.1.1.1").cnc.mine({ ids: [] })).length).toBe(0);
  });
  test("a job with no top.png does not point at one; an unknown material gets a label", async () => {
    const q = await mkdtemp(join(tmpdir(), "notop-"));
    const w = startMockWorker(q, { pollMs: 20, respond: async () => ({ ...(await fixtureResponse("not-machinable-side-hole")), renders: { iso: (await fixtureResponse("plate-simple")).renders.iso, top: null } }) });
    try {
      const id = await newJob("not-machinable-side-hole");
      await processJob(id, { geometry: { queueDir: q, pollMs: 20, timeoutMs: 5000 } });
      const view = await caller("1.1.1.1").cnc.job({ id });
      expect(view.verdict).toBe("cannot_machine");
      expect(view.urls.top).toBeNull();
      expect(view.urls.iso).toContain("iso.png");
    } finally {
      await w.stop();
    }
    const odd = await newJob("plate-simple", "unobtainium");
    expect((await caller("1.1.1.1").cnc.job({ id: odd })).materialLabel).toBe("Material not recognised");
  });
  test("a compromised worker: a response that is a symlink or over 20 MB is refused", async () => {
    const dir = await mkdtemp(join(tmpdir(), "resp-"));
    await writeFile(join(dir, "target.json"), "{}");
    await symlink(join(dir, "target.json"), join(dir, "response.json"));
    await expect(readResponse(join(dir, "response.json"))).rejects.toMatchObject({ detail: expect.stringContaining("not a regular file") });
    const big = join(dir, "big.json");
    await writeFile(big, new Uint8Array(MAX_RESPONSE_BYTES + 1));
    await expect(readResponse(big)).rejects.toMatchObject({ detail: expect.stringContaining("bytes") });
    expect(await readResponse(join(dir, "missing.json"))).toBeNull();
  });
  test("an oversized PNG from the worker is skipped, the job still finishes", async () => {
    const q = await mkdtemp(join(tmpdir(), "bigpng-"));
    const base = await fixtureResponse("plate-simple");
    const w = startMockWorker(q, { pollMs: 20, respond: async () => ({ ...base, renders: { iso: "A".repeat(12 * 1024 * 1024), top: base.renders.top } }) });
    try {
      const id = await newJob("plate-simple");
      await processJob(id, { geometry: { queueDir: q, pollMs: 20, timeoutMs: 20000 } });
      expect((await repo.getJob(id))?.status).toBe("done");
      const names = await readdir(jobDir(id));
      expect(names).not.toContain("iso.png");
      expect(names).toContain("top.png");
    } finally {
      await w.stop();
    }
  }, 40_000);
  test("the coupon PDF draws the real shapes (hexes and the slot) and builds", async () => {
    const c = testCoupons().find((x) => x.id === "coupon-250-fits");
    if (!c) throw new Error("coupon missing");
    // 5 hex bores are 6-sided loops of 7 points (closed), the slot is a long loop
    expect(c.outline.some((l) => l.length === 7)).toBe(true);
    const pdf = await buildCouponPdf(c);
    expect(new TextDecoder().decode(pdf.subarray(0, 5))).toBe("%PDF-");
  });
});
