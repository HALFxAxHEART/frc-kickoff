import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdir, readFile, readdir, rm, stat, symlink, truncate, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { TRPCError } from "@trpc/server";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { createContext } from "../trpc/context";
import { db, schema } from "@frckickoff/db";
import { eq } from "drizzle-orm";
import { appRouter } from "../trpc/router";
import { env } from "../config/env";
import { setAdmissionDeps } from "./admission";
import { handleJobFile } from "./files";
import { canonicalJson, generatedLimits } from "./generated";
import { PatternError, runGeneratorInWorker } from "./generate-runner";
import { defaultTubeSpec, tubeSpecSchema, vendorTube, VENDOR_TUBES } from "@frckickoff/shared";
import { analyzeStep, buildPart, GeometryError, MAX_OUTPUT_DXF_BYTES, MAX_OUTPUT_STEP_BYTES } from "./geometry";
import { FAKE_DXF, fixtureResponse, startMockWorker, type MockWorker } from "./mock-worker";
import { dataRoot, jobDir, jobFile } from "./paths";
import { processJob } from "./pipeline";
import { RateLimiter } from "./rate-limit";
import * as repo from "./repo";
import { recoverJobs } from "./service";
import { buildSpecPdf, lightenSummary, plugLines, tubePatternLines, vendorPresetLines } from "./spec-pdf";
import { fakePlateSpec, fakeTubeSpec, installFakeGenerators, restoreGenerators } from "./test-generators";
import { defaultUploadDeps, handleUpload, type UploadDeps } from "./upload";

setDefaultTimeout(60_000);
const queueDir = env.GEOMETRY_QUEUE_DIR;
const geometry = { queueDir, pollMs: 20, timeoutMs: 5000 };
let worker: MockWorker;
let builds: unknown[] = [];
let nextOutputs: ((dir: string, kind: "plate_cut" | "tube") => Promise<void>) | null = null;
let nextFixture: string | null = null;

beforeAll(async () => {
  await mkdir(queueDir, { recursive: true, mode: 0o777 });
  await mkdir(dataRoot(), { recursive: true });
  installFakeGenerators();
  worker = startMockWorker(queueDir, {
    pollMs: 20,
    onBuild: (b) => builds.push(b),
    buildOutputs: async (dir, kind) => {
      if (nextOutputs) {
        const f = nextOutputs;
        nextOutputs = null;
        await f(dir, kind);
        return;
      }
      await writeFile(join(dir, "output.step"), `ISO-10303-21;\n/* FIXTURE ${kind === "tube" ? "tube-2x1" : "plate-pocketed"} */\n`);
      if (kind === "plate_cut") await writeFile(join(dir, "output.dxf"), FAKE_DXF);
    },
    buildFixture: (kind) => nextFixture ?? (kind === "tube" ? "tube-2x1" : "plate-pocketed"),
  });
});
afterAll(async () => {
  await worker.stop();
  restoreGenerators();
});
beforeEach(() => {
  builds = [];
  nextOutputs = null;
  nextFixture = null;
});
afterEach(() => {
  delete process.env.SOURCE_COMMIT;
});

