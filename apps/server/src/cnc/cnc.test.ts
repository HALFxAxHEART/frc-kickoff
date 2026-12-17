import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
setDefaultTimeout(60_000);
import { mkdir, mkdtemp, readFile, readdir, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { db, schema } from "@frckickoff/db";
import { eq } from "drizzle-orm";
import { analyzeStep, geometryHealthy, GeometryError } from "./geometry";
import { fixtureResponse, startMockWorker, type MockWorker } from "./mock-worker";
import { dataRoot, isJobId, jobDir, jobFile, sanitizeDisplay, sanitizeJobName } from "./paths";
import { defaultUploadDeps, handleUpload, looksLikeStep, type UploadDeps } from "./upload";
import { RateLimiter, clientIp } from "./rate-limit";
import { JobQueue } from "./queue";
import { processJob, verdictOf } from "./pipeline";
import { feedRow } from "./feeds";
import { DEFAULT_FIT_OFFSETS, speedSchema } from "./model";
import { recoverJobs } from "./service";
import { runRetention } from "./retention";
import { expiryFor } from "./retention-policy";
import { compare, runSelftest, type BuildExpected, type Expected } from "./selftest";
import { installFakeGenerators, restoreGenerators } from "./test-generators";
import { handleJobFile } from "./files";
import { Reporter, parseDsn } from "./glitchtip";
import { buildSpecPdf } from "./spec-pdf";
import * as repo from "./repo";
import { env } from "../config/env";

const queueDir = env.GEOMETRY_QUEUE_DIR;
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

function multipart(file: { name: string; bytes: Uint8Array<ArrayBuffer> } | null, fields: Record<string, string> = { material: "al6061" }): FormData {
  const fd = new FormData();
  if (file) fd.append("file", new File([file.bytes], file.name));
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  return fd;
}

function deps(over: Partial<UploadDeps> = {}): UploadDeps & { queued: string[] } {
  const queued: string[] = [];
  return { ...defaultUploadDeps({ enqueue: (id) => void queued.push(id) }, { add: () => undefined, count: () => 0 }), diskUsed: async () => 10, afterStore: async () => undefined, ...over, queued };
}

function post(fd: FormData, headers: Record<string, string> = {}): Request {
  return new Request("http://x/api/cnc/upload", { method: "POST", body: fd, headers });
}

async function newJob(marker: string, material = "al6061"): Promise<string> {
  const id = crypto.randomUUID();
  await mkdir(jobDir(id), { recursive: true });
  await writeFile(jobFile(id, "input.step"), stepBytes(marker));
  await repo.insertJob({ id, filename: "x.step", sha256: "0".repeat(64), bytes: 10, material, name: "Test part" });
  return id;
}

describe("path safety", () => {
  test("only uuids are job ids", () => {
    expect(isJobId(crypto.randomUUID())).toBe(true);
    for (const bad of ["../etc", "..", "a", "", crypto.randomUUID() + "/..", "00000000-0000-0000-0000-00000000000g"]) {
      expect(isJobId(bad)).toBe(false);
      expect(() => jobDir(bad)).toThrow();
    }
  });
  test("file names are an allow-list", () => {
    const id = crypto.randomUUID();
    for (const bad of ["../../x", "a/b.ngc", "x.ngc.sh", ".ngc", "..ngc", "evil.sh", "input.step/..", "/etc/passwd"]) {
      expect(() => jobFile(id, bad)).toThrow();
    }
    expect(jobFile(id, "spec.pdf").startsWith(dataRoot())).toBe(true);
    expect(jobFile(id, "my-part_1.ngc")).toContain(`/jobs/${id}/my-part_1.ngc`);
  });
  test("display and job names are sanitised", () => {
    expect(sanitizeDisplay("../../etc/pass\u0000wd<script>.step")).toBe("passwdscript.step");
    expect(sanitizeJobName("../../My Part (v2).STEP")).toBe("My_Part_v2");
    expect(sanitizeJobName("???")).toBe("part");
  });
  test("a download for a bad id or unlisted name is a 404", async () => {
    expect((await handleJobFile("../../etc", "passwd")).status).toBe(404);
    const id = await newJob("plate-simple");
    expect((await handleJobFile(id, "input.step")).status).toBe(200);
    expect((await handleJobFile(id, "../input.step")).status).toBe(404);
    expect((await handleJobFile(id, "other.ngc")).status).toBe(404);
    expect((await handleJobFile(crypto.randomUUID(), "input.step")).status).toBe(404);
  });
});

describe("upload limits", () => {
  test("accepts a good STEP, stores it under a server-chosen name", async () => {
    const d = deps();
    const res = await handleUpload(post(multipart({ name: "../../evil/Bracket 1.STEP", bytes: stepBytes() }, { material: "al6061", name: "Bracket 1" })), "1.2.3.4", d);
    expect(res.status).toBe(202);
    const { id } = (await res.json()) as { id: string };
    expect(isJobId(id)).toBe(true);
    expect(await readdir(jobDir(id))).toEqual(["input.step"]);
    const row = await repo.getJob(id);
    expect(row?.filename).toBe("Bracket 1.STEP");
    expect(row?.status).toBe("queued");
    expect(d.queued).toEqual([id]);
  });
  test("rejects wrong extension, bad magic, empty, missing material", async () => {
    const d = deps();
    expect((await handleUpload(post(multipart({ name: "a.pdf", bytes: stepBytes() })), "1", d)).status).toBe(400);
    expect((await handleUpload(post(multipart({ name: "a.step", bytes: new TextEncoder().encode("hello world, not a step") })), "1", d)).status).toBe(400);
    expect((await handleUpload(post(multipart({ name: "a.step", bytes: new Uint8Array() })), "1", d)).status).toBe(400);
    expect((await handleUpload(post(multipart({ name: "a.stp", bytes: stepBytes() }, { material: "gold" })), "1", d)).status).toBe(400);
    expect((await handleUpload(post(multipart(null)), "1", d)).status).toBe(400);
    expect((await handleUpload(new Request("http://x", { method: "GET" }), "1", d)).status).toBe(405);
    expect(d.queued).toEqual([]);
  });
  test("accepts .stp in any case", async () => {
    const res = await handleUpload(post(multipart({ name: "A.StP", bytes: stepBytes() })), "9.9.9.9", deps());
    expect(res.status).toBe(202);
  });
  test("magic check allows BOM and leading whitespace only", () => {
    expect(looksLikeStep(new TextEncoder().encode("\n ISO-10303-21;"))).toBe(true);
    expect(looksLikeStep(new TextEncoder().encode("x ISO-10303-21;"))).toBe(false);
  });
  test("too big: by Content-Length and while streaming", async () => {
    const d = deps({ maxBytes: 1000 });
    const declared = new Request("http://x/api/cnc/upload", { method: "POST", headers: { "content-length": "999999", "content-type": "multipart/form-data; boundary=x" }, body: "x" });
    expect((await handleUpload(declared, "2", d)).status).toBe(413);
    // lie about the size (no Content-Length): the streaming cap must still stop it
    const big = new Uint8Array(200_000);
    big.set(stepBytes());
    const fd = multipart({ name: "big.step", bytes: big });
    const raw = new Response(fd);
    const streamed = new Request("http://x/api/cnc/upload", { method: "POST", headers: { "content-type": raw.headers.get("content-type") ?? "" }, body: raw.body, duplex: "half" } as RequestInit);
    expect((await handleUpload(streamed, "3", d)).status).toBe(413);
    expect(d.queued).toEqual([]);
  });
  test("just under the limit passes", async () => {
    const bytes = new Uint8Array(900);
    bytes.set(stepBytes());
    expect((await handleUpload(post(multipart({ name: "ok.step", bytes })), "4", deps({ maxBytes: 1000 }))).status).toBe(202);
  });
  test("per-IP rate limit: 11th upload in the window is 429, other IPs unaffected", async () => {
    const d = deps({ limiter: new RateLimiter(10, 600_000) });
    for (let i = 0; i < 10; i++) expect((await handleUpload(post(multipart({ name: "a.step", bytes: stepBytes() })), "5.5.5.5", d)).status).toBe(202);
    const res = await handleUpload(post(multipart({ name: "a.step", bytes: stepBytes() })), "5.5.5.5", d);
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBeTruthy();
    expect((await handleUpload(post(multipart({ name: "a.step", bytes: stepBytes() })), "6.6.6.6", d)).status).toBe(202);
  });
  test("uses the right X-Forwarded-For hop, not a forged left entry", () => {
    expect(clientIp("6.6.6.6, 203.0.113.9", "10.0.0.1", 1)).toBe("203.0.113.9");
    expect(clientIp("203.0.113.9", "10.0.0.1", 1)).toBe("203.0.113.9");
    expect(clientIp(null, "10.0.0.1", 1)).toBe("10.0.0.1");
    expect(clientIp("1.1.1.1", "10.0.0.1", 0)).toBe("10.0.0.1");
  });
  test("rate limiter window slides", () => {
    let t = 0;
    const l = new RateLimiter(2, 1000, () => t);
    expect([l.allow("a"), l.allow("a"), l.allow("a")]).toEqual([true, true, false]);
    t = 1500;
    expect(l.allow("a")).toBe(true);
  });
  test("disk guard: over the limit -> 507 and nothing stored", async () => {
    const d = deps({ diskUsed: async () => 91, diskMaxPct: 85 });
    const res = await handleUpload(post(multipart({ name: "a.step", bytes: stepBytes() })), "7.7.7.7", d);
    expect(res.status).toBe(507);
    expect(((await res.json()) as { error: string }).error).toContain("storage");
    expect(d.queued).toEqual([]);
  });
});

describe("pipeline", () => {
  test("a good plate finishes done with a verdict, files and a spec PDF", async () => {
    const id = await newJob("plate-simple");
    await processJob(id, { geometry: { queueDir, pollMs: 20, timeoutMs: 5000 } });
    const row = await repo.getJob(id);
    expect(row?.status).toBe("done");
    expect(row?.verdict).toBeTruthy();
    expect(row?.expiresAt).toBeTruthy();
    const names = (await readdir(jobDir(id))).sort();
    expect(names).toContain("spec.pdf");
    expect(names).toContain("iso.png");
    expect(names.some((n) => n.endsWith(".ngc"))).toBe(true);
    const pdf = await readFile(jobFile(id, "spec.pdf"));
    expect(new TextDecoder().decode(pdf.subarray(0, 5))).toBe("%PDF-");
    // the request folder was cleaned up
    expect((await readdir(queueDir)).filter((n) => !n.startsWith("."))).toEqual([]);
  });
  test("an unreadable file is a done job with a can't-machine verdict, not a crash", async () => {
    const id = await newJob("unreadable");
    await processJob(id, { geometry: { queueDir, pollMs: 20, timeoutMs: 5000 } });
    const row = await repo.getJob(id);
    expect(row?.status).toBe("done");
    expect(row?.verdict).toBe("cannot_machine");
    expect(repo.readCheck(row as repo.JobRow)?.findings.length).toBeGreaterThan(0);
    expect((await readdir(jobDir(id))).some((n) => n.endsWith(".ngc"))).toBe(false);
  });
  test("the stored verdict always matches the listed findings (an error means can't machine)", async () => {
    for (const marker of ["plate-simple", "plate-pocketed", "not-machinable-side-hole", "unreadable", "tube-2x1"]) {
      const id = await newJob(marker);
      await processJob(id, { geometry: { queueDir, pollMs: 20, timeoutMs: 5000 } });
      const row = (await repo.getJob(id)) as repo.JobRow;
      const check = repo.readCheck(row);
      if (!check) throw new Error(`${marker}: no stored check`);
      expect(row.verdict).toBe(verdictOf(check.findings));
      expect(row.verdict).toBe(check.verdict);
      if (check.findings.some((f) => f.severity === "error")) {
        expect(row.verdict).toBe("cannot_machine");
        expect((await readdir(jobDir(id))).some((n) => n.endsWith(".ngc"))).toBe(false);
      }
    }
  }, 60_000);
  test("speed settings: saved, used by the CAM, stored with the job, and printed on the sheet", async () => {
    await repo.saveSettings(DEFAULT_FIT_OFFSETS, { al6061: { feedScale: 1.25, docScale: 1 } }, "test");
    try {
      expect((await repo.getSettings()).speed).toEqual({ al6061: { feedScale: 1.25, docScale: 1 } });
      const id = await newJob("plate-simple");
      await processJob(id, { geometry: { queueDir, pollMs: 20, timeoutMs: 5000 } });
      const row = (await repo.getJob(id)) as repo.JobRow;
      const cam = repo.readCamSummary(row);
      expect(cam?.speed).toEqual({ al6061: { feedScale: 1.25, docScale: 1 } });
      expect(feedRow("al6061", cam?.speed).feedIpm).toBe(30);
      const ngc = (await readdir(jobDir(id))).find((n) => n.endsWith(".ngc"));
      expect(ngc).toBeTruthy();
      expect(await readFile(jobFile(id, ngc as string), "utf8")).toContain("F30");
    } finally {
      await repo.saveSettings(DEFAULT_FIT_OFFSETS, {}, "test");
    }
  }, 60_000);
  test("speed settings outside the limits are refused", () => {
    expect(speedSchema.safeParse({ al6061: { feedScale: 0.4, docScale: 1 } }).success).toBe(false);
    expect(speedSchema.safeParse({ al6061: { feedScale: 1, docScale: 1.6 } }).success).toBe(false);
    expect(speedSchema.safeParse({ al6061: { feedScale: 1.6, docScale: 0.5 } }).success).toBe(true);
  });
  test("a part that can't be machined gets no G-code but still gets a sheet", async () => {
    const id = await newJob("not-machinable-side-hole");
    await processJob(id, { geometry: { queueDir, pollMs: 20, timeoutMs: 5000 } });
    const row = await repo.getJob(id);
    expect(row?.verdict).toBe("cannot_machine");
    expect(await stat(jobFile(id, "spec.pdf"))).toBeTruthy();
  });
  test("no worker answer -> failed with plain words, never stuck analyzing", async () => {
    const dead = await mkdtemp(join(tmpdir(), "dead-queue-"));
    const id = await newJob("plate-simple");
    await processJob(id, { geometry: { queueDir: dead, pollMs: 20, timeoutMs: 200 } });
    const row = await repo.getJob(id);
    expect(row?.status).toBe("failed");
    expect(row?.error).toContain("isn't running");
    expect(row?.expiresAt).toBeTruthy();
  });
  test("a worker that is alive but never answers -> failed after the timeout", async () => {
    const quiet = await mkdtemp(join(tmpdir(), "quiet-queue-"));
    await writeFile(join(quiet, ".heartbeat.json"), JSON.stringify({ at: new Date().toISOString() }));
    const id = await newJob("plate-simple");
    await processJob(id, { geometry: { queueDir: quiet, pollMs: 20, timeoutMs: 300 } });
    const row = await repo.getJob(id);
    expect(row?.status).toBe("failed");
    expect(row?.error).toContain("didn't answer");
  });
  test("bad worker answer -> failed", async () => {
    const q = await mkdtemp(join(tmpdir(), "bad-queue-"));
    const bad = startMockWorker(q, { pollMs: 20, respond: async () => ({ nonsense: true }) as never });
    const id = await newJob("plate-simple");
    await processJob(id, { geometry: { queueDir: q, pollMs: 20, timeoutMs: 3000 } });
    await bad.stop();
    expect((await repo.getJob(id))?.status).toBe("failed");
  });
  test("the queue runs one job at a time, in order, and survives a failing job", async () => {
    const order: string[] = [];
    let active = 0;
    let maxActive = 0;
    const q = new JobQueue(async (id) => {
      active++;
      maxActive = Math.max(maxActive, active);
      order.push(id);
      await Bun.sleep(10);
      active--;
      if (id === "b") throw new Error("boom");
    });
    for (const id of ["a", "b", "c", "a"]) q.enqueue(id);
    await q.idle();
    expect(order).toEqual(["a", "b", "c"]);
    expect(maxActive).toBe(1);
  });
  test("restart recovery: jobs stuck in analyzing/queued are re-queued and finish", async () => {
    const stuck = await newJob("plate-simple");
    await db.update(schema.cncJobs).set({ status: "analyzing" }).where(eq(schema.cncJobs.id, stuck));
    const queued = await newJob("plate-pocketed");
    const finished = await newJob("plate-simple");
    await db.update(schema.cncJobs).set({ status: "done", verdict: "pass" }).where(eq(schema.cncJobs.id, finished));
    const seen: string[] = [];
    const q = new JobQueue(async (id) => {
      seen.push(id);
      await processJob(id, { geometry: { queueDir, pollMs: 20, timeoutMs: 5000 } });
    });
    const n = await recoverJobs(q);
    await q.idle();
    expect(n).toBeGreaterThanOrEqual(2);
    expect(seen).toContain(stuck);
    expect(seen).toContain(queued);
    expect(seen).not.toContain(finished);
    expect((await repo.getJob(stuck))?.status).toBe("done");
    expect((await repo.getJob(queued))?.status).toBe("done");
  }, 60_000);
});

describe("retention", () => {
  async function aged(opts: { status: "done" | "failed"; verdict: "pass" | "warnings" | "cannot_machine" | null; ageDays: number; keep?: boolean }): Promise<string> {
    const id = await newJob("plate-simple");
    const created = new Date(Date.now() - opts.ageDays * 86_400_000);
    const outcome = opts.status === "failed" ? "failed" : (opts.verdict ?? "pass");
    await db
      .update(schema.cncJobs)
      .set({ status: opts.status, verdict: opts.verdict, createdAt: created, expiresAt: expiryFor(outcome, created), keepForever: opts.keep ?? false })
      .where(eq(schema.cncJobs.id, id));
    return id;
  }
  test("failed 61 days old is deleted; pass 200 days kept; keep_forever kept; cannot_machine 61 deleted; warnings 364 kept", async () => {
    const failedOld = await aged({ status: "failed", verdict: null, ageDays: 61 });
    const failedYoung = await aged({ status: "failed", verdict: null, ageDays: 59 });
    const passOld = await aged({ status: "done", verdict: "pass", ageDays: 200 });
    const passAncient = await aged({ status: "done", verdict: "pass", ageDays: 366 });
    const cannot = await aged({ status: "done", verdict: "cannot_machine", ageDays: 61 });
    const warn = await aged({ status: "done", verdict: "warnings", ageDays: 364 });
    const kept = await aged({ status: "done", verdict: "cannot_machine", ageDays: 900, keep: true });

    const first = await runRetention();
    expect(first.deleted.sort()).toEqual([failedOld, passAncient, cannot].sort());
    for (const id of [failedOld, passAncient, cannot]) {
      const row = await repo.getJob(id);
      expect(row?.deletedAt).toBeTruthy(); // row kept for stats
      await expect(stat(jobDir(id))).rejects.toThrow();
    }
    for (const id of [failedYoung, passOld, warn, kept]) {
      expect((await repo.getJob(id))?.deletedAt).toBeNull();
      expect(await stat(jobDir(id))).toBeTruthy();
    }
    // idempotent: a second pass deletes nothing more
    expect((await runRetention()).deleted).toEqual([]);
    // deleted jobs are gone from the list and downloads
    expect((await repo.jobsByIds([failedOld])).length).toBe(0);
    expect((await handleJobFile(failedOld, "input.step")).status).toBe(404);
  });
  test("policy: 60 days for failures and can't-machine, 365 for pass/warnings", () => {
    const t = new Date("2026-01-01T00:00:00Z");
    expect(expiryFor("failed", t).toISOString()).toBe("2026-03-02T00:00:00.000Z");
    expect(expiryFor("cannot_machine", t).toISOString()).toBe("2026-03-02T00:00:00.000Z");
    expect(expiryFor("pass", t).toISOString()).toBe("2027-01-01T00:00:00.000Z");
    expect(expiryFor("warnings", t).toISOString()).toBe("2027-01-01T00:00:00.000Z");
  });
  test("keep-forever toggle goes through the repo", async () => {
    const id = await aged({ status: "done", verdict: "pass", ageDays: 1 });
    expect(await repo.setKeepForever(id, true)).toBe(true);
    expect((await repo.getJob(id))?.keepForever).toBe(true);
    expect(await repo.setKeepForever(crypto.randomUUID(), true)).toBe(false);
  });
});

describe("selftest", () => {
  beforeAll(() => installFakeGenerators());
  afterAll(() => restoreGenerators());
  const buildOk: BuildExpected = { cutCount: 0, holeCount: 0, programs: [], minZ: 0, volume: 1, verdict: "pass" };
  async function setup(expected: Expected, lighten: BuildExpected = buildOk, tube: BuildExpected = buildOk): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), "selftest-"));
    await writeFile(join(dir, "selftest-plate.step"), stepBytes("plate-simple"));
    await writeFile(join(dir, "selftest-plate.expected.json"), JSON.stringify(expected));
    await writeFile(join(dir, "selftest-lighten.expected.json"), JSON.stringify(lighten));
    await writeFile(join(dir, "selftest-tube.expected.json"), JSON.stringify(tube));
    return dir;
  }
  async function actualFor(): Promise<Expected> {
    const dir = await setup({ kind: "plate", thickness: 0, holeDiameters: [], verdict: "pass", programCount: 0, minZ: 0 });
    const r = await runSelftest({ dir, geometry: { queueDir, pollMs: 20, timeoutMs: 5000 } });
    if (!r.actual) throw new Error(`selftest gave no result: ${r.diff.join("; ")}`);
    return r.actual;
  }
  test("passes when the numbers match", async () => {
    const g = { queueDir, pollMs: 20, timeoutMs: 5000 };
    const first = await runSelftest({ dir: await setup({ kind: "plate", thickness: 0, holeDiameters: [], verdict: "pass", programCount: 0, minZ: 0 }), geometry: g });
    if (!first.actual || !first.builds?.lighten || !first.builds.tube) throw new Error("no summaries");
    const r = await runSelftest({ dir: await setup(first.actual, first.builds.lighten, first.builds.tube), geometry: g });
    expect(r).toMatchObject({ ok: true, diff: [] });
  });
  test("fails with a readable diff when a number drifts", async () => {
    const actual = await actualFor();
    const dir = await setup({ ...actual, thickness: actual.thickness + 0.05, verdict: actual.verdict === "pass" ? "warnings" : "pass", holeDiameters: [...actual.holeDiameters, 0.2] });
    const r = await runSelftest({ dir, geometry: { queueDir, pollMs: 20, timeoutMs: 5000 } });
    expect(r.ok).toBe(false);
    expect(r.diff.join("\n")).toContain("thickness");
    expect(r.diff.join("\n")).toContain("verdict");
    expect(r.diff.join("\n")).toContain("hole count");
  });
  test("fails when the files are missing or the analyzer is down", async () => {
    expect((await runSelftest({ dir: "/nonexistent-selftest" })).ok).toBe(false);
    const actual = await actualFor();
    const dir = await setup(actual);
    const r = await runSelftest({ dir, geometry: { queueDir: await mkdtemp(join(tmpdir(), "nq-")), pollMs: 20, timeoutMs: 150 } });
    expect(r.ok).toBe(false);
    expect(r.diff.join()).toContain("isn't running");
  });
  test("compare tolerates tiny float noise", () => {
    const e: Expected = { kind: "plate", thickness: 0.25, holeDiameters: [0.201, 0.266], verdict: "pass", programCount: 1, minZ: -0.262 };
    expect(compare({ ...e, thickness: 0.2501, holeDiameters: [0.266, 0.2011] }, e)).toEqual([]);
  });
});

