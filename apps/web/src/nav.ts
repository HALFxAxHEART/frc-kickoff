// The ONE place that lists the site's pages. The header menu, the phone drawer and the home page tiles all read this.
//
// To add a page: add an entry to `items` of the right group (or add a new group), then add its <Route> in App.tsx.
// Keep each entry on a few lines so merges stay easy. `desc` and `emoji` are used by the home page tiles.

export interface NavItem {
  /** Path inside the site ("/game", "/playbook#objective-table") or a full URL when `external` is set. */
  to: string;
  label: string;
  desc: string;
  emoji: string;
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
  items: NavItem[];
}

/** Address of the Team Hub, set at build time. The Team Hub group is hidden when this is empty. */
const HUB_URL: string = (import.meta.env.VITE_HUB_URL ?? "").trim();

export const NAV_GROUPS: NavGroup[] = [
  {
    key: "home",
    label: "Home",
    items: [
      { to: "/", label: "Home", end: true, emoji: "🏠", desc: "Today's date, build week, countdowns and this week's goals." },
      { to: "/season", label: "Season timeline", emoji: "🗓️", desc: "Every build week, milestone and event from kickoff to the end of the season." },
    ],
  },
  {
    key: "strategy",
    label: "Strategy",
    items: [
      { to: "/weekend", label: "Kickoff Weekend", emoji: "🚀", desc: "Live team board for kickoff weekend: run of show, field parts, mock game, team vote, small groups, deep dive, and the Robot Will Do list." },
      { to: "/game", label: "Game", emoji: "📖", desc: "Match timing, field zones, scoring table and ranking points. Shows last year's game until the 2027 game is released." },
      { to: "/playbook", label: "Playbook", emoji: "🧭", desc: "How strong teams run the first weeks: game analysis, fast prototyping and a build timeline." },
      { to: "/playbook#objective-table", label: "Objective table", emoji: "📊", desc: "Score each scoring task on points, ease of design and ranking points, then rank them." },
      { to: "/cycle-time", label: "Cycle Time", emoji: "⏱️", desc: "Model pickup vs. score time and see how many pieces and points a design can put up." },
      { to: "/design-matrix", label: "Design Matrix", emoji: "📐", desc: "Weigh robot concepts against your own criteria and let the numbers rank them." },
      { to: "/field", label: "Field map", emoji: "🗺️", desc: "The field from above: tap a path, see its length and travel time, and send it to Cycle Time." },
      { to: "/match-sim", label: "Match simulator", emoji: "🎯", desc: "Three robots per alliance: expected score, ranking points and the bonus point closest to being missed. Compare two alliances." },
      { to: "/spec", label: "Robot spec", emoji: "📋", desc: "The Robot Will Do list as measurable requirements: must / should / could, target number, test and status." },
      { to: "/updates", label: "Team updates", emoji: "📣", desc: "The FIRST Team Updates this season and which subteams have read each one." },
      { to: "/open-teams", label: "Open Alliance and Ri3D", emoji: "🌐", desc: "Teams and Robot in 3 Days groups sharing their 2027 robots: build threads, CAD, code, videos and photos. Updates itself." },
      { to: "/concepts", label: "Concepts", emoji: "🗂️", desc: "Save named robot concepts that bundle a design-matrix result and cycle-time scenarios." },
    ],
  },
  {
    key: "design",
    label: "Design",
    items: [
      { to: "/sketch", label: "Concept sketcher", emoji: "✏️", desc: "Rough out a robot to scale: elevator, arm, intake and shooter in side and top view, poses, rule lines, tipping, DXF for CAD." },
      { to: "/intake-lab", label: "Intake Lab", emoji: "🌀", desc: "Roller intake, slap-down intake, straightener and roller path in 2D, with dimensioned drawings you can print or open in CAD." },
      { to: "/robot-rules", label: "Robot rules check", emoji: "✅", desc: "Type your robot's size, weight and bumper numbers and see which limit, with its rule number, is passed or broken." },
      { to: "/prototypes", label: "Prototype log", emoji: "🧪", desc: "One card per prototype: the question, photos, test numbers, verdict and what was learned." },
      { to: "/design-review", label: "Design review", emoji: "🔍", desc: "Checklist per subsystem from the CAD standards, with a mentor sign-off before parts are released." },
      { to: "/mechanisms", label: "Mechanisms", emoji: "⚙️", desc: "Intakes, shooters, indexers, climbers: variants, tradeoffs and real examples." },
    ],
  },
  {
    key: "build",
    label: "Build",
    items: [
      { to: "/cnc", label: "CNC", emoji: "🪚", desc: "Upload a STEP file of a plate or tube: get a pass / warnings verdict against the 5090 CAD Standards, the sheet size to grab and G-code for the Onefinity." },
      { to: "/can-map", label: "CAN and power map", emoji: "🔢", desc: "Every device with its CAN ID, PDH channel and breaker. Warns about doubled IDs and exports CSV and Java constants." },
      { to: "/wiring/", label: "Wiring", reload: true, emoji: "🔌", desc: "Draw the robot's wiring (power, CAN, network), check it for mistakes and save it for the team. Built on Team 2102's Paradox Diagram." },
    ],
  },
  {
    key: "calculators",
    label: "Calculators",
    items: [
      { to: "/elevator", label: "Elevator calculator", emoji: "🛗", desc: "Time to full height, holding current, safety margin, belt tension, code starting values and the best ratio." },
      { to: "/arm", label: "Arm calculator", emoji: "🦾", desc: "Gravity torque through the swing, move time, holding current, tip speed and counterbalance." },
      { to: "/intake-calc", label: "Intake calculator", emoji: "🧲", desc: "Roller speed against robot speed, pull force, squeeze and deploy time." },
      { to: "/shooter-lab", label: "Shooting lab", emoji: "🏹", desc: "Fly balls, footballs and discs at a goal with spin, angle and power; work out wheel compression and speed; log real test shots." },
      { to: "/simulate", label: "All other calculators", emoji: "🧮", desc: "4-bar, slapdown, climber stages, drivetrain, shot trajectory, pneumatics, belts, battery, weight." },
    ],
  },
  {
    key: "software",
    label: "Software & drive",
    items: [
      { to: "/controls", label: "Controller map", emoji: "🎮", desc: "What every button on the driver and operator controllers does. Printable." },
      { to: "/autos", label: "Auto routines", emoji: "🤖", desc: "Each autonomous routine with its steps, expected points and test results over time." },
      { to: "/software", label: "Software milestones", emoji: "💻", desc: "Per subsystem: moves by hand, limits, tuned, automated, tested with the driver." },
    ],
  },
  ...(HUB_URL
    ? [
        {
          key: "hub",
          label: "Team Hub",
          items: [
            { to: HUB_URL, label: "Team Hub", external: true, emoji: "🏠", desc: "The 5090 Team Hub. Opens in a new tab." },
          ],
        },
      ]
    : []),
];

/** True when the group is a single plain link (no dropdown needed). */
export const isSingle = (g: NavGroup): boolean => g.items.length === 1;

/** Path part of an item (no #hash). */
export const itemPath = (item: NavItem): string => item.to.split("#")[0] ?? item.to;
