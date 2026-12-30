import { describe, expect, test } from "bun:test";
import {
  SC_CHECKLIST,
  scBusReports,
  scClassicFrameBits,
  scDeviceLoad,
  scEmptyPlan,
  scFdFrameMicros,
  scFrameLoadPct,
  scMotorCount,
  scNextId,
  scParsePlan,
  scPlanIssues,
  scProgress,
  scSearch,
  scSwervePlan,
  type ScDevice,
  type ScPlan,
} from "./systemcore";

const dev = (over: Partial<ScDevice>): ScDevice => ({ id: "a", name: "", type: "talonfx", canId: 1, bus: "S1", fps: null, follows: null, ...over });
const plan = (devices: ScDevice[], modes: Partial<ScPlan["modes"]> = {}): ScPlan => ({ modes: { ...scEmptyPlan().modes, ...modes }, devices });
const messages = (p: ScPlan, level: "error" | "warn") => scPlanIssues(p).filter((i) => i.level === level).map((i) => i.message);

describe("CAN frame maths", () => {
  test("classic 8 byte extended frame: 131 bits plus 29 stuff bits", () => {
    expect(scClassicFrameBits(8)).toBe(160);
    expect(scClassicFrameBits(0)).toBe(80);
  });
  test("FD 8 byte frame: 56 us of arbitration plus 114 bits at 5 Mbps", () => {
    expect(scFdFrameMicros(8)).toBeCloseTo(78.8, 6);
  });
  test("100 frames a second", () => {
    expect(scFrameLoadPct(100, false)).toBeCloseTo(1.6, 6);
    expect(scFrameLoadPct(100, true)).toBeCloseTo(0.788, 6);
  });
  test("a typed rate replaces the built-in figure", () => {
    expect(scDeviceLoad(dev({}), false)).toEqual({ pct: 4.1, basis: "ctre" });
    expect(scDeviceLoad(dev({ fps: 500 }), false).pct).toBeCloseTo(8, 6);
    expect(scDeviceLoad(dev({ type: "spark" }), false).pct).toBeCloseTo(3.2, 6);
  });
});

describe("swerve suggestion", () => {
  test("8 Talon FX + 4 CANcoders + Pigeon on classic can_s2 is 42.7 %", () => {
    const p = scSwervePlan();
    const s2 = scBusReports(p).find((r) => r.bus === "S2");
    expect(s2?.devices.length).toBe(13);
    expect(s2?.pct).toBeCloseTo(8 * 4.1 + 4 * 1.7 + 3.1, 6);
    expect(scMotorCount(p)).toBe(8);
    expect(scPlanIssues(p)).toEqual([]);
  });
  test("CANivore version is clean and uses FD figures", () => {
    const p = scSwervePlan("canivore");
    expect(scBusReports(p).find((r) => r.bus === "canivore")?.pct).toBeCloseTo(8 * 1.8 + 4 * 0.9 + 1.3, 6);
    expect(scPlanIssues(p)).toEqual([]);
  });
});

describe("warnings", () => {
  test("same type and ID on one bus is an error, on two buses it is fine", () => {
    expect(messages(plan([dev({}), dev({ id: "b" })]), "error").length).toBe(1);
    expect(scPlanIssues(plan([dev({}), dev({ id: "b", bus: "S3" })]))).toEqual([]);
    expect(messages(plan([dev({}), dev({ id: "b", type: "cancoder" })]), "warn").length).toBe(1);
  });
  test("ID above 62", () => {
    expect(messages(plan([dev({ canId: 63 })]), "error")[0]).toContain("63");
  });
  test("load limits: 18 Talon FX = 73.8 % warns, 23 = 94.3 % errors", () => {
    const many = (n: number) => plan(Array.from({ length: n }, (_, i) => dev({ id: `m${i}`, canId: i + 1 })));
    expect(messages(many(17), "warn")).toEqual([]);
    expect(messages(many(18), "warn")[0]).toContain("74 %");
    expect(messages(many(23), "error")[0]).toContain("94 %");
    expect(messages(many(19), "warn").some((m) => m.includes("rule preview"))).toBe(true);
  });
  test("unsupported combinations", () => {
    expect(messages(plan([dev({ type: "pdh" })], { S1: "fd5" }), "error")[0]).toContain("CAN 2.0");
    expect(messages(plan([dev({})], { S1: "fd5" }), "error")[0]).toContain("not supported");
    expect(messages(plan([], { S1: "ctrefd" }), "error")[0]).toContain("can_s2");
    expect(messages(plan([dev({ type: "spark", bus: "canivore" })]), "error").length).toBe(1);
    expect(messages(plan([dev({ bus: "S2" })], { S2: "ctrefd" }), "error")).toEqual([]);
  });
  test("follower on another bus", () => {
    const p = plan([dev({}), dev({ id: "b", canId: 2, bus: "S3", follows: "a" })]);
    expect(messages(p, "warn")[0]).toContain("follows");
  });
});

describe("storage and helpers", () => {
  test("a saved plan round-trips and bad data is rejected", () => {
    const p = scSwervePlan();
    expect(scParsePlan(JSON.stringify(p))).toEqual(p);
    expect(scParsePlan("not json")).toBeNull();
    expect(scParsePlan(JSON.stringify({ modes: {}, devices: [] }))).toBeNull();
  });
  test("next free ID", () => {
    expect(scNextId(scSwervePlan(), "talonfx", "S2")).toBe(9);
    expect(scNextId(scSwervePlan(), "talonfx", "S1")).toBe(1);
  });
  test("search needs every word", () => {
    expect(scSearch(["CAN bus dead", "USB stick"], "dead can", (s) => s)).toEqual(["CAN bus dead"]);
    expect(scSearch(["x"], "  ", (s) => s)).toEqual(["x"]);
  });
  test("progress, and task ids are unique", () => {
    const all = SC_CHECKLIST.flatMap((g) => g.tasks);
    expect(new Set(all.map((t) => t.id)).size).toBe(all.length);
    expect(scProgress(all.slice(0, 4), new Set(["before-1", "nope"]))).toEqual({ done: 1, total: 4, pct: 25 });
  });
});