describe("geometry queue + health", () => {
  test("heartbeat age decides health", async () => {
    expect((await geometryHealthy(queueDir)).ok).toBe(true);
    expect((await geometryHealthy(queueDir, Date.now() + 60_000)).ok).toBe(false);
    expect((await geometryHealthy(await mkdtemp(join(tmpdir(), "nohb-")))).ok).toBe(false);
  });
  test("request files get open modes for the worker's uid", async () => {
    const q = await mkdtemp(join(tmpdir(), "mode-queue-"));
    await writeFile(join(q, ".heartbeat.json"), JSON.stringify({ at: new Date().toISOString() }));
    const p = analyzeStep(stepBytes(), "a.step", { queueDir: q, pollMs: 20, timeoutMs: 400 }).catch((e: unknown) => e);
    await Bun.sleep(150);
    const [dirName] = (await readdir(q)).filter((n) => !n.startsWith("."));
    expect(dirName).toBeTruthy();
    const dir = join(q, dirName ?? "");
    expect((await stat(dir)).mode & 0o777).toBe(0o777);
    expect((await stat(join(dir, "input.step"))).mode & 0o777).toBe(0o666);
    expect((await stat(join(dir, "request.json"))).mode & 0o777).toBe(0o666);
    const req = JSON.parse(await readFile(join(dir, "request.json"), "utf8")) as { requestId: string; filename: string };
    expect(req.requestId).toBe(dirName ?? "");
    expect(req.filename).toBe("a.step");
    expect(await p).toBeInstanceOf(GeometryError);
  });
  test("stale mtime on an old heartbeat is still read from its timestamp", async () => {
    const q = await mkdtemp(join(tmpdir(), "hb-"));
    await writeFile(join(q, ".heartbeat.json"), JSON.stringify({ at: new Date(Date.now() - 120_000).toISOString() }));
    expect((await geometryHealthy(q)).ok).toBe(false);
    await utimes(join(q, ".heartbeat.json"), new Date(), new Date());
    expect((await geometryHealthy(q)).ok).toBe(false);
  });
});

