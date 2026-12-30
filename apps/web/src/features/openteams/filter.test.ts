import { describe, expect, test } from "bun:test";
import type { OpenTeam } from "@frckickoff/shared";
import { ago, filterTeams } from "./filter";

const team = (number: number, name: string, michigan: boolean, kinds: Array<"cad" | "code">, hasPictures = false): OpenTeam => ({
  key: `t${number}`,
  season: "2027",
  repos: number === 5090 ? [{ kind: "code", url: "https://github.com/x/2027", label: "x/2027" }] : [],
  teams: [{ number, name, place: michigan ? "Trenton, Michigan" : "Austin, Texas", michigan }],
  thread: { id: number, url: "https://x/", title: "2027 Build Thread", startedAt: "", lastPostAt: "", posts: 1, hasPictures, links: kinds.map((kind) => ({ kind, url: `https://x/${kind}`, label: kind })) },
});
const all = [team(5090, "TorqueNados", true, ["cad"], true), team(3847, "Spectrum", false, ["cad", "code"])];
const ids = (f: Partial<Parameters<typeof filterTeams>[1]>) => filterTeams(all, { text: "", michigan: false, kinds: [], ...f }).map((t) => t.teams[0]?.number);

describe("team filters", () => {
  test("by number, name, place, Michigan and what they share", () => {
    expect(ids({})).toEqual([5090, 3847]);
    expect(ids({ text: "50" })).toEqual([5090]);
    expect(ids({ text: "spec tex" })).toEqual([3847]);
    expect(ids({ michigan: true })).toEqual([5090]);
    expect(ids({ kinds: ["cad", "code"] })).toEqual([5090, 3847]);
    expect(ids({ kinds: ["photos"] })).toEqual([5090]);
  });
  test("time since", () => {
    const now = Date.parse("2026-12-29T12:00:00Z");
    expect(ago("2026-12-29T11:59:30Z", now)).toBe("just now");
    expect(ago("2026-12-29T11:00:00Z", now)).toBe("1 hour ago");
    expect(ago("2026-12-19T12:00:00Z", now)).toBe("10 days ago");
  });
});
