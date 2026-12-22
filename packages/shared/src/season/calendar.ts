// Date maths for the season pages. Pure functions: every one takes "today" as a "YYYY-MM-DD" string,
// so the tests can pin the date. Days are counted on the calendar (no time zones, no daylight saving).

import {
  BUILD_WEEK_1_START,
  EVENTS,
  KICKOFF_DATE,
  MILESTONES,
  PRESEASON_TASKS,
  WEEKS,
  type PreseasonTask,
  type SeasonEvent,
  type SeasonWeek,
} from "./2027";

const DAY_MS = 86_400_000;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** "YYYY-MM-DD" to days since 1970-01-01. Throws on anything that is not a real calendar date. */
export function dayNumber(date: string): number {
  const m = DATE_RE.exec(date);
  if (!m) throw new Error(`Not a YYYY-MM-DD date: "${date}"`);
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const ms = Date.UTC(y, mo - 1, d);
  const check = new Date(ms);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) {
    throw new Error(`Not a real date: "${date}"`);
  }
  return ms / DAY_MS;
}

/** Whole days from `a` to `b` (positive when b is later). */
export const daysBetween = (a: string, b: string): number => dayNumber(b) - dayNumber(a);

export function addDays(date: string, n: number): string {
  return new Date((dayNumber(date) + n) * DAY_MS).toISOString().slice(0, 10);
}

/** 0 = Sunday ... 6 = Saturday. */
export const weekday = (date: string): number => new Date(dayNumber(date) * DAY_MS).getUTCDay();

/** The visitor's own calendar day, as "YYYY-MM-DD". */
export function localDateString(now: Date = new Date()): string {
  const y = String(now.getFullYear()).padStart(4, "0");
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/** "Mon Jan 11" */
export function formatDay(date: string): string {
  const [, , mo, d] = DATE_RE.exec(date) ?? [];
  return `${WEEKDAYS[weekday(date)]} ${MONTHS[Number(mo) - 1]} ${Number(d)}`;
}

/** "Jan 11" */
export const formatShort = (date: string): string => formatDay(date).slice(4);

/** "Jan 19-21" or "Mar 30 - Apr 3" */
export function formatRange(start: string, end: string): string {
  if (start === end) return formatShort(start);
  const a = formatShort(start).split(" ");
  const b = formatShort(end).split(" ");
  return a[0] === b[0] ? `${formatShort(start)}-${b[1]}` : `${formatShort(start)} - ${formatShort(end)}`;
}

export type SeasonPhase = "preseason" | "kickoff-weekend" | "build" | "over";

export function seasonPhase(today: string): SeasonPhase {
  if (daysBetween(today, KICKOFF_DATE) > 0) return "preseason";
  if (daysBetween(BUILD_WEEK_1_START, today) < 0) return "kickoff-weekend";
  const last = WEEKS[WEEKS.length - 1];
  if (last && daysBetween(today, last.end) < 0) return "over";
  return "build";
}

/**
 * Build week number: Build Week 1 is the week of Monday Jan 11, and the numbering keeps counting after Build Week 6
 * (Week 7 is FRC Week 0, Week 10 is Jackson week). Kickoff weekend is week 0. Before kickoff there is none.
 */
export function buildWeekNumber(today: string): number | null {
  if (daysBetween(today, KICKOFF_DATE) > 0) return null;
  const since = daysBetween(BUILD_WEEK_1_START, today);
  if (since < 0) return 0;
  return Math.floor(since / 7) + 1;
}

/** The plan week that contains this day, or null before kickoff and after the last week. */
export function weekFor(today: string): SeasonWeek | null {
  return WEEKS.find((w) => daysBetween(w.start, today) >= 0 && daysBetween(today, w.end) >= 0) ?? null;
}

export type CountdownState = "upcoming" | "today" | "now" | "done";

export interface Countdown {
  key: string;
  label: string;
  date: string;
  /** last day, for multi-day events */
  endDate: string;
  daysUntil: number;
  state: CountdownState;
  note?: string;
}

function stateFor(today: string, start: string, end: string): CountdownState {
  if (daysBetween(today, start) > 0) return "upcoming";
  if (daysBetween(today, end) < 0) return "done";
  return start === end || today === start ? "today" : "now";
}

/** Kickoff, the robot-done target and every event, in date order, each with days to go. */
export function countdowns(today: string): Countdown[] {
  const robotDone = MILESTONES.find((m) => m.title === "ROBOT DONE");
  const rows: Countdown[] = [
    { key: "kickoff", label: "Kickoff", date: KICKOFF_DATE, endDate: KICKOFF_DATE, daysUntil: daysBetween(today, KICKOFF_DATE), state: stateFor(today, KICKOFF_DATE, KICKOFF_DATE) },
  ];
  if (robotDone) {
    rows.push({ key: "robot-done", label: "Robot done (target)", date: robotDone.date, endDate: robotDone.date, daysUntil: daysBetween(today, robotDone.date), state: stateFor(today, robotDone.date, robotDone.date) });
  }
  for (const e of EVENTS) rows.push(eventCountdown(e, today));
  return rows.sort((a, b) => dayNumber(a.date) - dayNumber(b.date));
}

function eventCountdown(e: SeasonEvent, today: string): Countdown {
  return {
    key: e.key,
    label: e.name,
    date: e.start,
    endDate: e.end,
    daysUntil: daysBetween(today, e.start),
    state: stateFor(today, e.start, e.end),
    note: e.ifQualified ? "if we qualify" : e.place,
  };
}

/** Monday and Sunday of the week that holds this day. */
export function weekBounds(today: string): { start: string; end: string } {
  const back = (weekday(today) + 6) % 7;
  const start = addDays(today, -back);
  return { start, end: addDays(start, 6) };
}

/** Pre-season tasks running at any point this week (Monday to Sunday). */
export function preseasonTasksThisWeek(today: string): PreseasonTask[] {
  const { start, end } = weekBounds(today);
  return PRESEASON_TASKS.filter((t) => {
    const last = addDays(t.start, t.days - 1);
    return daysBetween(t.start, end) >= 0 && daysBetween(start, last) >= 0;
  });
}

export interface TextPart {
  text: string;
  bold: boolean;
}

/** Splits plan text with <b>...</b> into plain pieces, so the page never needs raw HTML. */
export function parseBold(text: string): TextPart[] {
  const parts: TextPart[] = [];
  const re = /<b>(.*?)<\/b>/gs;
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) parts.push({ text: text.slice(last, m.index), bold: false });
    parts.push({ text: m[1] ?? "", bold: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), bold: false });
  return parts;
}
