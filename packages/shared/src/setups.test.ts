import { describe, expect, test } from "bun:test";
import { decodeSetupParams, encodeSetupParams, setupDataSchema, setupNameSchema, setupCapMessage, SETUP_MAX_PER_TOOL, SETUP_TOOLS } from "./setups";

describe("setup schema and link encoding", () => {
  test("round trip through the link encoding, including unicode and nested rows", () => {
    const params = { motorId: "neo", count: 4, on: true, note: "Dräiv ✓", rows: [{ name: "Frame", w: 24.5 }], none: null };
    expect(decodeSetupParams(encodeSetupParams(params))).toEqual(params);
  });
  test("garbage in a link gives null, not a throw", () => {
    const warn = console.warn;
    console.warn = () => undefined;
    try {
      expect(decodeSetupParams("!!!not base64")).toBeNull();
      expect(decodeSetupParams(encodeSetupParams({}).slice(0, 1) + "abc")).toBeNull();
    } finally {
      console.warn = warn;
    }
  });
  test("every tool has a schema branch; unknown tools are rejected", () => {
    for (const tool of SETUP_TOOLS) expect(setupDataSchema.safeParse({ tool, params: { a: 1 } }).success).toBe(true);
    expect(setupDataSchema.safeParse({ tool: "nope", params: {} }).success).toBe(false);
  });
  test("non-finite numbers, huge strings and oversize payloads are rejected", () => {
    expect(setupDataSchema.safeParse({ tool: "power", params: { a: Number.POSITIVE_INFINITY } }).success).toBe(false);
    expect(setupDataSchema.safeParse({ tool: "power", params: { a: "x".repeat(501) } }).success).toBe(false);
    const big: Record<string, string[]> = {};
    for (let i = 0; i < 100; i++) big[`k${i}`] = Array.from({ length: 200 }, () => "x".repeat(40));
    expect(setupDataSchema.safeParse({ tool: "power", params: big }).success).toBe(false);
  });
  test("names are capped at 80 characters and cannot be empty", () => {
    expect(setupNameSchema.safeParse("x".repeat(80)).success).toBe(true);
    expect(setupNameSchema.safeParse("x".repeat(81)).success).toBe(false);
    expect(setupNameSchema.safeParse("   ").success).toBe(false);
  });
  test("per-tool cap is 300 and the refusal is plain", () => {
    expect(SETUP_MAX_PER_TOOL).toBe(300);
    expect(setupCapMessage(299)).toBeNull();
    expect(setupCapMessage(300)).toContain("300 saved setups");
  });
});