describe("GlitchTip reporter", () => {
  test("no-op without a DSN; capped at 20 a minute; sends Sentry headers", async () => {
    expect(await new Reporter(undefined).capture(new Error("x"))).toBe(false);
    const calls: { url: string; auth: string | null }[] = [];
    const fake = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), auth: new Headers(init?.headers).get("x-sentry-auth") });
      return new Response("{}", { status: 200 });
    }) as typeof fetch;
    let t = 0;
    const r = new Reporter("https://abc123@errors.example.com/7", 20, fake, () => t);
    const results: boolean[] = [];
    for (let i = 0; i < 25; i++) results.push(await r.capture(new Error(`e${i}`)));
    expect(results.filter(Boolean).length).toBe(20);
    expect(calls[0]?.url).toBe("https://errors.example.com/api/7/store/");
    expect(calls[0]?.auth).toContain("sentry_key=abc123");
    t = 61_000;
    expect(await r.capture(new Error("later"))).toBe(true);
    expect(parseDsn("nonsense")).toBeNull();
  });
});

describe("spec sheet", () => {
  test("renders a pdf for pass and cannot-machine results", async () => {
    const res = await fixtureResponse("plate-simple");
    const bytes = await buildSpecPdf({
      jobName: "T",
      displayFilename: "t.step",
      material: "al6061",
      createdAt: new Date(),
      report: res.report,
      check: { verdict: "cannot_machine", findings: [{ code: "x", severity: "error", message: "≥ 0.10 in “quoted” — long ".repeat(30), fix: "Do this", rule: "CAD Standards", at: null, featureId: null }] },
      cam: null,
      iso: null,
      top: null,
    });
    expect(new TextDecoder().decode(bytes.subarray(0, 5))).toBe("%PDF-");
  });
});