const stepBytes = (marker: string) => new TextEncoder().encode(`ISO-10303-21;\nHEADER;\n/* FIXTURE ${marker} */\nENDSEC;\nEND-ISO-10303-21;\n`);
const ipOf = () => `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
const caller = (ip: string) => appRouter.createCaller({ resHeaders: new Headers(), ip });

function deps(over: Partial<UploadDeps> = {}): UploadDeps & { queued: string[] } {
  const queued: string[] = [];
  const d = {
    ...defaultUploadDeps({ enqueue: (id) => void queued.push(id) }, { add: () => undefined, count: () => 0 }),
    diskUsed: async () => 10,
    workerHealthy: async () => ({ ok: true, detail: "ok" }),
    afterStore: async () => undefined,
    ...over,
    queued,
  };
  setAdmissionDeps(d);
  return d;
}

/** A finished plate job made by the real pipeline (mock worker) from a fixture. */
async function finishedJob(marker = "plate-simple", material = "al6061", name = "Source plate"): Promise<string> {
  const id = crypto.randomUUID();
  await mkdir(jobDir(id), { recursive: true });
  await writeFile(jobFile(id, "input.step"), stepBytes(marker));
  await repo.insertJob({ id, filename: "src.step", sha256: crypto.randomUUID().replaceAll("-", "").padEnd(64, "0"), bytes: 100, material, name });
  await processJob(id, { geometry });
  const row = await repo.getJob(id);
  if (row?.status !== "done") throw new Error(`source job did not finish: ${row?.status} ${row?.error}`);
  return id;
}

async function rejects(p: Promise<unknown>): Promise<TRPCError> {
  try {
    await p;
  } catch (err) {
    if (err instanceof TRPCError) return err;
    throw err;
  }
  throw new Error("expected the call to be refused");
}

describe("cnc.lighten.source", () => {
  test("gives the plate facts for a finished plate", async () => {
    deps();
    const src = await finishedJob();
    const s = await caller(ipOf()).cnc.lighten.source({ id: src });
    expect(s.jobId).toBe(src);
    expect(s.material).toBe("al6061");
    expect(s.holes.length).toBeGreaterThan(0);
    expect(JSON.stringify(s)).not.toContain(dataRoot());
  });
  test("plain words for a tube, polycarbonate, an unfinished job, an unknown job and a deleted original", async () => {
    deps();
    const tube = await finishedJob("tube-2x1", "al6061_tube");
    expect((await rejects(caller(ipOf()).cnc.lighten.source({ id: tube }))).message).toContain("tube");
    const pc = await finishedJob("plate-simple", "polycarbonate");
    expect((await rejects(caller(ipOf()).cnc.lighten.source({ id: pc }))).message).toContain("Polycarbonate");
    const queued = crypto.randomUUID();
    await mkdir(jobDir(queued), { recursive: true });
    await repo.insertJob({ id: queued, filename: "q.step", sha256: "q".repeat(64), bytes: 1, material: "al6061", name: "q" });
    expect((await rejects(caller(ipOf()).cnc.lighten.source({ id: queued }))).code).toBe("BAD_REQUEST");
    expect((await rejects(caller(ipOf()).cnc.lighten.source({ id: crypto.randomUUID() }))).code).toBe("NOT_FOUND");
    const gone = await finishedJob();
    await rm(jobFile(gone, "input.step"));
    const err = await rejects(caller(ipOf()).cnc.lighten.source({ id: gone }));
    expect(err.code).toBe("BAD_REQUEST");
    expect(err.message).toBe("The original file is gone, upload it again.");
  });
});

describe("cnc.lighten.submit and cnc.tube.submit: validation", () => {
  test("a spec that is not a spec is refused before anything is stored", async () => {
    deps();
    const src = await finishedJob();
    const bad = { ...fakePlateSpec(src), params: { ...fakePlateSpec(src).params, ribWidth: 0.05 } };
    expect((await rejects(caller(ipOf()).cnc.lighten.submit({ spec: bad }))).code).toBe("BAD_REQUEST");
    expect((await rejects(caller(ipOf()).cnc.tube.submit({ spec: { ...fakeTubeSpec(), wall: 0.9 } }))).code).toBe("BAD_REQUEST");
  });
  test("an error issue from the generator refuses with the first error's words; nothing is queued or stored", async () => {
    const d = deps();
    const src = await finishedJob();
    const err = await rejects(caller(ipOf()).cnc.lighten.submit({ spec: fakePlateSpec(src, { cellSize: 11 }) }));
    expect(err.code).toBe("BAD_REQUEST");
    expect(err.message).toBe("A pocket is too close to a bolt hole.");
    expect((await rejects(caller(ipOf()).cnc.tube.submit({ spec: fakeTubeSpec({ length: 47 }) }))).message).toBe("The pattern runs into a clamp.");
    expect(d.queued).toEqual([]);
  });
  test("no pockets and too many segments are refused in plain words", async () => {
    deps();
    const src = await finishedJob();
    expect((await rejects(caller(ipOf()).cnc.lighten.submit({ spec: fakePlateSpec(src, { cellSize: 10 }) }))).message).toContain("doesn't cut anything");
    expect((await rejects(caller(ipOf()).cnc.lighten.submit({ spec: fakePlateSpec(src, { cellSize: 9 }) }))).message).toContain("too detailed");
  });
  test("polycarbonate, tube source, unknown source, deleted original", async () => {
    const d = deps();
    const pc = await finishedJob("plate-simple", "polycarbonate");
    expect((await rejects(caller(ipOf()).cnc.lighten.submit({ spec: fakePlateSpec(pc) }))).message).toContain("Polycarbonate");
    const tube = await finishedJob("tube-2x1", "al6061_tube");
    expect((await rejects(caller(ipOf()).cnc.lighten.submit({ spec: fakePlateSpec(tube) }))).message).toContain("tube");
    expect((await rejects(caller(ipOf()).cnc.lighten.submit({ spec: fakePlateSpec(crypto.randomUUID()) }))).code).toBe("NOT_FOUND");
    const gone = await finishedJob();
    await rm(jobFile(gone, "input.step"));
    expect((await rejects(caller(ipOf()).cnc.lighten.submit({ spec: fakePlateSpec(gone) }))).message).toBe("The original file is gone, upload it again.");
    const early = await finishedJob();
    await db.update(schema.cncJobs).set({ inputDeleted: true }).where(eq(schema.cncJobs.id, early));
    expect((await rejects(caller(ipOf()).cnc.lighten.submit({ spec: fakePlateSpec(early) }))).message).toBe("The original file is gone, upload it again.");
    expect(d.queued).toEqual([]);
    // every refusal cleaned up after itself: no job folder without a row
    const rows = await repo.liveJobIds();
    for (const f of await readdir(join(dataRoot(), "jobs"))) expect(rows.has(f)).toBe(true);
  });
});

describe("admission is shared with uploads", () => {
  const upload = (d: UploadDeps, ip: string) => {
    const fd = new FormData();
    fd.append("file", new File([stepBytes(`u-${Math.random()}`)], "p.step"));
    fd.append("material", "al6061");
    return handleUpload(new Request("http://x/api/cnc/upload", { method: "POST", body: fd, headers: { "x-forwarded-for": ip } }), "127.0.0.1", d);
  };

  test("an upload and a generated submit use the same per-visitor and site-wide buckets", async () => {
    const src = await finishedJob();
    // per visitor: 2 allowed in total, whichever route they come through
    const d = deps({ limiter: new RateLimiter(2, 600_000) });
    const ip = ipOf();
    expect((await upload(d, ip)).status).toBe(202);
    expect((await caller(ip).cnc.lighten.submit({ spec: fakePlateSpec(src) })).id).toBeTruthy();
    expect((await upload(d, ip)).status).toBe(429);
    expect((await rejects(caller(ip).cnc.tube.submit({ spec: fakeTubeSpec() }))).code).toBe("TOO_MANY_REQUESTS");
    // a different visitor is not held back
    expect((await caller(ipOf()).cnc.tube.submit({ spec: fakeTubeSpec({ name: "other" }) })).id).toBeTruthy();

    // site-wide: 2 in total
    const d2 = deps({ globalLimiter: new RateLimiter(2, 3_600_000) });
    expect((await caller(ipOf()).cnc.tube.submit({ spec: fakeTubeSpec({ name: "g1" }) })).id).toBeTruthy();
    expect((await upload(d2, ipOf())).status).toBe(202);
    expect((await upload(d2, ipOf())).status).toBe(429);
    expect((await rejects(caller(ipOf()).cnc.lighten.submit({ spec: fakePlateSpec(src) }))).code).toBe("TOO_MANY_REQUESTS");
  });

  test("a refused submit does not use up the allowance", async () => {
    const src = await finishedJob();
    deps({ limiter: new RateLimiter(1, 600_000) });
    const ip = ipOf();
    await rejects(caller(ip).cnc.lighten.submit({ spec: fakePlateSpec(src, { cellSize: 11 }) }));
    expect((await caller(ip).cnc.lighten.submit({ spec: fakePlateSpec(src) })).id).toBeTruthy();
  });

  test("unfinished-per-visitor cap, queue cap, disk guard and a dead worker apply to generated jobs", async () => {
    const src = await finishedJob();
    deps({ unfinished: { add: () => undefined, count: () => 2 } });
    expect((await rejects(caller(ipOf()).cnc.tube.submit({ spec: fakeTubeSpec() }))).code).toBe("TOO_MANY_REQUESTS");
    deps({ queue: { enqueue: () => undefined, length: 20 } });
    expect((await rejects(caller(ipOf()).cnc.tube.submit({ spec: fakeTubeSpec() }))).message).toContain("very busy");
    deps({ diskUsed: async () => 99 });
    const full = await rejects(caller(ipOf()).cnc.lighten.submit({ spec: fakePlateSpec(src) }));
    expect(full.code).toBe("SERVICE_UNAVAILABLE");
    expect(full.message).toContain("out of storage");
    deps({ workerHealthy: async () => ({ ok: false, detail: "down" }) });
    expect((await rejects(caller(ipOf()).cnc.tube.submit({ spec: fakeTubeSpec() }))).message).toContain("isn't running");
  });

  test("the unfinished jobs of a submit are counted for that visitor", async () => {
    const seen: [string, string][] = [];
    const d = deps({ unfinished: { add: (ip, id) => void seen.push([ip, id]), count: () => 0 } });
    const ip = ipOf();
    const { id } = await caller(ip).cnc.tube.submit({ spec: fakeTubeSpec({ name: "counted" }) });
    expect(seen).toEqual([[ip, id]]);
    expect(d.queued).toContain(id);
  });
});

describe("a generated job: store, build, pipeline", () => {
  test("lighten: row, folder, build.json, base copy, origin; then the pipeline builds, analyses once and finishes", async () => {
    const d = deps();
    const src = await finishedJob();
    const { id } = await caller(ipOf()).cnc.lighten.submit({ spec: fakePlateSpec(src), name: "  My <b>light</b> plate " });
    const row = await repo.getJob(id);
    expect(row).toMatchObject({ status: "queued", material: "al6061", sourceJobId: src });
    expect(row?.name).not.toMatch(/[<>]/);
    expect(row?.filename.endsWith(".step")).toBe(true);
    expect(repo.readOrigin(row as repo.JobRow)?.kind).toBe("lighten");
    expect((await readdir(jobDir(id))).sort()).toEqual(["base.step", "build.json"]);
    expect(JSON.parse(await readFile(jobFile(id, "build.json"), "utf8"))).toMatchObject({ kind: "plate_cut" });
    expect(d.queued).toContain(id);

    await processJob(id, { geometry });
    const done = await repo.getJob(id);
    expect(done?.status).toBe("done");
    // the generated STEP is the job's input.step now, the DXF is stored, the base copy is gone
    expect((await readFile(jobFile(id, "input.step"), "utf8"))).toContain("FIXTURE plate-pocketed");
    expect(await readFile(jobFile(id, "lightened.dxf"), "utf8")).toBe(FAKE_DXF);
    expect((await readdir(jobDir(id))).includes("base.step")).toBe(false);
    expect(builds.length).toBe(1);

    const view = await caller(ipOf()).cnc.job({ id });
    expect(view.origin?.kind).toBe("lighten");
    expect(view.sourceJobId).toBe(src);
    expect(view.urls.dxf).toBe(`/api/cnc/jobs/${id}/lightened.dxf`);
    expect(view.urls.input).toBe(`/api/cnc/jobs/${id}/input.step`);
    // the source job is untouched
    expect((await repo.getJob(src))?.status).toBe("done");
    expect((await caller(ipOf()).cnc.job({ id: src })).origin).toBeNull();
    expect((await caller(ipOf()).cnc.job({ id: src })).urls.dxf).toBeNull();
  });

  test("the DXF downloads as an attachment; build.json, base.step and other names are not reachable", async () => {
    deps();
    const src = await finishedJob();
    const { id } = await caller(ipOf()).cnc.lighten.submit({ spec: fakePlateSpec(src), name: "dxf plate" });
    await processJob(id, { geometry });
    const res = await handleJobFile(id, "lightened.dxf");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toContain("attachment");
    expect(res.headers.get("content-disposition")).toContain(".dxf");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await res.text()).toBe(FAKE_DXF);
    for (const n of ["build.json", "base.step", "report.json", "../report.json"]) expect((await handleJobFile(id, n)).status).toBe(404);
    // an upload has no DXF
    expect((await handleJobFile(src, "lightened.dxf")).status).toBe(404);
  });

  test("tube: no base file, no DXF, programs and the flip order in the origin", async () => {
    deps();
    const { id } = await caller(ipOf()).cnc.tube.submit({ spec: fakeTubeSpec({ name: "my tube" }) });
    const row = await repo.getJob(id);
    expect(row).toMatchObject({ material: "al6061_tube", sourceJobId: null, name: "my tube", filename: "my_tube.step" });
    expect(await readdir(jobDir(id))).toEqual(["build.json"]);
    await processJob(id, { geometry });
    const view = await caller(ipOf()).cnc.job({ id });
    expect(view.status).toBe("done");
    expect(view.urls.dxf).toBeNull();
    expect(view.origin?.kind === "tube" && view.origin.flipOrder.map((s) => s.face)).toEqual(["top", "front"]);
    expect(view.programs.length).toBeGreaterThan(0);
  });

  test("deleting the source does not break the derived job", async () => {
    deps();
    const src = await finishedJob();
    const { id } = await caller(ipOf()).cnc.lighten.submit({ spec: fakePlateSpec(src), name: "orphan" });
    await processJob(id, { geometry });
    await rm(jobDir(src), { recursive: true, force: true });
    await repo.markDeleted(src, new Date());
    const view = await caller(ipOf()).cnc.job({ id });
    expect(view.status).toBe("done");
    expect((await handleJobFile(id, "input.step")).status).toBe(200);
    expect((await handleJobFile(id, "spec.pdf")).status).toBe(200);
    expect((await handleJobFile(id, "lightened.dxf")).status).toBe(200);
  });

  test("source deleted between submit and build: the job fails in plain words", async () => {
    deps();
    const src = await finishedJob();
    const { id } = await caller(ipOf()).cnc.lighten.submit({ spec: fakePlateSpec(src), name: "lost base" });
    await rm(jobFile(id, "base.step"));
    await processJob(id, { geometry });
    const row = await repo.getJob(id);
    expect(row?.status).toBe("failed");
    expect(row?.error).toContain("Something went wrong");
  });

  test("a worker that cannot build fails the job with words and removes the base copy", async () => {
    deps();
    const src = await finishedJob();
    const { id } = await caller(ipOf()).cnc.lighten.submit({ spec: fakePlateSpec(src), name: "cannot build" });
    nextFixture = "unreadable";
    await processJob(id, { geometry });
    const row = await repo.getJob(id);
    expect(row?.status).toBe("failed");
    expect(row?.error).toContain("could not make this part");
    expect((await readdir(jobDir(id))).includes("base.step")).toBe(false);
  });

  test("restart: an interrupted build is queued again and runs from build.json; the third crash gives up", async () => {
    deps();
    const src = await finishedJob();
    const { id } = await caller(ipOf()).cnc.lighten.submit({ spec: fakePlateSpec(src), name: "restart me" });
    // a crash in the middle of the first attempt: analyzing, attempts 1, base copy still there
    await db.update(schema.cncJobs).set({ status: "analyzing", attempts: 1 }).where(eq(schema.cncJobs.id, id));
    const re: string[] = [];
    await recoverJobs({ recover: (ids) => void re.push(...ids) });
    expect(re).toContain(id);
    await processJob(id, { geometry });
    const row = await repo.getJob(id);
    expect(row).toMatchObject({ status: "done", attempts: 2 });
    expect(builds.length).toBe(1);

    const { id: doomed } = await caller(ipOf()).cnc.lighten.submit({ spec: fakePlateSpec(src, { cellSize: 2 }), name: "doomed" });
    await db.update(schema.cncJobs).set({ status: "analyzing", attempts: 3 }).where(eq(schema.cncJobs.id, doomed));
    await processJob(doomed, { geometry });
    expect((await repo.getJob(doomed))?.status).toBe("failed");
    expect((await readdir(jobDir(doomed))).includes("base.step")).toBe(false);
  });
});

describe("re-use of a finished generated job", () => {
  test("same spec + name + settings + software version: the finished job, nothing new stored", async () => {
    const d = deps();
    const src = await finishedJob();
    const spec = fakePlateSpec(src, { cellSize: 3 });
    const ip = ipOf();
    const first = await caller(ip).cnc.lighten.submit({ spec, name: "same" });
    await processJob(first.id, { geometry });
    const folders = (await readdir(join(dataRoot(), "jobs"))).length;
    const queued = d.queued.length;
    const again = await caller(ip).cnc.lighten.submit({ spec: JSON.parse(JSON.stringify(spec)), name: "same" });
    expect(again).toEqual({ id: first.id, reused: true });
    expect((await readdir(join(dataRoot(), "jobs"))).length).toBe(folders);
    expect(d.queued.length).toBe(queued);
    // it still counted against the visitor's allowance, like an upload that matches
    // tube too
    const t = await caller(ip).cnc.tube.submit({ spec: fakeTubeSpec({ name: "reuse tube" }) });
    await processJob(t.id, { geometry });
    expect(await caller(ip).cnc.tube.submit({ spec: fakeTubeSpec({ name: "reuse tube" }) })).toEqual({ id: t.id, reused: true });
  });

  test("privacy: another visitor with a different name never gets someone else's job (or name); a new software version never re-uses", async () => {
    deps();
    const src = await finishedJob();
    const spec = fakePlateSpec(src, { cellSize: 4 });
    const a = await caller(ipOf()).cnc.lighten.submit({ spec, name: "Team 254 secret intake" });
    await processJob(a.id, { geometry });
    const b = await caller(ipOf()).cnc.lighten.submit({ spec, name: "my own name" });
    expect(b.id).not.toBe(a.id);
    expect((await caller(ipOf()).cnc.job({ id: b.id })).name).toBe("my own name");
    // a changed spec is a new job, a changed software version is a new job
    const c = await caller(ipOf()).cnc.lighten.submit({ spec: fakePlateSpec(src, { cellSize: 5 }), name: "Team 254 secret intake" });
    expect(c.id).not.toBe(a.id);
    process.env.SOURCE_COMMIT = "abc123";
    const e = await caller(ipOf()).cnc.lighten.submit({ spec, name: "Team 254 secret intake" });
    expect(e.id).not.toBe(a.id);
  });

  test("the canonical key ignores key order", () => {
    expect(canonicalJson({ b: 1, a: { d: [1, { y: 1, x: 2 }], c: undefined } })).toBe(canonicalJson({ a: { c: undefined, d: [1, { x: 2, y: 1 }] }, b: 1 }));
  });
});

describe("origin on the job view", () => {
  test("a stored origin that is not valid JSON or not an origin is read as none, never a crash", async () => {
    deps();
    const id = await finishedJob();
    await db.update(schema.cncJobs).set({ origin: { kind: "lighten", spec: "nope" } }).where(eq(schema.cncJobs.id, id));
    expect((await caller(ipOf()).cnc.job({ id })).origin).toBeNull();
    await db.update(schema.cncJobs).set({ origin: "{not json" }).where(eq(schema.cncJobs.id, id));
    expect((await caller(ipOf()).cnc.job({ id })).origin).toBeNull();
  });
});

describe("buildPart: worker output is untrusted", () => {
  const plate = { version: 1 as const, kind: "plate_cut" as const, cuts: [{ loop: { segments: [{ kind: "line" as const, a: [0, 0] as [number, number], b: [1, 0] as [number, number] }], area: 0, bbox: [0, 0, 1, 0] as [number, number, number, number] }, depth: null }] };
  const base = stepBytes("plate-simple");

  test("a normal answer: STEP, DXF and the analysis", async () => {
    const out = await buildPart(plate, base, "x.step", geometry);
    expect(new TextDecoder().decode(out.step)).toContain("FIXTURE plate-pocketed");
    expect(new TextDecoder().decode(out.dxf ?? new Uint8Array())).toBe(FAKE_DXF);
    expect(out.response.report.status).toBe("ok");
  });
  test("the request folder is removed afterwards and the plate cut sends input.step", async () => {
    const before = (await readdir(queueDir)).filter((n) => /^[0-9a-f-]{36}$/.test(n)).length;
    await buildPart(plate, base, "x.step", geometry);
    expect((await readdir(queueDir)).filter((n) => /^[0-9a-f-]{36}$/.test(n)).length).toBe(before);
  });
  test("a symlinked output.step is refused", async () => {
    nextOutputs = async (dir) => {
      await symlink("/etc/hostname", join(dir, "output.step"));
    };
    await expect(buildPart(plate, base, "x.step", geometry)).rejects.toThrow(GeometryError);
  });
  test("a symlinked output.dxf is refused", async () => {
    nextOutputs = async (dir) => {
      await writeFile(join(dir, "output.step"), "ISO-10303-21;");
      await symlink("/etc/hostname", join(dir, "output.dxf"));
    };
    const err = await buildPart(plate, base, "x.step", geometry).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GeometryError);
    expect((err as GeometryError).detail).toContain("output.dxf is not a regular file");
  });
  test("a huge output.step and a huge output.dxf are refused", async () => {
    nextOutputs = async (dir) => {
      await writeFile(join(dir, "output.step"), "x");
      await truncate(join(dir, "output.step"), MAX_OUTPUT_STEP_BYTES + 1);
    };
    const e1 = await buildPart(plate, base, "x.step", geometry).catch((e: unknown) => e);
    expect((e1 as GeometryError).detail).toContain("output.step is");
    nextOutputs = async (dir) => {
      await writeFile(join(dir, "output.step"), "ISO-10303-21;");
      await writeFile(join(dir, "output.dxf"), "x");
      await truncate(join(dir, "output.dxf"), MAX_OUTPUT_DXF_BYTES + 1);
    };
    const e2 = await buildPart(plate, base, "x.step", geometry).catch((e: unknown) => e);
    expect((e2 as GeometryError).detail).toContain("output.dxf is");
  });
  test("an ok answer with no output.step (or an empty one) is an error", async () => {
    nextOutputs = async () => undefined;
    const e1 = await buildPart(plate, base, "x.step", geometry).catch((e: unknown) => e);
    expect(e1).toBeInstanceOf(GeometryError);
    expect((e1 as GeometryError).detail).toContain("no output.step");
    nextOutputs = async (dir) => {
      await writeFile(join(dir, "output.step"), "");
    };
    expect(await buildPart(plate, base, "x.step", geometry).catch((e: unknown) => e)).toBeInstanceOf(GeometryError);
  });
  test("a plate cut with no base, and an error report from the worker", async () => {
    expect(await buildPart(plate, null, "x.step", geometry).catch((e: unknown) => e)).toBeInstanceOf(GeometryError);
    nextFixture = "unreadable";
    expect(await buildPart(plate, base, "x.step", geometry).catch((e: unknown) => e)).toBeInstanceOf(GeometryError);
  });
  test("analyzeStep (uploads) still sends only input.step: no build files", async () => {
    const res = await analyzeStep(base, "up.step", geometry);
    expect(res.report.status).toBe("ok");
    expect(builds.length).toBe(0);
  });
});

describe("spec sheet words", () => {
  test("lighten summary and tube pattern lines", () => {
    const lighten = lightenSummary({ kind: "lighten", spec: fakePlateSpec("x"), stats: { areaBefore: 24, areaAfter: 18, weightBefore: 0.6, weightAfter: 0.45, percentSaved: 25, minRib: 0.2, minBorder: 0.2, minBoss: 0.3, pocketCount: 3, addedMinutes: 2 } }, "Elevator plate");
    expect(lighten).toBe("Lightened from Elevator plate: truss, rib 0.2, fillet 0.15, border 0.2; weight 0.60 -> 0.45 lb (-25.0 %). No FEA: re-check stress spots.");
    const lines = tubePatternLines({ kind: "tube", spec: fakeTubeSpec(), stats: { areaBefore: 1, areaAfter: 1, weightBefore: 1, weightAfter: 1, percentSaved: 0, minRib: null, minBorder: null, minBoss: null, pocketCount: 0, addedMinutes: 0 }, flipOrder: [] });
    expect(lines[0]).toContain("top: dia 0.201 in holes on the 1/2 in grid, 1 row, every 2 grid steps");
    expect(lines[1]).toContain("front: round holes, dia 0.4 in, every 2 in");
  });
  test("a vendor preset is flagged UNVERIFIED on the sheet, with its open items and no internal file names", () => {
    const stats = { areaBefore: 1, areaAfter: 1, weightBefore: 1, weightAfter: 1, percentSaved: 0, minRib: null, minBorder: null, minBoss: null, pocketCount: 0, addedMinutes: 0 };
    const plain = { kind: "tube" as const, spec: fakeTubeSpec(), stats, flipOrder: [] };
    expect(vendorPresetLines(plain)).toEqual([]);
    const spec = tubeSpecSchema.parse({ ...fakeTubeSpec(), vendorPreset: "swyft_grid_bearing" });
    const lines = vendorPresetLines({ ...plain, spec });
    expect(lines[0]).toBe("Vendor layout (UNVERIFIED, check a real tube first): SWYFT Grid + Bearing (2 x 1 only)");
    expect(lines.length).toBe(1 + vendorTube("swyft_grid_bearing").unverified.length);
    expect(lines.join(" ")).toContain("bearing hole spacing");
    for (const v of VENDOR_TUBES) expect(v.sources.join(" ")).not.toContain("research.md");
  });
  test("text is named on the sheet (phase 7)", () => {
    const stats = { areaBefore: 24, areaAfter: 18, weightBefore: 0.6, weightAfter: 0.45, percentSaved: 25, minRib: 0.2, minBorder: 0.2, minBoss: 0.3, pocketCount: 3, addedMinutes: 2 };
    const texts = [{ text: "FRC 254", mode: "engraved" as const, height: 0.6, at: [4, 3] as [number, number], angleDeg: 0, depth: 0.02 }, { text: "7", mode: "through" as const, height: 1, at: [2, 2] as [number, number], angleDeg: 0, depth: 0.02 }];
    const s = lightenSummary({ kind: "lighten", spec: fakePlateSpec("x", { texts }), stats }, "P");
    expect(s).toContain('text "FRC 254", engraved 0.02 in deep, 0.6 in tall, Passion One Black, clear zone 0.25 in; text "7", cut through, 1 in tall, Passion One Black, clear zone 0.25 in');
    const base = fakeTubeSpec();
    const lines = tubePatternLines({ kind: "tube", spec: { ...base, faces: base.faces.map((f, i) => (i === 0 ? { ...f, texts: [texts[1]!] } : f)) }, stats, flipOrder: [] });
    expect(lines[0]).toContain('text "7", cut through, 1 in tall');
    // phase 8: font, direction on a tube, clear zone, and the plug holes are named on the sheet
    const t8 = { ...texts[1]!, font: "bebas_neue" as const, orientation: "across" as const, clearMargin: 0.5 };
    expect(lightenSummary({ kind: "lighten", spec: fakePlateSpec("x", { texts: [{ ...t8, orientation: undefined, font: "brand" as const }] }), stats }, "P")).toContain("5090 brand (lookalike) (the cut uses the team's own font when the server has it)");
    const tl = tubePatternLines({ kind: "tube", spec: { ...base, faces: base.faces.map((f, i) => (i === 0 ? { ...f, texts: [t8] } : f)) }, stats, flipOrder: [] });
    expect(tl[0]).toContain('text "7", cut through, 1 in tall, Bebas Neue, across the tube, clear zone 0.5 in');
    const withPlugs = tubeSpecSchema.parse({ ...base, plugs: { start: { on: true, faces: ["top", "bottom"], bolts: 2 }, end: { on: false, faces: ["top"], bolts: 1 } } });
    const pl = plugLines({ kind: "tube", spec: withPlugs, stats, flipOrder: [] });
    expect(pl.length).toBe(1);
    expect(pl[0]).toContain("start (stop) end: top + bottom faces, 2 bolts per face");
    expect(pl[0]).toContain("0.5 in from the tube end");
    expect(pl[0]).toContain("WCP-0374");
  });
  test("a lightened-plate sheet and a tube sheet build, with the extra blocks", async () => {
    const report = (await fixtureResponse("plate-pocketed")).report;
    const base = { jobName: "p", displayFilename: "p.step", material: "al6061" as const, createdAt: new Date(), report, check: { verdict: "pass" as const, findings: [] }, cam: null, iso: null, top: null };
    const pdf = await buildSpecPdf({ ...base, origin: { kind: "lighten", spec: fakePlateSpec("x"), stats: { areaBefore: 24, areaAfter: 18, weightBefore: 0.6, weightAfter: 0.45, percentSaved: 25, minRib: 0.2, minBorder: 0.2, minBoss: 0.3, pocketCount: 3, addedMinutes: 2 } }, sourceName: "Elevator plate" });
    expect(pdf.byteLength).toBeGreaterThan(1000);
    expect(new TextDecoder("latin1").decode(pdf.subarray(0, 5))).toBe("%PDF-");
  });
});

describe("files the tests rely on stay private", () => {
  test("the job folder of a generated job holds only server-chosen names", async () => {
    deps();
    const { id } = await caller(ipOf()).cnc.tube.submit({ spec: fakeTubeSpec({ name: "../../etc/passwd" }) });
    const row = await repo.getJob(id);
    expect(row?.name).not.toContain("/");
    expect(row?.filename).toBe("passwd.step");
    expect((await stat(jobFile(id, "build.json"))).isFile()).toBe(true);
  });
});

describe("fix round: generator in a worker thread, attempts, sizes, words", () => {
  test("the real generators run in the worker thread and the job is accepted", async () => {
    deps();
    restoreGenerators(); // real generators, useWorker = true
    try {
      const spec = defaultTubeSpec("2x1", 24);
      const { id } = await caller(ipOf()).cnc.tube.submit({ spec: { ...spec, name: "worker thread tube" } });
      expect((await repo.getJob(id))?.status).toBe("queued");
      expect(JSON.parse(await readFile(jobFile(id, "build.json"), "utf8"))).toMatchObject({ kind: "tube" });
    } finally {
      installFakeGenerators();
    }
  });

  test("a generator that runs too long is stopped at the time limit, in plain words", async () => {
    const spec = defaultTubeSpec("2x1", 24);
    const err = await runGeneratorInWorker({ kind: "tube", spec }, 1).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PatternError);
    expect((err as Error).message).toContain("took too long");
  });

  test("every try counts, accepted or not, against a looser cap; the lightening source is limited too", async () => {
    const src = await finishedJob();
    deps({ attempts: { perIp: new RateLimiter(3, 600_000), global: new RateLimiter(100, 3_600_000) } });
    const ip = ipOf();
    for (let i = 0; i < 2; i++) await rejects(caller(ip).cnc.lighten.submit({ spec: fakePlateSpec(src, { cellSize: 11 }) })); // refused by the generator, still a try
    await caller(ip).cnc.lighten.source({ id: src }); // the third try
    expect((await rejects(caller(ip).cnc.lighten.submit({ spec: fakePlateSpec(src) }))).code).toBe("TOO_MANY_REQUESTS");
    expect((await rejects(caller(ip).cnc.lighten.source({ id: src }))).code).toBe("TOO_MANY_REQUESTS");
    // someone else is fine
    expect((await caller(ipOf()).cnc.lighten.source({ id: src })).jobId).toBe(src);
    // the site-wide try cap
    deps({ attempts: { perIp: new RateLimiter(100, 600_000), global: new RateLimiter(1, 3_600_000) } });
    await caller(ipOf()).cnc.lighten.source({ id: src });
    expect((await rejects(caller(ipOf()).cnc.lighten.source({ id: src }))).code).toBe("TOO_MANY_REQUESTS");
  });

  test("a build.json over the byte limit is refused before it is stored", async () => {
    const d = deps();
    const src = await finishedJob();
    const saved = generatedLimits.maxBuildJsonBytes;
    generatedLimits.maxBuildJsonBytes = 50;
    try {
      const err = await rejects(caller(ipOf()).cnc.lighten.submit({ spec: fakePlateSpec(src) }));
      expect(err.code).toBe("BAD_REQUEST");
      expect(err.message).toContain("too detailed");
    } finally {
      generatedLimits.maxBuildJsonBytes = saved;
    }
    expect(d.queued).toEqual([]);
  });

  test("the worker's build.json limit and the segment limit agree: 60 000 segments fit in 16 MB", () => {
    const seg = JSON.stringify({ kind: "arc", a: [12.123456, 33.123456], b: [12.223456, 33.223456], center: [12.173456, 33.173456], ccw: true });
    expect(seg.length * 60_000).toBeLessThan(16 * 1024 * 1024);
  });

  test("a pattern the build step refuses is the student's problem (400 with words); a bug stays a 500 with no details", async () => {
    deps();
    const src = await finishedJob();
    const words = await rejects(caller(ipOf()).cnc.lighten.submit({ spec: fakePlateSpec(src, { cellSize: 7 }) }));
    expect(words.code).toBe("BAD_REQUEST");
    expect(words.message).toBe("That pattern has too many segments to build.");
    const bug = await rejects(caller(ipOf()).cnc.lighten.submit({ spec: fakePlateSpec(src, { cellSize: 8 }) }));
    expect(bug.code).toBe("INTERNAL_SERVER_ERROR");
    expect(bug.message).not.toBe("That pattern has too many segments to build."); // the words stay for BuildRequestError only
  });

  test("the worker's own plain-words error reaches the student on the failed job", async () => {
    deps();
    const src = await finishedJob();
    const { id } = await caller(ipOf()).cnc.lighten.submit({ spec: fakePlateSpec(src), name: "worker words" });
    nextFixture = "unreadable";
    await processJob(id, { geometry });
    const row = await repo.getJob(id);
    const reason = (await fixtureResponse("unreadable")).report.error ?? "";
    expect(row?.status).toBe("failed");
    expect(reason.length).toBeGreaterThan(5);
    expect(row?.error).toContain("could not make this part: ");
    expect(row?.error).toContain(reason.slice(0, 40));
  });

  test("over the web, a full disk or a full line shows its own words (not the fixed server-problem sentence)", async () => {
    deps({ diskUsed: async () => 99 });
    const res = await fetchRequestHandler({
      endpoint: "/api/trpc",
      req: new Request("http://x/api/trpc/cnc.tube.submit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ spec: fakeTubeSpec() }) }),
      router: appRouter,
      createContext: (o) => createContext(o, ipOf()),
    });
    expect(res.status).toBe(503);
    expect(await res.text()).toContain("out of storage");
  });
});
