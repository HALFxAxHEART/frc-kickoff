// The 2027 season calendar: one typed data file. Everything on Home and /season reads from here.
//
// Copied (not imported) from the team's planning files /workspace/frc-2027/gantt/data.ts and
// /workspace/frc-2027/build-roadmap/days.ts. When the plan changes there, update the copy here.
// This file is PUBLIC: dates, week goals, milestones, public events. Meeting times, places and the day-by-day plans are in
// 2027-private.ts and only reach the browser when VITE_SHOW_MEETING_DETAILS is on.
// Dates are plain "YYYY-MM-DD" strings (the team's local calendar day), never timestamps.

/** The season these dates belong to. */
export const SEASON_YEAR = 2027;

/** Saturday January 9, 2027, 12:00 pm ET. Checked on firstinspires.org/programs/frc/game-and-season on 2026-12-22. */
export const KICKOFF_DATE = "2027-01-09";
/** The day after kickoff is the half practice-field build day. */
export const KICKOFF_SUNDAY = "2027-01-10";
/** Monday of Build Week 1. Build week N starts (N-1) weeks after this day. */
export const BUILD_WEEK_1_START = "2027-01-11";
/** The last meeting of the season (post-event meeting). */
export const LAST_MEETING = "2027-04-19";

export interface SeasonEvent {
  key: string;
  name: string;
  place: string;
  /** first and last day of the event */
  start: string;
  end: string;
  /** only happens if the team qualifies */
  ifQualified?: boolean;
  /** the day the robot is loaded for the event */
  loadDay?: string;
}

export const EVENTS: SeasonEvent[] = [
  { key: "jackson", name: "Jackson", place: "Michigan Center", start: "2027-03-19", end: "2027-03-21", loadDay: "2027-03-18" },
  { key: "saline", name: "Saline", place: "Saline, MI", start: "2027-04-01", end: "2027-04-03", loadDay: "2027-03-25" },
  { key: "states", name: "States", place: "if we qualify", start: "2027-04-15", end: "2027-04-17", ifQualified: true, loadDay: "2027-04-14" },
];

export interface Milestone {
  date: string;
  title: string;
  note?: string;
  /** one of the three team goals the students set for Saturday January 23 */
  teamGoal?: boolean;
}

export const MILESTONES: Milestone[] = [
  { date: "2027-01-09", title: "Kickoff", note: "The game is revealed at 12:00 pm ET." },
  { date: "2027-01-10", title: "Half practice-field build day", note: "Strategy-critical field elements first." },
  { date: "2027-01-16", title: "Base robot picked", note: "End of Build Week 1. The best-scoring RI3D robot, or our idea if a prototype proves it better." },
  { date: "2027-01-23", title: "Prototyping done", teamGoal: true, note: "Every open question for the final robot has been answered by a prototype." },
  { date: "2027-01-23", title: "P-bot driving + direction locked", teamGoal: true, note: "The type of every system is decided. Changing one after this needs a team + mentor talk." },
  { date: "2027-02-04", title: "FIRST Leadership + Woodie Flowers due" },
  { date: "2027-02-13", title: "Final robot assembled + electrical done" },
  { date: "2027-02-20", title: "ROBOT DONE", note: "End of Build Week 6. Week 7 is FRC Week 0." },
  { date: "2027-02-27", title: "Latest acceptable done date", note: "One week of slip. Past this, cut scope instead of losing practice time." },
  { date: "2027-03-18", title: "Load robot for Jackson" },
  { date: "2027-03-25", title: "Load robot for Saline", note: "Last meeting before spring break." },
  { date: "2027-04-19", title: "Last meeting of the season", note: "Post-event meeting and season retro." },
];

export interface PreseasonTask {
  area: string;
  name: string;
  start: string;
  /** length in days, counting the start day */
  days: number;
}

