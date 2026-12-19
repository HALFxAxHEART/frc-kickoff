import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brandFontIsReal, buildText, defaultTubeSpec, tubeSpecSchema, type TextItem, type TubeSpec } from "@frckickoff/shared";
import { appRouter } from "../trpc/router";
import { DEFAULT_FIT_OFFSETS } from "./model";
import * as repo from "./repo";
import { brandFontPath, loadBrandFont, resetBrandFontForTests } from "./brand-font";
import { runGeneratorHere } from "./generate-here";

const PIN = "mentor-pin-1";
const caller = (ip: string) => appRouter.createCaller({ resHeaders: new Headers(), ip });
const fonts = new URL("../../../../packages/shared/src/cnc/lighten/fonts/", import.meta.url).pathname;
const goodFont = (): Uint8Array => new Uint8Array(readFileSync(join(fonts, "RussoOne-Regular.ttf")));
const item = (over: Partial<TextItem> = {}): TextItem => ({ text: "5090", mode: "engraved", height: 6, at: [10, 1], angleDeg: 0, depth: 0.02, font: "brand", ...over });

describe("tube vendor setting (mentor PIN)", () => {
  test("the default is WCP, the PIN is needed to change it, and the next get shows it", async () => {
    await repo.saveSettings(DEFAULT_FIT_OFFSETS, {}, "test");
    expect((await caller("8.8.8.1").cnc.settings.get()).tubeVendor).toBe("wcp_punched");
    const input = { fitOffsets: DEFAULT_FIT_OFFSETS, speed: {}, by: "Mentor Sam", tubeVendor: "swyft_grid_bearing" as const };
    await expect(caller("8.8.8.1").cnc.settings.set({ ...input, pin: "wrong" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect((await caller("8.8.8.1").cnc.settings.get()).tubeVendor).toBe("wcp_punched");
    const out = await caller("8.8.8.2").cnc.settings.set({ ...input, pin: PIN });
    expect(out.tubeVendor).toBe("swyft_grid_bearing");
    expect((await caller("8.8.8.2").cnc.settings.get()).tubeVendor).toBe("swyft_grid_bearing");
    // a save that names no vendor leaves it alone; an unknown vendor is refused
    await caller("8.8.8.2").cnc.settings.set({ fitOffsets: DEFAULT_FIT_OFFSETS, speed: {}, by: "Mentor Sam", pin: PIN });
    expect((await caller("8.8.8.2").cnc.settings.get()).tubeVendor).toBe("swyft_grid_bearing");
    await expect(caller("8.8.8.2").cnc.settings.set({ ...input, tubeVendor: "rev_maxtube" as never, pin: PIN })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await caller("8.8.8.2").cnc.settings.set({ ...input, tubeVendor: "wcp_punched", pin: PIN });
    expect((await repo.getSettings()).tubeVendor).toBe("wcp_punched");
  });
});

describe("server keeps the text whitelist and the new fields", () => {
  const spec = (texts: unknown): unknown => ({ ...defaultTubeSpec("2x1", 30), faces: defaultTubeSpec("2x1", 30).faces.map((f) => (f.face === "top" ? { ...f, texts } : f)) });
  const t = { text: "5090", mode: "through", height: 1, at: [15, 1], angleDeg: 0, depth: 0.02 };
  test("tube.submit refuses bad characters, bad fonts, a bad clear zone and bad plug faces before anything is queued", async () => {
    for (const bad of [{ ...t, text: "<script>" }, { ...t, text: "5090\n" }, { ...t, font: "comic_sans" }, { ...t, clearMargin: 5 }, { ...t, orientation: "diagonal" }]) {
      await expect(caller("8.8.8.3").cnc.tube.submit({ spec: spec([bad]) as TubeSpec })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }
    const plugBad = { ...defaultTubeSpec("2x1", 30), plugs: { start: { on: true, faces: ["lid"], bolts: 2 } } };
    await expect(caller("8.8.8.3").cnc.tube.submit({ spec: plugBad as unknown as TubeSpec })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(tubeSpecSchema.safeParse(spec([{ ...t, font: "bebas_neue", orientation: "across", clearMargin: 0.5 }])).success).toBe(true);
  });
});

describe("the team's own brand font (data volume)", () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "brand-font-"));
    await mkdir(join(dir, "fonts"));
    resetBrandFontForTests();
  });
  afterAll(async () => {
    resetBrandFontForTests();
    await rm(dir, { recursive: true, force: true });
  });
  const warnings: string[] = [];
  const load = () => loadBrandFont(dir, (m) => warnings.push(m));

  test("no file: the lookalike stays and nothing is logged", () => {
    expect(load()).toEqual({ status: "absent" });
    expect(brandFontIsReal()).toBe(false);
    expect(warnings).toEqual([]);
    expect(brandFontPath("/data/cnc")).toBe("/data/cnc/fonts/brand.ttf");
  });

  test("a bad file is refused with a log line, never throws, and the lookalike is still used", async () => {
    await writeFile(join(dir, "fonts", "brand.ttf"), new Uint8Array(5000).map((_, i) => (i * 7) % 253));
    const r = load();
    expect(r.status).toBe("rejected");
    expect(brandFontIsReal()).toBe(false);
    expect(warnings.length).toBe(1);
    expect(buildText(item()).problems).toEqual([]);
    // unchanged file: no second log line, and the SAME answer (a rejected file is not reported as loaded)
    expect(load()).toEqual(r);
    expect(load()).toEqual(r);
    expect(load().status).toBe("rejected");
    expect(brandFontIsReal()).toBe(false);
    expect(warnings.length).toBe(1);
  });

  test("a good file keeps answering loaded with its size, and a symlink or oversize file keeps answering rejected on repeat calls", async () => {
    await writeFile(join(dir, "fonts", "brand.ttf"), goodFont());
    const first = load();
    expect(first.status).toBe("loaded");
    expect(load()).toEqual(first);
    await rm(join(dir, "fonts", "brand.ttf"));
    await writeFile(join(dir, "fonts", "brand.ttf"), new Uint8Array(4 * 1024 * 1024 + 10));
    const big = load();
    expect(big).toEqual({ status: "rejected", error: "file too big" });
    expect(load()).toEqual(big);
    await rm(join(dir, "fonts", "brand.ttf"));
  });

  test("a real font file is picked up, used by the generator for the brand entry, and removing it goes back", async () => {
    const lookalike = JSON.stringify(buildText(item({ height: 5 })).region);
    await writeFile(join(dir, "fonts", "brand.ttf"), goodFont());
    expect(load().status).toBe("loaded");
    expect(brandFontIsReal()).toBe(true);
    expect(JSON.stringify(buildText(item({ height: 5 })).region)).not.toBe(lookalike);
    // the tube generator (runGeneratorHere with the real fns) reads the volume itself
    await rm(join(dir, "fonts", "brand.ttf"));
    expect(load()).toEqual({ status: "absent" });
    expect(brandFontIsReal()).toBe(false);
    expect(JSON.stringify(buildText(item({ height: 5 })).region)).toBe(lookalike);
  });

  test("a symlink or a folder in its place is ignored (no following of links)", async () => {
    await writeFile(join(dir, "real.ttf"), goodFont());
    await symlink(join(dir, "real.ttf"), join(dir, "fonts", "brand.ttf"));
    const r = load();
    expect(r.status).toBe("rejected");
    expect(brandFontIsReal()).toBe(false);
    await rm(join(dir, "fonts", "brand.ttf"));
  });

  test("runGeneratorHere loads <CNC_DATA_DIR>/fonts/brand.ttf on its own", async () => {
    const root = process.env.CNC_DATA_DIR!;
    await mkdir(join(root, "fonts"), { recursive: true });
    resetBrandFontForTests();
    const base = defaultTubeSpec("2x1", 30);
    const spec: TubeSpec = { ...base, faces: base.faces.map((f) => (f.face === "top" ? { ...f, texts: [{ ...item({ text: "5", mode: "through" as const, height: 0.9, at: [15, 1], orientation: "along" as const, font: "brand" }) }] } : f)) };
    const tooSmallForLookalike = runGeneratorHere({ kind: "tube", spec });
    expect(tooSmallForLookalike.result.issues.some((i) => i.code === "text_small")).toBe(true); // Cinzel Black needs 5.975 in through
    await writeFile(join(root, "fonts", "brand.ttf"), goodFont());
    try {
      // the real font gets the same measured floor (only the lookalike's table exists), but it has loaded:
      runGeneratorHere({ kind: "tube", spec });
      expect(brandFontIsReal()).toBe(true);
    } finally {
      await rm(join(root, "fonts", "brand.ttf"));
      runGeneratorHere({ kind: "tube", spec });
      expect(brandFontIsReal()).toBe(false);
    }
  });
});
