// PRIVATE season details: regular meeting times, places, and the day-by-day plans (including the Mentors row).
// This repository is public, so the real values are NOT committed: everything below is empty on purpose.
// The web app only loads this file when VITE_SHOW_MEETING_DETAILS is on. Turning the flag on shows nothing extra
// until the data is filled in from a private source. Do not import it from anything that always loads.

/** Per meeting/event day: [Build, Business, Programming, Team, Mentors?]. Text may contain <b>bold</b>. */
export type Day = [string, string, string, string, string?];

/** No meetings on these days (inclusive ranges). */
export const NO_MEETING_RANGES: Array<{ start: string; end: string; why: string }> = [];

/** Normal shop hours by weekday (0 = Sunday ... 6 = Saturday). */
export const WEEKLY_MEETINGS: Record<number, { label: string; hours: number }> = {};

/** One-off meetings outside the weekly pattern, keyed by date. */
export const EXTRA_MEETINGS: Record<string, { label: string; hours: number }> = {};

/** Extra detail for a milestone (place, times, who). Keyed "date|title". */
export const MILESTONE_DETAILS: Record<string, string> = {};

/** The written plan for a day, keyed by date. */
export const DAY_PLANS: Record<string, Day> = {};
