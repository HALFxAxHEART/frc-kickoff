// Team meetings and the plan for each day. PRIVATE: reads 2027-private.ts, so only import this where
// VITE_SHOW_MEETING_DETAILS is on (apps/web loads it with a flag-guarded dynamic import).

import { KICKOFF_DATE, LAST_MEETING } from "./2027";
import { DAY_PLANS, EXTRA_MEETINGS, NO_MEETING_RANGES, WEEKLY_MEETINGS, type Day } from "./2027-private";
import { addDays, daysBetween, weekday } from "./calendar";

export interface MeetingData {
  noMeetingRanges: Array<{ start: string; end: string; why: string }>;
  /** by weekday, 0 = Sunday */
  weekly: Record<number, { label: string; hours: number }>;
  /** by date */
  extra: Record<string, { label: string; hours: number }>;
  dayPlans: Record<string, Day>;
}

const TEAM_DATA: MeetingData = { noMeetingRanges: NO_MEETING_RANGES, weekly: WEEKLY_MEETINGS, extra: EXTRA_MEETINGS, dayPlans: DAY_PLANS };

/** False when no meeting times are filled in: show nothing rather than "the season is over". */
export function hasMeetingTimes(data: MeetingData = TEAM_DATA): boolean {
  return Object.keys(data.weekly).length > 0 || Object.keys(data.extra).length > 0;
}

/** Is there a team meeting on this day? */
export function meetingFor(date: string, data: MeetingData = TEAM_DATA): { label: string; hours: number } | null {
  if (daysBetween(date, LAST_MEETING) < 0) return null;
  if (data.noMeetingRanges.some((r) => daysBetween(r.start, date) >= 0 && daysBetween(date, r.end) >= 0)) return null;
  return data.extra[date] ?? data.weekly[weekday(date)] ?? null;
}

export interface NextMeeting {
  date: string;
  daysUntil: number;
  label: string;
  plan: Day | null;
}

/** The first meeting today or later (from kickoff on), with the written plan for that day if there is one. Null when there is none. */
export function nextMeeting(today: string, data: MeetingData = TEAM_DATA): NextMeeting | null {
  const from = daysBetween(today, KICKOFF_DATE) > 0 ? KICKOFF_DATE : today;
  for (let i = 0; i < 400; i++) {
    const date = addDays(from, i);
    if (daysBetween(date, LAST_MEETING) < 0) return null;
    const m = meetingFor(date, data);
    if (m) return { date, daysUntil: daysBetween(today, date), label: m.label, plan: data.dayPlans[date] ?? null };
  }
  return null;
}
