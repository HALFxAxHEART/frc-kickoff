import { describe, expect, test } from "bun:test";
import {
  addDays,
  buildWeekNumber,
  countdowns,
  dayNumber,
  daysBetween,
  formatDay,
  formatRange,
  localDateString,
  parseBold,
  preseasonTasksThisWeek,
  seasonPhase,
  weekBounds,
  weekFor,
  weekday,
} from "./calendar";
import { KICKOFF_DATE, MILESTONES, WEEKS } from "./2027";

describe("date maths", () => {
  test("Dec 22 2026 is 18 days before kickoff (9 days left in December + 9)", () => {
    expect(daysBetween("2026-12-22", KICKOFF_DATE)).toBe(18);
  });
  test("crosses a leap-free year end and month ends", () => {
    expect(daysBetween("2027-02-28", "2027-03-01")).toBe(1);
    expect(daysBetween("2026-12-31", "2027-01-01")).toBe(1);
    expect(addDays("2027-01-31", 1)).toBe("2027-02-01");
    expect(addDays("2027-03-01", -1)).toBe("2027-02-28");
  });
  test("weekday: Jan 9 2027 is a Saturday, Jan 11 a Monday", () => {
    expect(weekday("2027-01-09")).toBe(6);
    expect(weekday("2027-01-11")).toBe(1);
    expect(formatDay("2027-01-09")).toBe("Sat Jan 9");
  });
  test("rejects dates that do not exist", () => {
    expect(() => dayNumber("2027-02-30")).toThrow();
    expect(() => dayNumber("Jan 9")).toThrow();
  });
  test("local date string uses the local calendar day", () => {
    expect(localDateString(new Date(2027, 0, 9, 23, 59))).toBe("2027-01-09");
    expect(localDateString(new Date(2027, 0, 9, 0, 1))).toBe("2027-01-09");
  });
  test("range text", () => {
    expect(formatRange("2027-03-19", "2027-03-21")).toBe("Mar 19-21");
    expect(formatRange("2027-03-30", "2027-04-03")).toBe("Mar 30 - Apr 3");
    expect(formatRange("2027-01-09", "2027-01-09")).toBe("Jan 9");
  });
});

describe("build weeks", () => {
  test("no week before kickoff, week 0 on kickoff weekend, week 1 from Monday Jan 11", () => {
    expect(buildWeekNumber("2027-01-08")).toBeNull();
    expect(buildWeekNumber("2027-01-09")).toBe(0);
    expect(buildWeekNumber("2027-01-10")).toBe(0);
    expect(buildWeekNumber("2027-01-11")).toBe(1);
    expect(buildWeekNumber("2027-01-17")).toBe(1);
    expect(buildWeekNumber("2027-01-18")).toBe(2);
  });
  test("Feb 20 (robot done) is the end of Build Week 6; Mar 15 starts week 10", () => {
    expect(buildWeekNumber("2027-02-20")).toBe(6);
    expect(buildWeekNumber("2027-02-22")).toBe(7);
    expect(buildWeekNumber("2027-03-15")).toBe(10);
  });
  test("the computed number agrees with the plan's own week names", () => {
    for (const w of WEEKS) {
      const n = /^(?:Build )?Week (\d+)/.exec(w.name);
      if (n) expect(buildWeekNumber(w.start)).toBe(Number(n[1]));
    }
  });
  test("weeks cover every day from kickoff to Apr 30 with no gap or overlap", () => {
    expect(WEEKS[0]?.start).toBe(KICKOFF_DATE);
    for (let i = 1; i < WEEKS.length; i++) {
      expect(daysBetween(WEEKS[i - 1]?.end ?? "", WEEKS[i]?.start ?? "")).toBe(1);
    }
    expect(weekFor("2027-01-23")?.name).toBe("Build Week 2 ★");
    expect(weekFor("2027-02-20")?.name).toBe("Build Week 6");
    expect(weekFor("2026-12-22")).toBeNull();
    expect(weekFor("2027-05-01")).toBeNull();
  });
  test("phase", () => {
    expect(seasonPhase("2026-12-22")).toBe("preseason");
    expect(seasonPhase("2027-01-09")).toBe("kickoff-weekend");
    expect(seasonPhase("2027-01-11")).toBe("build");
    expect(seasonPhase("2027-04-30")).toBe("build");
    expect(seasonPhase("2027-05-01")).toBe("over");
  });
});

