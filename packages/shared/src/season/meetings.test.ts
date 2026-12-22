import { describe, expect, test } from "bun:test";
import { hasMeetingTimes, meetingFor, nextMeeting, type MeetingData } from "./meetings";

// Made-up schedule: the team's real times are not in this public repository.
const data: MeetingData = {
  weekly: { 2: { label: "evening", hours: 2 }, 5: { label: "evening", hours: 4 } }, // Tue, Fri
  extra: { "2027-01-09": { label: "kickoff", hours: 6 } },
  noMeetingRanges: [{ start: "2027-03-01", end: "2027-03-07", why: "break" }],
  dayPlans: { "2027-01-09": ["build", "business", "code", "team"] },
};

describe("meetings", () => {
  test("weekly pattern", () => {
    expect(meetingFor("2027-01-12", data)?.hours).toBe(2); // Tue
    expect(meetingFor("2027-01-13", data)).toBeNull(); // Wed
    expect(meetingFor("2027-01-15", data)?.hours).toBe(4); // Fri
  });
  test("extra days, no-meeting ranges and the end of the season", () => {
    expect(meetingFor("2027-01-09", data)?.label).toBe("kickoff");
    expect(meetingFor("2027-03-02", data)).toBeNull();
    expect(meetingFor("2027-04-16", data)?.hours).toBe(4); // last Friday before the season's last meeting
    expect(meetingFor("2027-04-20", data)).toBeNull(); // after the season
  });
  test("next meeting, with its plan when one is written", () => {
    const first = nextMeeting("2026-12-22", data);
    expect(first?.date).toBe("2027-01-09");
    expect(first?.daysUntil).toBe(18);
    expect(first?.plan?.[3]).toBe("team");
    expect(nextMeeting("2027-01-13", data)).toEqual({ date: "2027-01-15", daysUntil: 2, label: "evening", plan: null });
    expect(nextMeeting("2027-02-27", data)?.date).toBe("2027-03-09");
  });
  test("no meeting after the season", () => {
    expect(nextMeeting("2027-04-20", data)).toBeNull();
  });
  test("the committed data is empty, and that is reported as no meeting times", () => {
    expect(hasMeetingTimes()).toBe(false);
    expect(hasMeetingTimes(data)).toBe(true);
    expect(nextMeeting("2026-12-22")).toBeNull();
  });
});
