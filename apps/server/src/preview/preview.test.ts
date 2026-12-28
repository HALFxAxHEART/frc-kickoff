import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { inArray } from "drizzle-orm";
import { db, schema } from "@frckickoff/db";
import { PRIVATE_SETUP_TOOLS } from "@frckickoff/shared";
import { env, previewCodeFromEnv, previewPieceFromEnv } from "../config/env";
import { appRouter } from "../trpc/router";
import { MAX_WRONG_PREVIEW_CODES, PREVIEW_WINDOW_MS, checkPreviewCode, resetPreviewAttempts } from "./gate";

const CODE = "heron-3172";
const IP = "203.0.113.9";
const PIECE = { name: "Test piece", halfLengthIn: 5, halfWidthIn: 3, weightLb: 1, stiffnessNPerM: 10000, gripMu: 1, carpetMu: 0.5 };
const call = (previewCode: string | null, ip = IP) => appRouter.createCaller({ resHeaders: new Headers(), ip, previewCode });
const codeOf = (p: Promise<unknown>) => p.then(() => "allowed", (e: { code?: string }) => e.code ?? "error");

beforeEach(async () => {
  env.PREVIEW_CODE = CODE;
  env.PREVIEW_PIECE = PIECE;
  resetPreviewAttempts();
  await db.delete(schema.simSetups).where(inArray(schema.simSetups.tool, [...PRIVATE_SETUP_TOOLS, "arm"]));
});
afterAll(() => {
  env.PREVIEW_CODE = undefined;
  env.PREVIEW_PIECE = undefined;
});

describe("preview lock", () => {
  test("no PREVIEW_CODE on the server: closed, whatever is sent", async () => {
    env.PREVIEW_CODE = undefined;
    expect(checkPreviewCode(null, IP)).toBe("closed");
    expect(checkPreviewCode("", IP)).toBe("closed");
    expect(checkPreviewCode("anything", IP)).toBe("closed");
    expect(await codeOf(call("anything").preview.access())).toBe("FORBIDDEN");
    expect(await codeOf(call(null).preview.access())).not.toBe("allowed");
  });

  test("an empty or short PREVIEW_CODE counts as not set", () => {
    expect(previewCodeFromEnv(undefined)).toBeUndefined();
    expect(previewCodeFromEnv("   ")).toBeUndefined();
    expect(previewCodeFromEnv("abc")).toBeUndefined();
    expect(previewCodeFromEnv(" heron-3172 ")).toBe(CODE);
  });

  test("no piece on the server: closed even with the right code; a broken piece counts as none", async () => {
    env.PREVIEW_PIECE = undefined;
    expect(await codeOf(call(CODE).preview.access())).toBe("FORBIDDEN");
    expect(previewPieceFromEnv(undefined)).toBeUndefined();
    expect(previewPieceFromEnv("{oops")).toBeUndefined();
    expect(previewPieceFromEnv(JSON.stringify({ ...PIECE, weightLb: -1 }))).toBeUndefined();
    expect(previewPieceFromEnv(JSON.stringify(PIECE))).toEqual(PIECE);
  });

  test("none, wrong and right codes", async () => {
    expect(await codeOf(call(null).preview.access())).toBe("UNAUTHORIZED");
    expect(await codeOf(call("").preview.access())).toBe("UNAUTHORIZED");
    expect(await codeOf(call("heron-3173").preview.access())).toBe("FORBIDDEN");
    expect(await codeOf(call(CODE.slice(0, -1)).preview.access())).toBe("FORBIDDEN");
    expect((await call(CODE).preview.access()).halfLengthIn).toBe(5);
  });

  test("the team edit code is a different code", async () => {
    env.TEAM_EDIT_CODE = "team-code-1";
    try {
      expect(await codeOf(call("team-code-1").preview.access())).toBe("FORBIDDEN");
    } finally {
      env.TEAM_EDIT_CODE = undefined;
    }
  });

  test("too many wrong codes: limited, even with the right one, until the window passes; other addresses fine", () => {
    let now = 1_000_000;
    resetPreviewAttempts(() => now);
    for (let i = 0; i < MAX_WRONG_PREVIEW_CODES; i++) expect(checkPreviewCode("nope", IP)).toBe("wrong");
    expect(checkPreviewCode(CODE, IP)).toBe("limited");
    expect(checkPreviewCode(CODE, "198.51.100.2")).toBe("ok");
    now += PREVIEW_WINDOW_MS + 1;
    expect(checkPreviewCode(CODE, IP)).toBe("ok");
  });
});

describe("saved preview setups", () => {
  const data = { tool: "previewintake" as const, params: { lab: { driveFtPerSec: 5 } } };
  const make = async () => (await call(CODE).simSetups.create({ name: "secret layout", data }))!;
  const publicSetup = async () => (await call(null).simSetups.create({ name: "open arm", data: { tool: "arm", params: {} } }))!;

  test("unlocked can save and read them back", async () => {
    const row = await make();
    expect((await call(CODE).simSetups.list({ tool: "previewintake" })).map((r) => r.id)).toEqual([row.id]);
    expect((await call(CODE).simSetups.get({ id: row.id })).name).toBe("secret layout");
    expect((await call(CODE).simSetups.list({})).some((r) => r.id === row.id)).toBe(true);
  });

  for (const [who, code, closed] of [
    ["no code", null, false],
    ["a wrong code", "wrong-code", false],
    ["the server closed", CODE, true],
  ] as const) {
    test(`with ${who}, nothing about them comes out or changes`, async () => {
      const row = await make();
      const open = await publicSetup();
      if (closed) env.PREVIEW_CODE = undefined;
      const api = call(code).simSetups;
      const all = await api.list({});
      expect(all.map((r) => r.id)).toContain(open.id);
      expect(JSON.stringify(all)).not.toContain("secret layout");
      expect(JSON.stringify(all)).not.toContain("previewintake");
      expect(await codeOf(api.list({ tool: "previewintake" }))).not.toBe("allowed");
      expect(await codeOf(api.get({ id: row.id }))).toBe("NOT_FOUND");
      expect(await codeOf(api.update({ id: row.id, name: "changed" }))).toBe("NOT_FOUND");
      expect(await codeOf(api.duplicate({ id: row.id }))).toBe("NOT_FOUND");
      expect(await codeOf(api.create({ name: "x", data }))).not.toBe("allowed");
      await api.delete({ id: row.id });
      env.PREVIEW_CODE = CODE;
      resetPreviewAttempts();
      expect((await call(CODE).simSetups.get({ id: row.id })).name).toBe("secret layout");
    });
  }

  test("ordinary setups still work without any code", async () => {
    env.PREVIEW_CODE = undefined;
    const row = await publicSetup();
    await call(null).simSetups.delete({ id: row.id });
    expect(await call(null).simSetups.list({ tool: "arm" })).toEqual([]);
  });
});