describe("countdowns", () => {
  test("from Dec 22: kickoff 18 days, Jackson 87, Saline 100", () => {
    const rows = countdowns("2026-12-22");
    expect(rows.map((r) => r.key)).toEqual(["kickoff", "robot-done", "jackson", "saline", "states"]);
    expect(rows.find((r) => r.key === "kickoff")?.daysUntil).toBe(18);
    // Dec 22 -> Jan 9 = 18, Jan 9 -> Mar 19 = 22 + 28 + 19 = 69  => 87
    expect(rows.find((r) => r.key === "jackson")?.daysUntil).toBe(87);
    // Mar 19 -> Apr 1 = 13  => 100
    expect(rows.find((r) => r.key === "saline")?.daysUntil).toBe(100);
    expect(rows.every((r) => r.state === "upcoming")).toBe(true);
  });
  test("an event is 'now' on day 2 and 'done' after the last day", () => {
    const jackson = (d: string) => countdowns(d).find((r) => r.key === "jackson");
    expect(jackson("2027-03-19")?.state).toBe("today");
    expect(jackson("2027-03-20")?.state).toBe("now");
    expect(jackson("2027-03-21")?.state).toBe("now");
    expect(jackson("2027-03-22")?.state).toBe("done");
  });
});

describe("pre-season week", () => {
  test("week bounds: Tue Dec 22 2026 -> Mon Dec 21 .. Sun Dec 27", () => {
    expect(weekBounds("2026-12-22")).toEqual({ start: "2026-12-21", end: "2026-12-27" });
    expect(weekBounds("2026-12-21")).toEqual({ start: "2026-12-21", end: "2026-12-27" });
    expect(weekBounds("2026-12-27")).toEqual({ start: "2026-12-21", end: "2026-12-27" });
  });
  test("tasks running that week", () => {
    const names = preseasonTasksThisWeek("2026-12-22").map((t) => t.name);
    expect(names).toContain("Pre-buy half-field lumber (plywood, 2x4s, screws) + line up parent volunteers");
    expect(names).toContain("Scout app: season-independent updates");
    // ended Dec 13 / Dec 20
    expect(names).not.toContain("Strategy training: analyze past games");
    expect(names).not.toContain("Shop cleanup + organization");
  });
});

describe("plan text", () => {
  test("parseBold splits <b> pieces", () => {
    expect(parseBold("a <b>b</b> c")).toEqual([
      { text: "a ", bold: false },
      { text: "b", bold: true },
      { text: " c", bold: false },
    ]);
    expect(parseBold("plain")).toEqual([{ text: "plain", bold: false }]);
    expect(parseBold("<b>only</b>")).toEqual([{ text: "only", bold: true }]);
  });
  test("every milestone is a real date inside the season", () => {
    for (const m of MILESTONES) {
      expect(daysBetween(KICKOFF_DATE, m.date)).toBeGreaterThanOrEqual(0);
      expect(daysBetween(m.date, "2027-04-30")).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("public season file", () => {
  test("has no meeting places, times or mentor rows (those live in 2027-private.ts)", async () => {
    const pub = await Bun.file(new URL("./2027.ts", import.meta.url)).text();
    for (const word of ["Gerisch", "Southgate", "Mentor", "shop 5", "5-8", "5–8", "10-5"]) {
      expect(pub.includes(word)).toBe(false);
    }
  });
});
