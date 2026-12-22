import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, existsSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { env } from "../config/env";
import { MAX_WRONG_CODES, checkTeamCode, resetWrongCodes } from "./auth";
import { handleStrategyApi } from "./http";
import { deletePhotoFiles, photoPath } from "./photos";
import { appRouter } from "../trpc/router";

const CODE = "kestrel-42";
const IP = "203.0.113.7";
let dir = "";

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "strategy-test-"));
  env.STRATEGY_DATA_DIR = dir;
  env.TEAM_EDIT_CODE = undefined;
  resetWrongCodes();
});
afterEach(() => {
  env.TEAM_EDIT_CODE = undefined;
  rmSync(dir, { recursive: true, force: true });
});

describe("team code", () => {
  test("no code configured: everything is allowed, as before", () => {
    expect(checkTeamCode(null, IP)).toBeNull();
    expect(checkTeamCode("anything", IP)).toBeNull();
  });

  test("code configured: none = 401, wrong = 403, right = allowed", () => {
    env.TEAM_EDIT_CODE = CODE;
    expect(checkTeamCode(null, IP)?.status).toBe(401);
    expect(checkTeamCode("", IP)?.status).toBe(401);
    expect(checkTeamCode("kestrel-43", IP)?.status).toBe(403);
    expect(checkTeamCode(`${CODE} `, IP)?.status).toBe(403);
    expect(checkTeamCode(CODE, IP)).toBeNull();
  });

  test("too many wrong codes from one IP: 429, other IPs unaffected", () => {
    env.TEAM_EDIT_CODE = CODE;
    for (let i = 0; i < MAX_WRONG_CODES; i++) expect(checkTeamCode("nope", IP)?.status).toBe(403);
    expect(checkTeamCode("nope", IP)?.status).toBe(429);
    expect(checkTeamCode(CODE, IP)?.status).toBe(429);
    expect(checkTeamCode(CODE, "198.51.100.1")).toBeNull();
  });

  test("the window expires", () => {
    env.TEAM_EDIT_CODE = CODE;
    const t0 = 1_000_000;
    for (let i = 0; i < MAX_WRONG_CODES; i++) checkTeamCode("nope", IP, t0);
    expect(checkTeamCode(CODE, IP, t0 + 1000)?.status).toBe(429);
    expect(checkTeamCode(CODE, IP, t0 + 11 * 60 * 1000)).toBeNull();
  });

  const upload = (headers: Record<string, string>, query = "") => {
    const form = new FormData();
    form.append("file", new File([new Uint8Array([1, 2, 3])], "x.jpg"));
    return handleStrategyApi(new Request(`http://x/api/strategy/photo${query}`, { method: "POST", body: form, headers }), new URL(`http://x/api/strategy/photo${query}`), IP);
  };

  test("upload: no code 401, wrong code 403, right code gets past the gate", async () => {
    env.TEAM_EDIT_CODE = CODE;
    expect((await upload({}, "?item=x")).status).toBe(401);
    expect((await upload({ "x-team-code": "wrong" }, "?item=x")).status).toBe(403);
    // Right code: the gate lets it through, and it then stops on the missing prototype id (400), before any database use.
    const ok = await upload({ "x-team-code": CODE }, "?item=not-a-uuid");
    expect(ok.status).toBe(400);
    expect(((await ok.json()) as { error: string }).error).toContain("prototype id");
  });

  test("upload with no code configured reaches the normal checks", async () => {
    expect((await upload({}, "?item=not-a-uuid")).status).toBe(400);
  });

  test("auth endpoint reports whether a code is needed and checks one", async () => {
    const call = (method: string, headers: Record<string, string> = {}) =>
      handleStrategyApi(new Request("http://x/api/strategy/auth", { method, headers }), new URL("http://x/api/strategy/auth"), IP);
    expect(await (await call("GET")).json()).toEqual({ required: false });
    env.TEAM_EDIT_CODE = CODE;
    expect(await (await call("GET")).json()).toEqual({ required: true });
    expect((await call("POST", { "x-team-code": "bad" })).status).toBe(403);
    expect((await call("POST", { "x-team-code": CODE })).status).toBe(200);
  });

  test("removing a photo through tRPC needs the code too (stops before the database)", async () => {
    env.TEAM_EDIT_CODE = CODE;
    const ids = { itemId: "11111111-1111-4111-8111-111111111111", photoId: "22222222-2222-4222-8222-222222222222" };
    const noCode = appRouter.createCaller({ resHeaders: new Headers(), ip: IP });
    await expect(noCode.strategy.removePhoto(ids)).rejects.toMatchObject({ code: "FORBIDDEN" });
    const wrong = appRouter.createCaller({ resHeaders: new Headers(), ip: IP, teamCode: "wrong" });
    await expect(wrong.strategy.removePhoto(ids)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("photo files", () => {
  const ID = "0f8fad5b-d9cb-469f-a165-70867728950e";
  const get = (id: string) => handleStrategyApi(new Request(`http://x/api/strategy/photo/${id}.jpg`), new URL(`http://x/api/strategy/photo/${id}.jpg`), IP);

  test("GET serves a stored photo as image/jpeg with nosniff", async () => {
    mkdirSync(join(dir, "photos"), { recursive: true });
    writeFileSync(photoPath(ID), new Uint8Array([0xff, 0xd8, 0xff, 0xd9]));
    const res = await get(ID);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]));
  });

  test("GET only accepts uuid-shaped ids: traversal, dashes-only, wrong length, non-hex all 404", async () => {
    mkdirSync(join(dir, "photos"), { recursive: true });
    writeFileSync(join(dir, "secret.jpg"), "secret");
    for (const bad of ["..%2fsecret", "../secret", "-".repeat(36), "0f8fad5b-d9cb-469f-a165-70867728950g", "0f8fad5b-d9cb-469f-a165-70867728950", ID.toUpperCase()]) {
      expect((await get(bad)).status).toBe(404);
    }
    expect((await get(ID)).status).toBe(404); // valid shape, no such file
  });

  test("deletePhotoFiles removes the files and ignores anything that is not a uuid", async () => {
    mkdirSync(join(dir, "photos"), { recursive: true });
    writeFileSync(photoPath(ID), "x");
    writeFileSync(join(dir, "keep.jpg"), "keep");
    await deletePhotoFiles([ID, "../keep", "not-an-id"]);
    expect(existsSync(photoPath(ID))).toBe(false);
    expect(existsSync(join(dir, "keep.jpg"))).toBe(true);
  });
});
