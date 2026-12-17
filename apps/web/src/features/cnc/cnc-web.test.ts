import { describe, expect, test } from "bun:test";
import { TRPCClientError } from "@trpc/client";
import { SERVER_PROBLEM, friendlyError, isNotFound } from "./errors";
import { MAX_REMEMBERED, readMyJobs, rememberJob } from "./myJobs";
import { runTimeText } from "./types";

function fakeStorage(): Pick<Storage, "getItem" | "setItem"> & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
}
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

describe("my jobs list (this browser only)", () => {
  test("newest first, no duplicates, capped, junk ignored", () => {
    const s = fakeStorage();
    expect(readMyJobs(s)).toEqual([]);
    rememberJob(uuid(1), s);
    rememberJob(uuid(2), s);
    expect(rememberJob(uuid(1), s)).toEqual([uuid(1), uuid(2)]);
    for (let i = 10; i < 10 + MAX_REMEMBERED + 5; i++) rememberJob(uuid(i), s);
    expect(readMyJobs(s).length).toBe(MAX_REMEMBERED);
    s.data.set("cnc-my-jobs", JSON.stringify([uuid(5), "../etc/passwd", 7, { a: 1 }]));
    expect(readMyJobs(s)).toEqual([uuid(5)]);
    s.data.set("cnc-my-jobs", "not json");
    expect(readMyJobs(s)).toEqual([]);
  });
});

describe("error words", () => {
  test("a server fault is one fixed sentence; the visitor's own mistakes keep their words", () => {
    const server = new TRPCClientError("Failed query: select * from cnc_jobs where ...", { result: { error: { message: "x", code: -32603, data: { code: "INTERNAL_SERVER_ERROR", httpStatus: 500 } } } });
    expect(friendlyError(server)).toBe(SERVER_PROBLEM);
    expect(friendlyError(new Error("Unexpected token < in JSON"))).toBe(SERVER_PROBLEM);
    const pin = new TRPCClientError("That PIN is not right.", { result: { error: { message: "That PIN is not right.", code: -32003, data: { code: "FORBIDDEN", httpStatus: 403 } } } });
    expect(friendlyError(pin)).toBe("That PIN is not right.");
    const missing = new TRPCClientError("Job not found", { result: { error: { message: "Job not found", code: -32004, data: { code: "NOT_FOUND", httpStatus: 404 } } } });
    expect(isNotFound(missing)).toBe(true);
    expect(isNotFound(server)).toBe(false);
  });
});

describe("page copy", () => {
  test("run time never says 'about under'", () => {
    expect(runTimeText(0.4)).toBe("under 1 min");
    expect(runTimeText(12)).toBe("about 12 min");
    expect(runTimeText(139)).toBe("about 2 h 19 min");
  });
});