describe("selftest: generated parts", () => {
  beforeAll(() => installFakeGenerators());
  afterAll(() => restoreGenerators());
  const g = { queueDir, pollMs: 20, timeoutMs: 5000 };
  const plateExpected: Expected = { kind: "plate", thickness: 0, holeDiameters: [], verdict: "pass", programCount: 0, minZ: 0 };
  async function dir(lighten: BuildExpected, tube: BuildExpected, plate: Expected): Promise<string> {
    const d = await mkdtemp(join(tmpdir(), "selftest-"));
    await writeFile(join(d, "selftest-plate.step"), stepBytes("plate-simple"));
    await writeFile(join(d, "selftest-plate.expected.json"), JSON.stringify(plate));
    await writeFile(join(d, "selftest-lighten.expected.json"), JSON.stringify(lighten));
    await writeFile(join(d, "selftest-tube.expected.json"), JSON.stringify(tube));
    return d;
  }
  const zero: BuildExpected = { cutCount: 0, holeCount: 0, programs: [], minZ: 0, volume: 1, verdict: "pass" };
  test("passes when all three match; a drifting sub-test is named; timings are reported", async () => {
    const first = await runSelftest({ dir: await dir(zero, zero, plateExpected), geometry: g });
    expect(first.builds?.lighten && first.builds.tube && first.actual).toBeTruthy();
    const { lighten, tube } = first.builds ?? {};
    if (!lighten || !tube || !first.actual) throw new Error("no summaries");
    const ok = await runSelftest({ dir: await dir(lighten, tube, first.actual), geometry: g });
    expect(ok).toMatchObject({ ok: true, diff: [] });
    expect(Object.keys(ok.timings ?? {}).sort()).toEqual(["lighten", "plate", "tube"]);
    const bad = await runSelftest({ dir: await dir({ ...lighten, cutCount: lighten.cutCount + 1 }, { ...tube, programs: ["bottom"] }, first.actual), geometry: g });
    expect(bad.ok).toBe(false);
    expect(bad.diff.some((d) => d.startsWith("lighten: cutouts+pockets"))).toBe(true);
    expect(bad.diff.some((d) => d.startsWith("tube: programs"))).toBe(true);
    expect(bad.diff.some((d) => d.startsWith("plate:"))).toBe(false);
  });
  test("a generator that refuses fails its own sub-test only", async () => {
    const first = await runSelftest({ dir: await dir(zero, zero, plateExpected), geometry: g });
    if (!first.builds?.lighten || !first.builds.tube || !first.actual) throw new Error("no summaries");
    const { generators } = await import("./generated");
    const saved = generators.buildTube;
    generators.buildTube = () => ({ faces: [], clampGaps: [], flipOrder: [], stats: { areaBefore: 0, areaAfter: 0, weightBefore: 0, weightAfter: 0, percentSaved: 0, minRib: null, minBorder: null, minBoss: null, pocketCount: 0, addedMinutes: 0 }, issues: [{ code: "x", severity: "error", message: "nope", at: null }] });
    try {
      const r = await runSelftest({ dir: await dir(first.builds.lighten, first.builds.tube, first.actual), geometry: g });
      expect(r.ok).toBe(false);
      expect(r.diff).toEqual(["tube: generator refused: nope"]);
    } finally {
      generators.buildTube = saved;
    }
  });
});
