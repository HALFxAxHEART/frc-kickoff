// The ONE place that lists the site's pages. The header menu, the phone drawer and the home page tiles all read this.
//
// To add a page: add an entry to `items` of the right group (or add a new group), then add its <Route> in App.tsx.
// Calculators and simulators are not listed here: they live in labs.ts, grouped by mechanism.
import { LAB_FAMILIES } from "./labs";
import type { IconName } from "./shell/Icon";

export interface NavItem {
  /** Path inside the site ("/game", "/playbook#objective-table") or a full URL when `external` is set. */
  to: string;
  label: string;
  desc: string;
  icon: IconName;
  /** Extra words the search box matches. */
  words?: string;
  /** Only highlight for the exact path (use for "/"). */
  end?: boolean;
  /** A page outside the React app (full page load): the wiring editor is its own page. */
  reload?: boolean;
  /** A link to another site: opens in a new tab. */
  external?: boolean;
}

export interface NavGroup {
  key: string;
  label: string;
  /** One line shown at the top of the group's menu. */
  desc?: string;
  items: NavItem[];
}

/** Address of the Team Hub, set at build time. The Team Hub group is hidden when this is empty. */
const HUB_URL: string = (import.meta.env.VITE_HUB_URL ?? "").trim();

export const NAV_GROUPS: NavGroup[] = [
  {
    key: "home",
    label: "Home",
    items: [
      { to: "/", label: "Home", end: true, icon: "home", desc: "Countdown, this week's goals and every tool." },
      { to: "/season", label: "Season timeline", icon: "calendar", desc: "Build weeks, milestones and events from kickoff to the last meeting." },
    ],
  },
  {
    key: "plan",
    label: "Game plan",
    desc: "Read the game, pick what to score, and write down what the robot must do.",
    items: [
      { to: "/weekend", label: "Kickoff Weekend", icon: "rocket", desc: "The live team board: run of show, field parts, mock game, vote and Robot Will Do list." },
      { to: "/game", label: "Game", icon: "book", desc: "Match timing, field zones, scoring and ranking points. Shows last year's game until kickoff." },
      { to: "/playbook#objective-table", label: "Objective table", icon: "table", desc: "Rank scoring tasks by points, ease and ranking points." },
      { to: "/field", label: "Field map", icon: "field", desc: "Tap a path to get its length and travel time." },
      { to: "/cycle-time", label: "Cycle time", icon: "clock", desc: "Pieces and points a robot can put up in a match." },
      { to: "/match-sim", label: "Match simulator", icon: "match", desc: "Expected score and ranking points for two alliances." },
      { to: "/design-matrix", label: "Design matrix", icon: "scale", desc: "Weigh robot concepts against your own criteria." },
      { to: "/concepts", label: "Concepts", icon: "folder", desc: "Named robot ideas with their scores and cycle times in one place." },
      { to: "/spec", label: "Robot spec", icon: "list", desc: "Must, should and could, each with a number and a test." },
      { to: "/updates", label: "Team updates", icon: "megaphone", desc: "FIRST's updates and which subteams have read them." },
    ],
  },
  {
    key: "learn",
    label: "Learn",
    desc: "What worked before, how good teams run a season, and the new control system.",
    items: [
      { to: "/past-games", label: "Past games and best robots", icon: "trophy", desc: "Which robots won each game, why they were good, and what to copy.", words: "254 1678 4414 2910 1323 champions patterns archetype" },
      { to: "/mechanisms", label: "Mechanism library", icon: "gear", desc: "Every mechanism type with its trade-offs and questions to ask." },
      { to: "/playbook", label: "Playbook", icon: "compass", desc: "How strong teams run the first weeks." },
      { to: "/systemcore", label: "Systemcore", icon: "chip", desc: "The 2027 control system: wiring, CAN planner, software setup and known problems.", words: "roborio limelight can bus wpilib control system" },
      { to: "/open-teams", label: "Open Alliance and Ri3D", icon: "globe", desc: "Teams sharing their 2027 robots: threads, CAD, code and photos." },
    ],
  },
  {
    key: "labs",
    label: "Labs",
    desc: "Calculators and simulators, grouped by mechanism.",
    items: LAB_FAMILIES.flatMap((f) => f.tools.map(({ to, label, desc, icon, words }) => ({ to, label, desc, icon, words: `${f.label} ${words ?? ""}` }))),
  },
  {
    key: "build",
    label: "Design and build",
    desc: "From a sketch to a part on the machine and a wired robot.",
    items: [
      { to: "/sketch", label: "Concept sketcher", icon: "pencil", desc: "Rough out a robot to scale, check rule lines and tipping, export DXF." },
      { to: "/prototypes", label: "Prototype log", icon: "flask", desc: "One card per prototype: question, photos, numbers and verdict." },
      { to: "/robot-rules", label: "Robot rules check", icon: "check", desc: "Size, weight and bumper numbers against the limits." },
      { to: "/design-review", label: "Design review", icon: "search", desc: "Checklist and mentor sign-off before parts are released." },
      { to: "/cnc", label: "CNC", icon: "mill", desc: "STEP file in; rules check, sheet size and Onefinity G-code out." },
      { to: "/can-map", label: "CAN and power map", icon: "hash", desc: "Every device with its CAN ID, channel and breaker." },
      { to: "/wiring/", label: "Wiring", reload: true, icon: "plug", desc: "Draw the robot's wiring and check it for mistakes." },
    ],
  },
  {
    key: "software",
    label: "Software",
    desc: "Buttons, autos and how far each subsystem's code is.",
    items: [
      { to: "/controls", label: "Controller map", icon: "gamepad", desc: "What every driver and operator button does. Printable." },
      { to: "/autos", label: "Auto routines", icon: "route", desc: "Steps, expected points and test results for each auto." },
      { to: "/software", label: "Software milestones", icon: "code", desc: "From moves by hand to tested with the driver, per subsystem." },
    ],
  },
  ...(HUB_URL
    ? [{ key: "hub", label: "Team Hub", items: [{ to: HUB_URL, label: "Team Hub", external: true, icon: "hub" as const, desc: "Sign-in, tasks and batteries. Opens in a new tab." }] }]
    : []),
];

/** True when the group is a single plain link (no dropdown needed). */
export const isSingle = (g: NavGroup): boolean => g.items.length === 1;

/** Path part of an item (no ?query or #hash). */
export const itemPath = (item: NavItem): string => item.to.split(/[?#]/)[0] ?? item.to;