/** The fall pre-season plan (what the team is doing before kickoff). */
export const PRESEASON_TASKS: PreseasonTask[] = [
  { area: "Strategy", name: "Strategy training: analyze past games", start: "2026-11-30", days: 14 },
  { area: "Strategy", name: "Scout app: season-independent updates", start: "2026-12-01", days: 31 },
  { area: "Design", name: "Standard mechanism library in Onshape", start: "2026-11-16", days: 35 },
  { area: "Design", name: "Write the 5090 Build System doc", start: "2026-11-02", days: 42 },
  { area: "Build", name: "Stock + COTS order (tube, bearings, hardware, swerve spares)", start: "2026-11-16", days: 28 },
  { area: "Build", name: "Rebuild swerve modules / drivetrain ready for 2027", start: "2026-11-30", days: 28 },
  { area: "Build", name: "Pre-buy half-field lumber (plywood, 2x4s, screws) + line up parent volunteers", start: "2026-12-07", days: 21 },
  { area: "Build", name: "Shop cleanup + organization", start: "2026-12-14", days: 7 },
  { area: "Programming", name: "Stingray swerve code on SystemCore", start: "2026-11-09", days: 42 },
  { area: "Drive Team", name: "Driver practice + tryouts", start: "2026-11-30", days: 28 },
  { area: "Business", name: "Sponsor Hunt contest", start: "2026-10-01", days: 92 },
];

export interface SeasonWeek { name: string; start: string; end: string; goal: string; gate?: string }
export const WEEKS: SeasonWeek[] = [
  { name: "Kickoff Weekend", start: "2027-01-09", end: "2027-01-10", goal: "Understand the game and write the Robot Will Do list + NO list.", gate: "Will Do + NO list agreed" },
  { name: "Build Week 1", start: "2027-01-11", end: "2027-01-17", goal: "Score the RI3D robots, prototype the risky stuff, pick our base robot.", gate: "Sat Jan 16: base robot picked" },
  { name: "Build Week 2 ★", start: "2027-01-18", end: "2027-01-24", goal: "Build the P-bot, finish prototyping, lock the direction of every system.", gate: "Sat Jan 23: P-bot driving · prototyping done · direction locked" },
  { name: "Build Week 3", start: "2027-01-25", end: "2027-01-31", goal: "Start building the final robot: drivetrain first, then Subsystems 1–5.", gate: "Sat Jan 30: final drivetrain built, Subsystems 1–5 started" },
  { name: "Build Week 4", start: "2027-02-01", end: "2027-02-07", goal: "Mount Subsystems 1–5 on the drivetrain. Start electrical.", gate: "Sat Feb 6: systems mounted, electrical started" },
  { name: "Build Week 5", start: "2027-02-08", end: "2027-02-14", goal: "Finish assembly and electrical.", gate: "Sat Feb 13: assembled + electrical done" },
  { name: "Build Week 6", start: "2027-02-15", end: "2027-02-21", goal: "Programming + diagnostics. Make it work.", gate: "Sat Feb 20: ROBOT DONE" },
  { name: "Week 7 (FRC Week 0)", start: "2027-02-22", end: "2027-02-28", goal: "Practice, inspection pre-check, robot cart.", gate: "Sat Feb 27: latest acceptable done date" },
  { name: "Week 8", start: "2027-03-01", end: "2027-03-07", goal: "Drive practice, autos, pit display.", gate: "Thu Mar 4: Jackson grade warning check" },
  { name: "Week 9", start: "2027-03-08", end: "2027-03-14", goal: "Notebook printed, scouting plan, keep driving.", gate: "Notebook ready" },
  { name: "Jackson week", start: "2027-03-15", end: "2027-03-21", goal: "Final prep, load out, compete at Jackson (Michigan Center).", gate: "Mon Mar 15: final grade check · Thu Mar 18: load" },
  { name: "Between events", start: "2027-03-22", end: "2027-03-28", goal: "Post-event meeting, fix list + upgrades, load for Saline before spring break.", gate: "Thu Mar 25: robot loaded for Saline" },
  { name: "Spring break + Saline", start: "2027-03-29", end: "2027-04-04", goal: "No meetings over spring break. Compete at Saline.", gate: "Saline Apr 1–3" },
  { name: "After Saline", start: "2027-04-05", end: "2027-04-11", goal: "Post-event meeting, fix list. If we qualified: upgrades, hotels + forms.", gate: "Mon Apr 5: post-event meeting" },
  { name: "States week (if we qualify)", start: "2027-04-12", end: "2027-04-18", goal: "Final prep, load out, compete at States.", gate: "Mon Apr 12: final grade check · Wed Apr 14: load" },
  { name: "Season wrap", start: "2027-04-19", end: "2027-04-30", goal: "Post-event meeting, put the shop away, celebrate.", gate: "Mon Apr 19: last meeting" },
];


