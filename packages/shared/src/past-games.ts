// Past games, best robots and architecture patterns, plus the "New game? Match it" scoring.
// Every entry carries a `source` naming the knowledge base chapter it came from.
// Figures tagged "our estimate" or "our judgement" are ours; "from memory" is the chapter's own caveat.

export type PastYear = 2019 | 2020 | 2021 | 2022 | 2023 | 2024 | 2025 | 2026;
export type ArchPatternId = "P1" | "P2" | "P3" | "P4" | "P5" | "P6" | "P7" | "P8" | "P9" | "P10" | "P11" | "P12";
export type RobotMechanism = "shooter" | "turret" | "hopper" | "floor intake" | "elevator" | "arm" | "catapult" | "climber";
export type RobotLinkKind = "binder" | "CAD" | "code" | "thread" | "page";

export interface RobotLink {
  kind: RobotLinkKind;
  label: string;
  url: string;
}

export const ROBOT_MECHANISMS: readonly RobotMechanism[] = ["floor intake", "hopper", "shooter", "turret", "catapult", "elevator", "arm", "climber"];

// ---- Features of a game, used by the matcher -----------------------------------------------------

export const GAME_FEATURE_GROUPS = [
  {
    label: "Game piece",
    features: [
      { id: "ball", label: "A ball or other round, squishy piece", weight: 3 },
      { id: "flat", label: "A flat piece (ring or disc)", weight: 3 },
      { id: "rigid", label: "A rigid or awkward shape (pipe, cone, cube)", weight: 3 },
    ],
  },
  {
    label: "How many at once",
    features: [
      { id: "single", label: "One or two at a time", weight: 2 },
      { id: "handful", label: "A handful (3 to 5)", weight: 2 },
      { id: "bulk", label: "Dozens (no real limit)", weight: 3 },
    ],
  },
  {
    label: "How you score",
    features: [
      { id: "shoot", label: "Throw or shoot into a goal", weight: 3 },
      { id: "place", label: "Place it precisely", weight: 3 },
      { id: "levels", label: "Several scoring heights", weight: 2 },
      { id: "ceiling", label: "Limited scoring spots that can fill up", weight: 2 },
    ],
  },
  {
    label: "Field and endgame",
    features: [
      { id: "floor", label: "Lots of pieces picked up off the floor", weight: 1 },
      { id: "long", label: "Long drive between pickup and scoring", weight: 1 },
      { id: "obstacle", label: "Low obstacles or tight spaces to fit through", weight: 1 },
      { id: "climb", label: "Climb or hang at the end", weight: 1 },
      { id: "balance", label: "Balance on a moving platform", weight: 1 },
    ],
  },
] as const;

export type GameFeatureId = (typeof GAME_FEATURE_GROUPS)[number]["features"][number]["id"];

export interface GameFeature {
  id: GameFeatureId;
  label: string;
  weight: number;
}

export const GAME_FEATURES: readonly GameFeature[] = GAME_FEATURE_GROUPS.flatMap((g): readonly GameFeature[] => g.features);

export function isGameFeatureId(value: string): value is GameFeatureId {
  return GAME_FEATURES.some((f) => f.id === value);
}

// ---- Games ---------------------------------------------------------------------------------------

export interface PastGame {
  year: PastYear;
  name: string;
  task: string;
  piece: string;
  field: string;
  topPoints: string;
  won: string;
  failed: string;
  endgame: string;
  champions: readonly string[];
  lesson: string;
  /** What set the cycle time, for the comparison table. */
  bottleneck: string;
  /** What the 8th-best robot at a Michigan district event did. */
  goodDistrictRobot: string;
  features: readonly GameFeatureId[];
  source: string;
}

export const PAST_GAMES: readonly PastGame[] = [
  {
    year: 2019,
    name: "Destination: Deep Space",
    task: "Put hatch panels and cargo balls onto a cargo ship and three-level rockets. Finish by climbing onto a raised platform.",
    piece: "13 in rubber ball (cargo) and a 19 in flat plastic disc (hatch panel), one at a time.",
    field: "Scoring targets on a cargo ship and rockets, a three-level platform (HAB) to start from and climb back onto. Drivers could drive by camera in the first 15 s.",
    topPoints: "Hatch 2, cargo 3 at any height. Climb 3, 6 or 12.",
    won: "Tall elevator robots with level 3 climbs (robot type from memory, not verified). A low-only robot with a climb was a solid district choice.",
    failed: "Building for the upper rocket levels: height paid no extra points, and the rocket ranking point needed 12 pieces. Forecasts expected about twice as many pieces as robots really scored.",
    endgame: "Level 3 climb (19 in up) was worth 4 to 6 pieces. One level 3 plus any partner on level 1 earned the ranking point.",
    champions: ["Houston: 973, 1323, 5026, 4201", "Detroit: 3707, 217, 4481, 1218"],
    lesson: "When height pays nothing, do not build height. When the endgame is worth four of your cycles, build it.",
    bottleneck: "Lining up and placing, plus driving",
    goodDistrictRobot: "About 4.5 pieces, mostly low, plus a level 2 or 3 climb",
    features: ["ball", "flat", "single", "place", "levels", "climb", "floor"],
    source: "Knowledge base ch. 21 sections 1.9 and 4.1; ch. 13 section 2",
  },
  {
    year: 2020,
    name: "Infinite Recharge",
    task: "Shoot foam balls into a high power port (or a low one), spin a control panel, then hang from a tilting bar.",
    piece: "7 in sticky foam ball (power cell), up to 5 at a time.",
    field: "A port 8 ft up with a small inner target, a low trench route, and a swinging bar in the middle to hang from.",
    topPoints: "Teleop 1, 2 or 3 per ball (double in auto). Hang 25, park 5, level bar +15.",
    won: "No Championship: the season stopped after two weeks. In week 1 the endgame scored more than teleop balls did.",
    failed: "Short robots built to fit the trench that could not climb, control panel mechanisms, and chasing inner port accuracy.",
    endgame: "One hang (25) was worth about 12 outer port balls. It was the first thing to build.",
    champions: ["Championship cancelled (COVID-19)"],
    lesson: "A size limit that costs you the biggest scoring item is a bad trade unless the route is worth more than the item.",
    bottleneck: "Ball handling on the robot, then the endgame",
    goodDistrictRobot: "Median robot: endgame 8 points, teleop 6.5, auto 10 (8th-best not measured)",
    features: ["ball", "handful", "shoot", "climb", "obstacle", "floor"],
    source: "Knowledge base ch. 21 section 4.2; ch. 04 section 3; ch. 05 section 10",
  },
  {
    year: 2021,
    name: "Infinite Recharge at Home",
    task: "The 2020 game run as solo skills challenges at home. No alliance matches.",
    piece: "The same 7 in power cell.",
    field: "Skills courses set up in each team's own space.",
    topPoints: "Challenge scores, not match points.",
    won: "No match results to compare.",
    failed: "Nothing to test against: there are no matches from this season.",
    endgame: "Not part of a match.",
    champions: ["No in-person Championship"],
    lesson: "Skip this season when you look for match evidence. Use 2020 instead.",
    bottleneck: "Not a match season",
    goodDistrictRobot: "No data",
    features: [],
    source: "Knowledge base ch. 21 section 4.2; ch. 13 section 2",
  },
  {
    year: 2022,
    name: "Rapid React",
    task: "Shoot cargo balls into an upper or lower hub in the middle of the field, then climb a set of four rungs.",
    piece: "9.5 in inflated ball, two at a time. Inflation varied a lot.",
    field: "A hub in the centre that can be shot at from many places, and a hangar with low, mid, high and traversal rungs.",
    topPoints: "Upper hub 2 (4 in auto), lower hub 1. Rungs 4, 6, 10, 15.",
    won: "Swerve, wide intake, two-ball indexer, hooded flywheel (often on a turret) and fast shots from anywhere. The best shot while moving.",
    failed: "Traversal climbers that never became reliable. Upper hub bounce-outs made a steady shot matter more than a fast one.",
    endgame: "Mid or high rung needed a small mechanism and paid well. Traversal (15) was only worth it for elite teams.",
    champions: ["1619, 254, 3175, 6672"],
    lesson: "Price the top climb level using your own chance of doing it.",
    bottleneck: "Driving and time to shoot",
    goodDistrictRobot: "About 5 cargo plus a mid rung climb every match",
    features: ["ball", "single", "shoot", "climb", "floor"],
    source: "Knowledge base ch. 21 section 4.3; ch. 02 section 10.1",
  },
  {
    year: 2023,
    name: "Charged Up",
    task: "Place cones and cubes on a 27-spot grid, then balance robots on a tipping charge station.",
    piece: "Rubber cone (about 13 in tall) and soft 9.5 in cube, one at a time.",
    field: "A scoring grid of three rows, a tilting platform in the middle of each community, and a substation to collect from.",
    topPoints: "Teleop 2, 3 or 5 by row (3, 4, 6 in auto). Balance 10 per robot in endgame, 12 in auto.",
    won: "Pivoting or telescoping arms that reach all three rows, roller grippers for both pieces, low narrow frames so three fit on the station, and auto balance.",
    failed: "Ignoring the charge station because it did not look like a robot-defining thing. Predicted max scores were far too high.",
    endgame: "Balancing needed no mechanism at all: just the drivetrain, a narrow frame and code.",
    champions: ["1323, 4414, 4096, 2609"],
    lesson: "Find the scoring item that needs no mechanism first. It outranks every mechanism.",
    bottleneck: "Limited scoring spots",
    goodDistrictRobot: "About 3.5 pieces, mostly top row; 38% of its points from balancing",
    features: ["rigid", "single", "place", "levels", "ceiling", "balance", "floor"],
    source: "Knowledge base ch. 21 section 4.4; ch. 02 section 10.2",
  },
  {
    year: 2024,
    name: "Crescendo",
    task: "Shoot foam rings (notes) into a speaker or drop them in an amp, then hang from a chain on the stage.",
    piece: "14 in flat foam ring, one at a time. It is floppy and folds.",
    field: "A long field with notes on the floor in the middle, a stage with chains that low robots could drive under, and speakers at the ends.",
    topPoints: "Speaker 2 teleop, 5 in auto or when amplified. Climb 3, trap 5.",
    won: "Low swerve robots with an intake under the bumper feeding a pivoting shooter, long shots, and auto routines with several notes. Passing to partners appeared mid-season.",
    failed: "The trap (5 points for a hard, slow mechanism). Climbing for a ranking point that needed a second climbing robot.",
    endgame: "Climb was marginal: worth about 1.5 speaker notes. The trap was not worth it below the elite.",
    champions: ["1690, 4522, 9432, 321"],
    lesson: "With one piece and a long field, cycle time is drive time. Plan what you do when a partner is already in the scoring lane.",
    bottleneck: "Driving",
    goodDistrictRobot: "About 1.3 notes in auto plus 5 in teleop",
    features: ["flat", "single", "shoot", "floor", "long", "obstacle", "climb"],
    source: "Knowledge base ch. 21 section 4.5; ch. 02 section 10.3",
  },
  {
    year: 2025,
    name: "Reefscape",
    task: "Hang coral pipes on a four-level reef, move algae balls to a processor or net, then climb a hanging cage.",
    piece: "Coral (11.9 in long plastic pipe) and algae (16.25 in ball), one of each at most.",
    field: "A short field with a reef on each side, coral stations where humans feed pipes, and a barge with cages.",
    topPoints: "Coral 2, 3, 4, 5 by level in teleop (3, 4, 6, 7 in auto). Algae 4 or 6. Deep climb 12.",
    won: "Fast elevator or telescoping arm with a roller end effector, camera auto-align, and a deep climb.",
    failed: "Thinking a floor coral intake was crucial at district level, and writing algae off after week 0 (it mattered a lot at the top later).",
    endgame: "Deep climb (12) was worth it, helped by a published low-cost winch design.",
    champions: ["1323, 2910, 4272, 5026"],
    lesson: "When the top target pays 2.5 times the easy one, height is worth a mechanism. A second piece type is usually not.",
    bottleneck: "Lining up and placing",
    goodDistrictRobot: "About 6 coral (3 on the top level) plus some deep climbs",
    features: ["rigid", "ball", "single", "place", "levels", "climb", "floor"],
    source: "Knowledge base ch. 21 section 4.6; ch. 02 section 10.4",
  },
  {
    year: 2026,
    name: "Rebuilt",
    task: "Collect many foam balls (fuel) and shoot them into your hub while it is active. Climbing a tower is optional.",
    piece: "5.9 in foam ball, no carry limit, about 500 on the field.",
    field: "Hubs that take turns being active, bumps to drive over, trenches 22.25 in tall to drive under, and a tower with three rungs.",
    topPoints: "1 point per ball in an active hub. Tower 10, 20, 30.",
    won: "Big hopper and very high feed rate: either a wide fixed drum shooter or a turret fed by a very large hopper.",
    failed: "Robots with no hopper, climbers, and early public capacity and fire rate numbers that were far too low for the top level.",
    endgame: "The tower was a trap for almost everyone: about 1% of district points.",
    champions: ["4414, 1323, 4065, 1538"],
    lesson: "In a throughput game, size the hopper and feeder for State-level play on day one. You cannot bolt it on later.",
    bottleneck: "Ball handling on the robot",
    goodDistrictRobot: "About 73 balls a match, no climb",
    features: ["ball", "bulk", "shoot", "floor", "obstacle", "climb"],
    source: "Knowledge base ch. 21 section 4.7; ch. 02 section 10.5",
  },
];

// ---- Architecture patterns -----------------------------------------------------------------------

export interface PatternLabLink {
  label: string;
  path: string;
}

export interface ArchPattern {
  id: ArchPatternId;
  name: string;
  winsWhen: string;
  failsWhen: string;
  /** 1 = KitBot level, 5 = elite only. Null when the pattern is an add-on. */
  difficulty: 1 | 2 | 3 | 4 | 5 | null;
  difficultyNote: string;
  simpleVersion: string;
  labs: readonly PatternLabLink[];
  /** Features that call for this pattern. Empty means the matcher does not rank it. */
  features: readonly GameFeatureId[];
  source: string;
}

const LAB = {
  shooter: { label: "Flight", path: "/shooter-lab" },
  shotMap: { label: "RPM and spin map", path: "/shot-map" },
  moving: { label: "Shoot on the move", path: "/moving-shot" },
  feed: { label: "Feed rate", path: "/feed-rate" },
  turret: { label: "Turret", path: "/turret" },
  intakeLab: { label: "Intake rollers", path: "/intake-lab" },
  intakeCalc: { label: "Intake speed and grip", path: "/intake-calc" },
  elevator: { label: "Elevator", path: "/elevator" },
  arm: { label: "Arm", path: "/arm" },
  climberSim: { label: "Stages", path: "/simulate?tool=climber" },
  pinkArm: { label: "Pivot and telescope", path: "/simulate?tool=pinkarm" },
  drive: { label: "Drivetrain", path: "/simulate?tool=drivetrain" },
  climb: { label: "Climb", path: "/climb" },
  motors: { label: "Motors", path: "/motors" },
} as const satisfies Record<string, PatternLabLink>;

const P = "Knowledge base ch. 21 section 5, pattern ";

export const ARCH_PATTERNS: readonly ArchPattern[] = [
  {
    id: "P1",
    name: "Drive base + one roller mechanism (KitBot / Everybot class)",
    winsWhen: "Any game, as the first working robot. Strongest when driving sets the cycle time.",
    failsWhen: "Low capacity and weak durability as published. A kit tank drive is hard to line up and easy to push.",
    difficulty: 1,
    difficultyNote: "6 to 11 motors, 70 to 95 lb (our estimate)",
    simpleVersion: "The same mechanism on your own swerve base, full frame width, with a piece sensor and one auto-align.",
    labs: [LAB.drive, LAB.intakeLab, LAB.motors],
    features: ["long"],
    source: `${P}P1`,
  },
  {
    id: "P2",
    name: "Full-width intake + hopper + fixed wide shooter (dumper)",
    winsWhen: "Large or unlimited carry, a big goal and pieces on the floor.",
    failsWhen: "Jams where the hopper meets the feeder, intake damage, brownouts, and being defended while parked to unload.",
    difficulty: 3,
    difficultyNote: "15 to 21 motors, 105 to 115 lb (our estimate)",
    simpleVersion: "2-wide drum, fixed hopper of 30 to 40 pieces, one slap-down intake, fixed hood, one shooting spot.",
    labs: [LAB.intakeLab, LAB.feed, LAB.shooter],
    features: ["ball", "bulk", "shoot", "floor"],
    source: `${P}P2`,
  },
  {
    id: "P3",
    name: "Small indexer + hooded flywheel, aimed by the whole robot",
    winsWhen: "Carry 2 to 5 pieces and a goal you can hit from several distances.",
    failsWhen: "Indexer jams and double feeds; shots drift with compression, wheel wear and battery sag.",
    difficulty: 3,
    difficultyNote: "13 to 16 motors, 95 to 110 lb (our estimate)",
    simpleVersion: "Fixed hood and one shot with the bumper against a field feature. Add a second hood position later.",
    labs: [LAB.shooter, LAB.shotMap, LAB.intakeLab],
    features: ["ball", "single", "handful", "shoot"],
    source: `${P}P3`,
  },
  {
    id: "P4",
    name: "Turret + hood volume shooter",
    winsWhen: "You can keep firing while moving, pieces are scattered and defence is heavy.",
    failsWhen: "The single-file feed starves the shooter, cables wrap, aiming lags and the software runs out of time.",
    difficulty: 5,
    difficultyNote: "18 to 22 motors, 110 to 115 lb (our estimate)",
    simpleVersion: "None for a mid-level team. Use P3 and turn the whole swerve robot to aim.",
    labs: [LAB.turret, LAB.moving, LAB.shotMap, LAB.shooter, LAB.feed],
    features: ["ball", "handful", "bulk", "shoot"],
    source: `${P}P4`,
  },
  {
    id: "P5",
    name: "Under-bumper intake into a pivoting shooter",
    winsWhen: "A flat piece on the floor, one at a time, a long field and a low obstacle to drive under.",
    failsWhen: "Bumper cut-out rules and ground clearance, pieces wedging under the robot, pivot slop at long range.",
    difficulty: 3,
    difficultyNote: "13 to 17 motors, 95 to 110 lb; easier with a fixed shooter (our estimate)",
    simpleVersion: "Fixed shooter tuned for one close spot plus one mid-range preset. No pivot until your second event.",
    labs: [LAB.intakeLab, LAB.shooter, LAB.arm],
    features: ["flat", "single", "shoot", "floor", "long", "obstacle"],
    source: `${P}P5`,
  },
  {
    id: "P6",
    name: "Elevator + wrist with a roller end effector",
    winsWhen: "Targets stacked on a near-vertical line, precise placement and short cycles.",
    failsWhen: "Tipping when tall, rigging and bearing block trouble, wires across moving stages, a fragile hand-off.",
    difficulty: 4,
    difficultyNote: "13 to 18 motors, 100 to 115 lb; rated 3 to 4 of 5 (our estimate)",
    simpleVersion: "Bought bearing blocks, 2 stages, fixed or two-position end effector, station feed only, auto-align.",
    labs: [LAB.elevator, LAB.arm, LAB.intakeCalc],
    features: ["rigid", "single", "place", "levels"],
    source: `${P}P6`,
  },
  {
    id: "P7",
    name: "Pivot + telescoping arm",
    winsWhen: "Targets spread out (floor and high, both sides) or reach over an obstacle.",
    failsWhen: "Slop at the shoulder grows at the tip, the big moving mass tips and settles slowly, two-axis motion is hard to program.",
    difficulty: 4,
    difficultyNote: "14 to 18 motors, 105 to 115 lb (our estimate)",
    simpleVersion: "Drop the telescope (P8), or use an elevator (P6).",
    labs: [LAB.pinkArm, LAB.arm],
    features: ["rigid", "single", "place", "levels", "floor"],
    source: `${P}P7`,
  },
  {
    id: "P8",
    name: "Single-pivot arm with a roller claw",
    winsWhen: "One or two heights that sit on an arc, pieces from a station or the floor on the same side.",
    failsWhen: "A long arm on a small base tips; the reach is limited.",
    difficulty: 2,
    difficultyNote: "10 to 12 motors, 80 to 100 lb (our estimate)",
    simpleVersion: "This is already the simple version. Add hard-stop positions and a gas spring.",
    labs: [LAB.arm, LAB.motors],
    features: ["rigid", "single", "place"],
    source: `${P}P8`,
  },
  {
    id: "P9",
    name: "Double-jointed arm",
    winsWhen: "Same job as P7 when a telescope will not fit.",
    failsWhen: "Two high-reduction joints that affect each other, plus kinematics software.",
    difficulty: 5,
    difficultyNote: "Hardest arm choice (our estimate)",
    simpleVersion: "None. Use P6 or P8.",
    labs: [LAB.arm],
    features: [],
    source: `${P}P9`,
  },
  {
    id: "P10",
    name: "Floor intake + hand-off to an elevator or arm (add-on)",
    winsWhen: "Pieces on the floor that have to end up high or placed precisely.",
    failsWhen: "The hand-off, and an intake that sticks out where it gets hit.",
    difficulty: null,
    difficultyNote: "Adds 3 to 4 motors, 10 to 15 lb and one difficulty step (our estimate)",
    simpleVersion: "Skip the hand-off: let the end effector reach the floor itself, or stay station-fed.",
    labs: [LAB.intakeLab, LAB.intakeCalc],
    features: ["floor", "place"],
    source: `${P}P10`,
  },
  {
    id: "P11",
    name: "Endgame mechanisms (add-on)",
    winsWhen: "The climb is worth clearly more than what the same weight and time would add to scoring.",
    failsWhen: "Hard multi-stage climbs that eat the build season (2019 level 3 style lifts, 2022 traversal).",
    difficulty: null,
    difficultyNote: "Balance 0 to 1, hook and winch 2, telescope 2 to 3, multi-stage 4 to 5 (our estimate)",
    simpleVersion: "One-axis hook and winch.",
    labs: [LAB.climb, LAB.climberSim, LAB.motors],
    features: ["climb", "balance"],
    source: `${P}P11`,
  },
  {
    id: "P12",
    name: "Support robot (runner, herder, defender)",
    winsWhen: "A third robot job that needs only a drive base: herding, carrying, passing, defence.",
    failsWhen: "It is not a design goal. Every robot should still be able to do it when its main mechanism breaks.",
    difficulty: 1,
    difficultyNote: "Drive base only (our estimate)",
    simpleVersion: "A reliable swerve base and a practised driver.",
    labs: [LAB.drive, LAB.motors],
    features: [],
    source: `${P}P12`,
  },
];

export function archPatternById(id: ArchPatternId): ArchPattern {
  const found = ARCH_PATTERNS.find((p) => p.id === id);
  if (!found) throw new Error(`Unknown pattern ${id}`);
  return found;
}

export function isArchPatternId(value: string): value is ArchPatternId {
  return ARCH_PATTERNS.some((p) => p.id === value);
}

// ---- Robots --------------------------------------------------------------------------------------

export interface PastRobot {
  id: string;
  team: number;
  teamName: string;
  name: string;
  year: PastYear;
  result: string;
  pattern: ArchPatternId;
  mechanisms: readonly RobotMechanism[];
  architecture: string;
  why: readonly string[];
  /** Our judgement for a team like ours. */
  copy: readonly string[];
  skip: readonly string[];
  links: readonly RobotLink[];
  source: string;
}

const CD = "https://www.chiefdelphi.com/t/";
const l = (kind: RobotLinkKind, label: string, url: string): RobotLink => ({ kind, label, url });

export const PAST_ROBOTS: readonly PastRobot[] = [
  {
    id: "4414-2026",
    team: 4414,
    teamName: "HighTide",
    name: "Ripcurrent",
    year: 2026,
    result: "World Champion (captain), 70-2 official record",
    pattern: "P4",
    mechanisms: ["floor intake", "hopper", "shooter", "turret"],
    architecture: "Single-stream turret fed by a rotating floor (spindexer) inside a very large hopper; no climber.",
    why: [
      "Hopper holds 85+ balls under the trench and 100+ with a net: chamfered 25 x 32 in frame and bumpers used as hopper walls.",
      "Three motors on the spindexer keep the single stream fed: about 12 to 14 balls/s without gaps.",
      "Four Kraken X44 on a 3 in flywheel; turret at 55.7:1; shots compensate for robot tilt and motion.",
      "Drive geared low at 7.67:1 to save current.",
    ],
    copy: ["Low drive gearing and current limits set from real practice matches.", "Treat hopper volume as something to design for from the first sketch."],
    skip: ["The turret, custom swerve plates and structural bumpers. 22 motors needs serious logging and tuning."],
    links: [
      l("binder", "Binder website", "https://2026.team4414.com"),
      l("thread", "Binder thread", `${CD}team-4414-hightide-2026-tech-binder-ripcurrent/519602`),
    ],
    source: "Knowledge base ch. 16 A2; ch. 24 A1 to A4 and Part D",
  },
  {
    id: "2910-2026",
    team: 2910,
    teamName: "Jack in the Bot",
    name: "Re•Blitz",
    year: 2026,
    result: "Einstein finalist; rebuilt in 3 weeks mid-season",
    pattern: "P2",
    mechanisms: ["floor intake", "hopper", "shooter"],
    architecture: "One slap-down intake, powered roller floor, fixed 4-ball-wide drum, hopper of 50+ balls, no climber.",
    why: [
      "Measured over 30 balls/s, 34 balls/s at best over a full hopper.",
      "The first robot had no hopper and went 7-10 at one event; the rebuild went 15-2 and 14-1.",
      "Thicker everywhere it got hit: 2x2 bash bar, about 0.6 in intake plates, #35 chain.",
      "Intake pivot 40:1; deploying it also pushes the hopper out.",
    ],
    copy: ["Read the two briefs side by side to see why a design failed.", "One intake, and climbing in the written won't-do list."],
    skip: ["Matching the 4-wide drum and four feeder motors."],
    links: [
      l("thread", "Release thread", `${CD}2910-cad-and-tech-binder-release-2026/521705`),
      l("binder", "Re•Blitz tech brief", "https://drive.google.com/file/d/1r-6zR4afbr_BpeZfWwcM5XL1N74FjScI/view"),
      l("CAD", "Re•Blitz CAD", "https://2910.onshape.com/documents/dfb391aac173a4555d00a5b5/w/3dc64f602735252892b0e47b/e/6c654da4eb6b1710fb0900bd"),
      l("code", "Code", "https://github.com/FRCTeam2910/2026CompetitionRobot-Public"),
    ],
    source: "Knowledge base ch. 16 A1",
  },
  {
    id: "2046-2026",
    team: 2046,
    teamName: "Bear Metal",
    name: "Bearricade Mk.II",
    year: 2026,
    result: "Einstein finalist; PNW District Championship winner",
    pattern: "P2",
    mechanisms: ["floor intake", "hopper", "shooter"],
    architecture: "3-roller slap-down intake, stepped roller floor, two-lane fixed drum with a wide-range hood.",
    why: [
      "Holds 60 balls under the trench, 75 to 80 over the bump.",
      "Ten 1.25 in floor rollers, each 21:20 faster than the last (1410 to 2297 RPM), spread the balls out.",
      "4 in drum held at 3000 RPM; hood from -10 to 60 degrees, so it can even shoot backwards under defence.",
      "Deleted the climber: 6 lb and hopper space for 10 points was not worth it.",
    ],
    copy: ["The climb-or-hopper sum, done in a spreadsheet before deciding.", "Prototype robots with a written list of what each one taught."],
    skip: ["Building two competition robots and a new one in week 7."],
    links: [
      l("binder", "Binder (60 pages)", "https://drive.google.com/file/d/1YBlY312kMTiV29boVv6xRt87foDIU9lk/view"),
      l("thread", "Release thread", `${CD}2046-cad-and-tech-binder-release-2026/523823`),
    ],
    source: "Knowledge base ch. 16 A3",
  },
  {
    id: "2056-2026",
    team: 2056,
    teamName: "OP Robotics",
    name: "Desperate Measures",
    year: 2026,
    result: "Hopper Division winner; Ontario champion",
    pattern: "P4",
    mechanisms: ["floor intake", "hopper", "shooter", "turret"],
    architecture: "Rack-extending intake, roller hopper floor, belt singulator, turreted shooter.",
    why: [
      "Replaced a hopperless first robot that could not reach enough balls per second.",
      "Two Kraken X60 on a 4 in wheel; turret 50:1 with ±185 degrees; hood 77.5:1.",
      "A low stator current limit lets the intake give way like a spring when hit.",
      "Code watches current to unjam the hopper and keeps a minimum ball count while passing.",
    ],
    copy: ["Current limits as intake compliance.", "Auto made of simple drive-to-point moves."],
    skip: ["Turret plus singulator (20 motors) for a mid-level team."],
    links: [
      l("binder", "Binder", "https://2056.ca/wp-content/uploads/2026/10/OPR26-B-2056-Technical-Binder.pdf"),
      l("thread", "Release thread", `${CD}team-2056-op-robotics-2026-technical-binder-release/525183`),
    ],
    source: "Knowledge base ch. 16 A4",
  },
  {
    id: "1678-2026",
    team: 1678,
    teamName: "Citrus Circuits",
    name: "Limestone",
    year: 2026,
    result: "Milstein Division winner, 61-9 official",
    pattern: "P2",
    mechanisms: ["floor intake", "hopper", "shooter", "climber"],
    architecture: "Full-width slap-down intake, roller floor, ball tunnel, full-width drum shooter, expanding hopper, level 1 climb.",
    why: [
      "3.5 in drum with grip tape on four Kraken X60; 9 of 21 motors are in the shooting path.",
      "The tunnel brings balls to about 70% of shot speed before the drum.",
      "Fires only when aim, drum, hood and speed are all in tolerance.",
      "Drive 7.03:1 on 4 in wheels.",
    ],
    copy: ["The simplest top-level layout to study: intake, floor, tunnel, drum in a line.", "Public code and a public shot table."],
    skip: ["Twenty-one motors.", "The custom scouting system."],
    links: [
      l("page", "Robot page", "https://www.citruscircuits.org/2026-robot"),
      l("CAD", "CAD", "https://1678.onshape.com/documents/acdaaf42764a293a9452326d/w/f887ef4c6a254c09c73344c3/e/a9684fa7665096e977b19c44"),
      l("code", "Code", "https://github.com/frc1678/C2026-Public"),
    ],
    source: "Knowledge base ch. 16 A5; ch. 24 B and Part D",
  },
  {
    id: "5940-2026",
    team: 5940,
    teamName: "BREAD",
    name: "Lemon Puff",
    year: 2026,
    result: "Archimedes Division winner (a mid-season rebuild)",
    pattern: "P2",
    mechanisms: ["floor intake", "hopper", "shooter"],
    architecture: "Single-roller slap-down intake, belt floor, 4.5-ball-wide shooter, vertical hopper extension.",
    why: [
      "Hopper extends upward to 75 balls.",
      "One 2 in roller on the intake, chosen to cut failure points.",
      "Four Kraken X60 on the shooter, 0.625 in compression, 3 in drum.",
      "Started the season with a double turret and replaced it.",
    ],
    copy: ["A single intake roller, and a curved ramp that keeps compression constant."],
    skip: ["Four cameras on a Mac Mini."],
    links: [
      l("binder", "Binder website", "https://technicalbinder.team5940.org/"),
      l("code", "Code", "https://github.com/BREAD5940/2026-Onseason"),
      l("thread", "Release thread", `${CD}team-5940-bread-2026-cad-code-and-technical-binder-release/521214`),
    ],
    source: "Knowledge base ch. 16 A6",
  },
  {
    id: "6800-2026",
    team: 6800,
    teamName: "Valor",
    name: "Downpour",
    year: 2026,
    result: "Curie Division winner; switched from turret to drum mid-season",
    pattern: "P2",
    mechanisms: ["floor intake", "hopper", "shooter", "climber"],
    architecture: "25.5 in slap-down intake, roller indexer, fixed drum shooter, hopper on the bumpers, level 1 hooks.",
    why: [
      "Dropped the turret because a single stream was too slow and defenders starved it of balls.",
      "Hopper volume grows from 4613 to 8684 cubic inches when extended.",
      "Swapped a 2x1 crash bar for a 1 in round tube after the 2x1 bent in and stalled the rollers.",
      "A second powered intake roller was removed to save weight and current.",
    ],
    copy: ["Hopper panels mounted on the bumpers.", "Testing whether the extra motor really helps, then taking it off."],
    skip: ["Cycloidal pivot gearboxes unless you already use them."],
    links: [
      l("binder", "Technical packet", "https://drive.google.com/file/d/11rQrMwCIseY18JbKFytGLXSd__x1JP1S/view"),
      l("thread", "CAD release thread", `${CD}frc-6800-valor-2026-robot-cad-release/520715`),
    ],
    source: "Knowledge base ch. 16 A7",
  },
  {
    id: "1690-2026",
    team: 1690,
    teamName: "Orbit",
    name: "Kepler",
    year: 2026,
    result: "Galileo Division winner",
    pattern: "P4",
    mechanisms: ["floor intake", "hopper", "shooter", "turret"],
    architecture: "Roller and belt feed into a turret on an 8 in thin bearing. The turret robot others copied.",
    why: [
      "Moved to a lower drive ratio and spiked wheels over one weekend: top speed was never reached.",
      "Belts run faster than the floor (95 vs 75 rev/s); feeder wheels at 60% of shooter wheel speed.",
      "No added flywheel mass; hood geared 77.3:1.",
      "Controller rumble warns the driver as battery voltage drops.",
    ],
    copy: ["The low-battery rumble and slowing the conveyor when the shooter sags."],
    skip: ["The turret."],
    links: [
      l("thread", "CAD release thread", `${CD}frc-orbit-1690-2026-robot-cad-release/520673`),
      l("CAD", "CAD", "https://orbit1690.onshape.com/documents/d09a47dbfc1b125f63a78ac7/w/d71d2275472653904f9b717a/e/03166dd8363262636c9f6b66"),
    ],
    source: "Knowledge base ch. 16 A10",
  },
  {
    id: "341-2026",
    team: 341,
    teamName: "Miss Daisy",
    name: "Miss Daisy XXIV",
    year: 2026,
    result: "Won district events (16-1, 17-0), faded at championship level",
    pattern: "P4",
    mechanisms: ["floor intake", "shooter", "turret", "climber"],
    architecture: "No hopper: a 4-wide intake necked to one stream into a 360 degree turret. A useful counter-example.",
    why: [
      "Dominated weeks 1 to 3, then the roughly 10 balls/s single stream was not enough.",
      "115 lb and 27 x 27 in.",
      "Regeared to 7.67:1 after brownouts.",
      "A 68-page binder with wheel tests and a feed-rate test rig.",
    ],
    copy: ["The process: weighted choice tables, wheel tests, a test rig that measures balls per second."],
    skip: ["The hopperless idea in a bulk game."],
    links: [
      l("binder", "Design binder", "https://drive.google.com/file/d/1y0sSbxzhdr3eIkk9ITZE0bLkUDm9M48Z/view"),
      l("code", "Code", "https://github.com/Team341/FRC2026-Public"),
      l("thread", "Release thread", `${CD}team-341-miss-daisy-2026-cad-code-and-documentation-release/521088`),
    ],
    source: "Knowledge base ch. 16 A9",
  },
  {
    id: "2910-2025",
    team: 2910,
    teamName: "Jack in the Bot",
    name: "Spectre",
    year: 2025,
    result: "World Champion (first pick of 1323), 66-7 official",
    pattern: "P7",
    mechanisms: ["floor intake", "arm", "climber"],
    architecture: "No elevator: a pivoting, telescoping arm that picks up, scores both directions and climbs.",
    why: [
      "Design rule: every move and score in 0.25 to 0.5 s.",
      "Pivot 120.83:1 and extension 6.28:1, three Kraken X60 each.",
      "A 10 lb brass bar counters the moving arm.",
      "Four cameras and auto scoring: the driver picks only level and side.",
    ],
    copy: ["Writing speed targets as numbers before designing.", "Auto-align so the driver only picks the target."],
    skip: ["The telescoping arm. An elevator is far easier to build and program."],
    links: [
      l("binder", "Tech brief", "https://drive.google.com/file/d/1bjl1LJRS1vXOiLeVq6HdaQw0rmdQOUhk/view"),
      l("thread", "Release thread", `${CD}2910-cad-and-tech-binder-release-2025/500310`),
      l("CAD", "CAD", "https://2910.onshape.com/documents/f33ab032b00dc4b711aa86a6/w/951c0955d38b370eab02b587/e/415a66cb7efdf4aba6199086"),
    ],
    source: "Knowledge base ch. 16 B1",
  },
  {
    id: "1323-2025",
    team: 1323,
    teamName: "MadTown Robotics",
    name: "2025 robot",
    year: 2025,
    result: "World Champion (captain), 53-3 official",
    pattern: "P7",
    mechanisms: ["floor intake", "elevator", "arm", "climber"],
    architecture: "Four-stage elevator that pivots on a shoulder, with a two-axis differential wrist.",
    why: [
      "Elevator runs on one Kraken X60 at 6.875:1; it is light and mostly horizontal under load.",
      "Shoulder geared 182.25:1 with one X44 on each side.",
      "Separate coral and algae floor intakes on one shared shaft.",
      "Climbs with the existing elevator and shoulder, with no separate lift.",
    ],
    copy: ["Reusing mechanisms you already have for the climb."],
    skip: ["The pivoting elevator and differential wrist."],
    links: [
      l("binder", "Binder", "https://drive.google.com/file/d/1Y2ooTZMBNoViMZ6R4wYOkom1mhIIqF-R/view"),
      l("thread", "Binder thread", `${CD}1323-2025-tech-binder/500435`),
    ],
    source: "Knowledge base ch. 16 B2",
  },
  {
    id: "254-2025",
    team: 254,
    teamName: "The Cheesy Poofs",
    name: "Undertow",
    year: 2025,
    result: "Milstein finalist, 42-7 official",
    pattern: "P6",
    mechanisms: ["floor intake", "elevator", "arm", "climber"],
    architecture: "Two-stage elevator, wrist, floor intake and station funnel, winch climber.",
    why: [
      "Elevator travels about 52 in in about 0.3 s on two Kraken X60.",
      "Wrist turns 210 degrees in about 0.2 s; intake deploys in about 0.15 s.",
      "A wedge shape lines the end effector up on the reef pipe.",
      "Every action had a written time target before design.",
    ],
    copy: ["Funnel-shaped guides that forgive aiming error.", "Belts inside the elevator tubes."],
    skip: ["Chasing 0.3 s travel before you have a tested, reliable elevator."],
    links: [
      l("binder", "Binder", "https://media.team254.com/2025/09/985607eb-2025-Tech-Binder-254.pdf"),
      l("thread", "Binder thread", `${CD}team-254-presents-2025-undertow-technical-binder-code-q-a/506115`),
    ],
    source: "Knowledge base ch. 16 B3",
  },
  {
    id: "2056-2025",
    team: 2056,
    teamName: "OP Robotics",
    name: "Lightning",
    year: 2025,
    result: "Daly Division winner, 68-7 official",
    pattern: "P6",
    mechanisms: ["floor intake", "elevator", "arm", "climber"],
    architecture: "Two-stage elevator with a simple arm and gripper, floor intake with a piece straightener.",
    why: [
      "Elevator full travel in about 0.6 s on two Kraken X60 at 5:1.",
      "Climber weighs 4.5 lb.",
      "Straightener sides run on separate motors and reverse on a jam.",
      "Weight cut list to fit the limit: thin formed sheet, hollow shafts, small motors.",
    ],
    copy: ["A very light winch climber.", "Simple 2D camera tracking."],
    skip: ["The floor intake and hand-off until the elevator is reliable."],
    links: [
      l("binder", "Binder", "https://2056.ca/wp-content/uploads/2025/05/OPR25-2056-Technical-Binder.pdf"),
      l("thread", "Release thread", `${CD}team-2056-op-robotics-2025-technical-binder-release/502550`),
    ],
    source: "Knowledge base ch. 16 B4",
  },
  {
    id: "1678-2025",
    team: 1678,
    teamName: "Citrus Circuits",
    name: "SubLime",
    year: 2025,
    result: "Three regionals listed; 57-8 official record",
    pattern: "P6",
    mechanisms: ["floor intake", "elevator", "arm", "climber"],
    architecture: "Full-width coral floor intake, funnel, pivoting end effector on a two-stage elevator, separate algae intake, deep climb.",
    why: [
      "Intake takes coral in any orientation.",
      "Elevator on 2 motors at 3:1; end effector pivot about 45.5:1.",
      "18 motors total, single driver.",
      "A 5/16 in plate under the elevator is its hard stop.",
    ],
    copy: ["Public code with every ratio, limit and set point.", "A solid hard stop to zero against."],
    skip: ["Two separate intakes."],
    links: [
      l("CAD", "CAD", "https://1678.onshape.com/documents/0d5fb3dc444f66866c3df100/w/3aa4dce6ea2c22f3ef57d096/e/0f84fb27f2a02ead9cf842de"),
      l("code", "Code", "https://github.com/frc1678/C2025-Public"),
    ],
    source: "Knowledge base ch. 24 B2, B3, B5",
  },
  {
    id: "5409-2025",
    team: 5409,
    teamName: "",
    name: "Cobra",
    year: 2025,
    result: "World #23 by EPA, 46-6 record",
    pattern: "P6",
    mechanisms: ["elevator", "arm"],
    architecture: "Elevator, pivot and one motor driving six rollers. Coral only, fed from the station, no climb.",
    why: [
      "One motor runs all six end effector rollers.",
      "A four-coral top level auto.",
      "One camera (a single Limelight).",
      "Details come from a team member's post, not a binder.",
    ],
    copy: ["Nearly all of it: this is the recipe for a mid-level elevator robot."],
    skip: ["Skipping the climb. In 2025 a deep climb was worth having."],
    links: [l("thread", "Simple robots thread", `${CD}simple-robots/517872`)],
    source: "Knowledge base ch. 21 sections 4.6 and 6.4",
  },
  {
    id: "118-2025",
    team: 118,
    teamName: "Robonauts",
    name: "Everybot 2025",
    year: 2025,
    result: "Public low-cost design; Everybot teams often captained alliances",
    pattern: "P1",
    mechanisms: ["arm", "climber"],
    architecture: "Coral basket for the lowest level, algae arm for the processor, winch and ratchet strap deep climb.",
    why: [
      "About 79 lb and about $1,400, built with hand tools.",
      "Deep climb earned the climb ranking point with little help.",
      "Its climb latch was widely copied.",
      "Scores 70 of 100 on our design rubric: easy to build, limited in scoring.",
    ],
    copy: ["A published simple design for any part you cannot solve yourself."],
    skip: ["Stopping there: piece sensor, swerve and auto-align are the next steps."],
    links: [l("page", "Everybot site", "https://www.118everybot.org/")],
    source: "Knowledge base ch. 21 sections 4.6 and 6.4; ch. 02 section 4.3",
  },
  {
    id: "2056-2024",
    team: 2056,
    teamName: "OP Robotics",
    name: "Low-Key",
    year: 2024,
    result: "Galileo Division winner, 67-3 official",
    pattern: "P5",
    mechanisms: ["floor intake", "shooter", "arm", "climber"],
    architecture: "Under-bumper intake feeding a shooter on one pivoting arm; pneumatic climber.",
    why: [
      "One motor drives the whole intake; about 1/8 in compression on carpet and 1/4 in on the note.",
      "Flywheels at 8000 and 4000 RPM for spin, 5/8 in compression.",
      "Pivot about 107:1 with glued gears, so no extra encoder is needed.",
      "Climber is two air cylinders and retracts if power is lost.",
    ],
    copy: ["One of the simplest top robots of its year. Copy the one-path intake to shooter."],
    skip: ["The steel front bar and inverted swerve motor changes."],
    links: [
      l("binder", "Binder", "https://2056.ca/wp-content/uploads/2024/05/OPR24-2056-Technical-Binder.pdf"),
      l("thread", "Release thread", `${CD}team-2056-op-robotics-2024-technical-binder-release/465867`),
    ],
    source: "Knowledge base ch. 16 B5 (binder pages 4 to 20)",
  },
  {
    id: "254-2024",
    team: 254,
    teamName: "The Cheesy Poofs",
    name: "Vortex",
    year: 2024,
    result: "Einstein finalist, 45-5-1 official",
    pattern: "P4",
    mechanisms: ["floor intake", "shooter", "turret", "elevator", "climber"],
    architecture: "Under-bumper intake, a feeder that carries the note around a turret, plus a small amp elevator.",
    why: [
      "Turret turns 720 degrees, geared 46.4:1.",
      "Hood 131.7:1 from 10 to 50 degrees.",
      "Climbs in about 1 s.",
      "Ratios were read from a scanned binder, so check the PDF before relying on one.",
    ],
    copy: ["The under-bumper intake and written time targets."],
    skip: ["The turret and note path around it, and the second scoring mechanism."],
    links: [
      l("binder", "Binder", "https://media.team254.com/2024/10/8f2607a0-2024-Tech-Binder.pdf"),
      l("thread", "Binder thread", `${CD}team-254-presents-2024-vortex-technical-binder-code-q-a/472576`),
    ],
    source: "Knowledge base ch. 16 B10",
  },
  {
    id: "9496-2024",
    team: 9496,
    teamName: "LYNK",
    name: "2024 robot",
    year: 2024,
    result: "World #53 by EPA; won the North Carolina district championship",
    pattern: "P5",
    mechanisms: ["floor intake", "shooter", "climber"],
    architecture: "\"Just a ramp\": under-bumper intake straight into a fixed shooter, simple climbers.",
    why: [
      "No shooter pivot and no turret.",
      "EPA 42.5 (a measure of points added).",
      "Ranked 1st at three events.",
      "5-0 in district championship playoffs.",
    ],
    copy: ["The whole idea: short piece path, fixed shot, lots of practice."],
    skip: ["Nothing stands out. Add a second shot preset only after it works."],
    links: [],
    source: "Knowledge base ch. 21 sections 4.5 and 6.4",
  },
  {
    id: "1678-2024",
    team: 1678,
    teamName: "Citrus Circuits",
    name: "Nik",
    year: 2024,
    result: "Two regionals listed; 56-12-1 official record",
    pattern: "P5",
    mechanisms: ["floor intake", "shooter", "elevator", "climber"],
    architecture: "Over-bumper intake, three-way indexer, angled shooter, amp elevator, hook climber with trap.",
    why: [
      "Intake plates changed to polycarbonate with thin aluminium after aluminium bent.",
      "Whole intake on 6 bolts, swapped once or twice an event.",
      "Two beam breaks tell auto when a note is missed.",
      "20 motors.",
    ],
    copy: ["An intake you can swap with a few bolts.", "Sensors that let auto skip a missed piece."],
    skip: ["Amp elevator plus trap climber."],
    links: [
      l("page", "Robot page", "https://www.citruscircuits.org/2024-robot"),
      l("CAD", "CAD", "https://cad.onshape.com/documents/05760c4d8b40fba37db8fa48/w/f31b499c519e8471cced93dc/e/b53dde24ab8b46d679af9944"),
      l("code", "Code", "https://github.com/frc1678/C2024-Public"),
    ],
    source: "Knowledge base ch. 04 section 3.3; ch. 24 B2, B3",
  },
  {
    id: "254-2023",
    team: 254,
    teamName: "The Cheesy Poofs",
    name: "Breakdown",
    year: 2023,
    result: "First pick of Archimedes alliance 1, 36-5 official",
    pattern: "P6",
    mechanisms: ["floor intake", "elevator", "arm"],
    architecture: "Elevator plus a tilted sliding carbon fibre stage with a roller claw, and a floor intake.",
    why: [
      "Elevator covers 41.5 in in 0.4 s on one motor.",
      "About 31 lb of steel belly pans lower the centre of gravity.",
      "Chose not to pick up sideways cones at all.",
      "Climbed last to fit one more cycle.",
    ],
    copy: ["Writing down what you will not do.", "Ballast down low when you have weight to spare."],
    skip: ["The sliding carbon fibre stage."],
    links: [
      l("binder", "Binder", "https://media.team254.com/2023/10/90bc07c6-2023-Tech-Binder-V6.pdf"),
      l("thread", "Binder thread", `${CD}team-254-presents-2023-breakdown-technical-binder-code-q-a/443167`),
    ],
    source: "Knowledge base ch. 16 B6",
  },
  {
    id: "2056-2023",
    team: 2056,
    teamName: "OP Robotics",
    name: "Uppercut",
    year: 2023,
    result: "Archimedes rank 1 captain, 61-8 official",
    pattern: "P9",
    mechanisms: ["floor intake", "arm"],
    architecture: "Double-jointed arm with gas shocks helping the shoulder.",
    why: [
      "Shoulder geared 133:1 and elbow 138:1.",
      "Two 50 lb gas shocks hold up the arm's weight.",
      "Backlash was designed out so the motor encoder is enough.",
      "A steel bar at the rear lowers the centre of gravity.",
    ],
    copy: ["Gas shock counterbalance on any heavy arm."],
    skip: ["The second joint. Coupled arms are among the hardest things to build and program."],
    links: [
      l("binder", "Binder", "https://2056.ca/wp-content/uploads/2023/05/2023_Tech_Binder_OPR2056.pdf"),
      l("thread", "Release thread", `${CD}team-2056-op-robotics-technical-binder-release/437553`),
    ],
    source: "Knowledge base ch. 16 B7",
  },
  {
    id: "4414-2023",
    team: 4414,
    teamName: "HighTide",
    name: "Tsunami",
    year: 2023,
    result: "World Champion (with 1323), 60-10-1 official",
    pattern: "P6",
    mechanisms: ["floor intake", "elevator", "arm"],
    architecture: "Belt-driven continuous elevator with an arm and wrist.",
    why: [
      "Elevator 5.6:1 on a 36-tooth, 18 mm belt pulley.",
      "Constant-force springs help lift the stages (they wore out several sets).",
      "Built light and stiff with little backlash, so tuning was easy.",
      "Changed the wrist design late in the season.",
    ],
    copy: ["\"Light and low backlash\" before clever control code."],
    skip: ["Machined custom parts you cannot make."],
    links: [l("thread", "Robot thread", `${CD}team-4414-hightide-2023-robot-tsunami/428584`)],
    source: "Knowledge base ch. 24 A9",
  },
  {
    id: "1923-2023",
    team: 1923,
    teamName: "",
    name: "2023 robot",
    year: 2023,
    result: "Won both district events; EPA 98th percentile",
    pattern: "P8",
    mechanisms: ["arm"],
    architecture: "One shoulder joint plus rollers in a very small frame.",
    why: [
      "A single moving joint.",
      "EPA 62.6 (a measure of points added).",
      "Small frame helps balancing with three robots.",
      "The source warns that a tiny package is simple to imagine but not simple to build.",
    ],
    copy: ["One joint and rollers as the first design to beat."],
    skip: ["Shrinking the frame as far as they did."],
    links: [l("thread", "Simple robots thread", `${CD}simple-robots/517872`)],
    source: "Knowledge base ch. 21 section 4.4",
  },
  {
    id: "254-2022",
    team: 254,
    teamName: "The Cheesy Poofs",
    name: "Sideways",
    year: 2022,
    result: "World Champion (first pick), 50-5-1 official",
    pattern: "P4",
    mechanisms: ["floor intake", "shooter", "turret", "climber"],
    architecture: "Two folding intakes, a colour-sorting serializer, a turret with hood, and a traversal climber.",
    why: [
      "Over 90% accuracy required; 2 balls in under 1.5 s.",
      "9 in shooter wheel with matched back rollers, so no backspin and fewer bounce-outs.",
      "Turret ±120 degrees at 45:1; shoots while moving.",
      "Intakes fold back when hit.",
    ],
    copy: ["Back rollers for a consistent shot, and intakes that give way."],
    skip: ["Turret and traversal climber."],
    links: [
      l("binder", "Binder", "https://media.team254.com/2022/10/8f2407a5-Team_254_Tech_Binder_2022.pdf"),
      l("thread", "Binder thread", `${CD}team-254-presents-2022-recap-technical-binder-and-strategy-presentation/415951`),
    ],
    source: "Knowledge base ch. 16 B8",
  },
  {
    id: "1678-2022",
    team: 1678,
    teamName: "Citrus Circuits",
    name: "Margie",
    year: 2022,
    result: "Three regionals listed; on Einstein that year",
    pattern: "P3",
    mechanisms: ["floor intake", "shooter", "climber"],
    architecture: "Motor-deployed intake, colour-sorting indexer, adjustable hood shooter, traversal climber, no turret.",
    why: [
      "Back rollers add backspin to stop bounce-outs.",
      "A printed hood backing gives even compression.",
      "Wrong-colour balls are ejected automatically.",
      "Traversal climb in 8 to 10 s.",
    ],
    copy: ["An adjustable hood with no turret."],
    skip: ["Traversal climb."],
    links: [
      l("CAD", "CAD", "https://cad.onshape.com/documents/5171f477c0b2b518f0252641/w/cbf30882b3a7cbd588a0ad5a/e/a8d11c6d37daaefe163e2d01"),
      l("code", "Code", "https://github.com/frc1678/C2022-Public"),
      l("page", "Shooter write-up", "https://www.frcdesign.org/mechanism-examples/shooter/1678_2022_shooter/"),
    ],
    source: "Knowledge base ch. 24 B2, B3; ch. 05 section 10",
  },
  {
    id: "971-2022",
    team: 971,
    teamName: "Spartan Robotics",
    name: "2022 robot",
    year: 2022,
    result: "Turing division finalist, 40-12 official",
    pattern: "P4",
    mechanisms: ["floor intake", "catapult", "turret", "climber"],
    architecture: "A catapult on a turret, on a six-wheel drive base instead of swerve.",
    why: [
      "The prototype catapult was more consistent than the flywheel when ball pressure varied.",
      "Turret geared 102.4:1.",
      "Low gearing (8.75:1) for short sprints and defence.",
      "They counted degrees of freedom (16) to control scope.",
    ],
    copy: ["Prototyping two shooter types before choosing."],
    skip: ["The catapult turret."],
    links: [l("binder", "Design document", "https://www.frc971.org/_files/ugd/00c1f8_d1dfd21a0c9141c38ac28480476eece2.pdf")],
    source: "Knowledge base ch. 16 B9",
  },
  {
    id: "4414-2022",
    team: 4414,
    teamName: "HighTide",
    name: "Cutback",
    year: 2022,
    result: "Championship finalist",
    pattern: "P4",
    mechanisms: ["floor intake", "shooter", "turret", "climber"],
    architecture: "Turreted shooter with double hood rollers and a steep shot.",
    why: [
      "80 degree shot angle.",
      "Modular 2x2 drive rails for easy mounting changes.",
      "Cable chain for the turret worked but cost weight and space.",
      "No binder: these notes come from the team's forum thread.",
    ],
    copy: ["Modular frame rails you can add to."],
    skip: ["The turret."],
    links: [l("thread", "Robot thread", `${CD}team-4414-hightide-2022-robot-cutback/404398`)],
    source: "Knowledge base ch. 24 A9",
  },
  {
    id: "254-2020",
    team: 254,
    teamName: "The Cheesy Poofs",
    name: "Dreadnought",
    year: 2020,
    result: "Season cancelled, so no Championship result",
    pattern: "P4",
    mechanisms: ["floor intake", "hopper", "shooter", "turret"],
    architecture: "Three-roller intake on an air-powered four-bar, rotating-floor serializer, turreted shooter.",
    why: [
      "Steel rollers plus 2 in flex wheels on one motor.",
      "A rotating floor with a brush agitator keeps sticky balls moving.",
      "The binder is image-only, so our notes on it are short.",
      "Turrets were common at the top that season.",
    ],
    copy: ["Power both sides of a feeder when the piece is sticky."],
    skip: ["The turret."],
    links: [
      l("binder", "Binder", "https://media.team254.com/2021/07/959307c8-Team-254-Tech-Binder-2020.pdf"),
      l("thread", "Q and A thread", `${CD}team-254-presents-dreadnought-2020-2021-technical-binder-q-a/395066`),
    ],
    source: "Knowledge base ch. 04 section 3; ch. 05 section 10",
  },
];

export interface PastRobotFilter {
  year?: PastYear | null;
  mechanism?: RobotMechanism | null;
  pattern?: ArchPatternId | null;
  team?: number | null;
  text?: string;
}

export function filterPastRobots(filter: PastRobotFilter, robots: readonly PastRobot[] = PAST_ROBOTS): PastRobot[] {
  const words = (filter.text ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  return robots.filter((r) => {
    if (filter.year != null && r.year !== filter.year) return false;
    if (filter.mechanism != null && !r.mechanisms.includes(filter.mechanism)) return false;
    if (filter.pattern != null && r.pattern !== filter.pattern) return false;
    if (filter.team != null && r.team !== filter.team) return false;
    if (words.length === 0) return true;
    const hay = [String(r.team), r.teamName, r.name, String(r.year), r.result, r.architecture, ...r.why, ...r.mechanisms].join(" ").toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

export function pastRobotsForPattern(id: ArchPatternId): PastRobot[] {
  return PAST_ROBOTS.filter((r) => r.pattern === id);
}

// ---- "New game? Match it" ------------------------------------------------------------------------
// Our own simple scoring: each ticked feature has a weight. A past game or pattern earns the weight
// of every ticked feature it shares. The score is that share of the total ticked weight (0 to 100).
// Ties go to the entry with fewer features the user did not tick, then to the newer game.

export interface GameMatch<T> {
  item: T;
  score: number;
  matched: GameFeature[];
  missed: GameFeature[];
}

function rank<T extends { features: readonly GameFeatureId[] }>(items: readonly T[], ticked: ReadonlySet<GameFeatureId>, tieBreak: (a: T, b: T) => number): GameMatch<T>[] {
  const chosen = GAME_FEATURES.filter((f) => ticked.has(f.id));
  const total = chosen.reduce((sum, f) => sum + f.weight, 0);
  if (total === 0) return [];
  const extras = (item: T) => item.features.filter((id) => !ticked.has(id)).length;
  return items
    .map((item) => {
      const matched = chosen.filter((f) => item.features.includes(f.id));
      const missed = chosen.filter((f) => !item.features.includes(f.id));
      const score = Math.round((100 * matched.reduce((sum, f) => sum + f.weight, 0)) / total);
      return { item, score, matched, missed };
    })
    .filter((m) => m.score > 0)
    .sort((a, b) => b.score - a.score || extras(a.item) - extras(b.item) || tieBreak(a.item, b.item));
}

export function matchPastGames(ticked: ReadonlySet<GameFeatureId>): GameMatch<PastGame>[] {
  return rank(PAST_GAMES, ticked, (a, b) => b.year - a.year);
}

export function matchArchPatterns(ticked: ReadonlySet<GameFeatureId>): GameMatch<ArchPattern>[] {
  return rank(ARCH_PATTERNS, ticked, (a, b) => (a.difficulty ?? 3) - (b.difficulty ?? 3));
}

// ---- Data lessons --------------------------------------------------------------------------------

export interface PastYearValue {
  year: PastYear;
  value: number;
}

export interface PastSeries {
  id: string;
  title: string;
  axis: string;
  unit: string;
  points: readonly PastYearValue[];
  takeaway: string;
  source: string;
}

const years = (values: readonly (readonly [PastYear, number])[]): PastYearValue[] => values.map(([year, value]) => ({ year, value }));

export const PAST_CHARTS: readonly PastSeries[] = [
  {
    id: "endgame",
    title: "How much the endgame was worth",
    axis: "Share of district points (%)",
    unit: "%",
    points: years([
      [2019, 24],
      [2020, 38],
      [2022, 29],
      [2023, 26],
      [2024, 10],
      [2025, 11],
      [2026, 1],
    ]),
    takeaway: "Price the endgame on kickoff day. It was a first priority in some years and a trap in others.",
    source: "Knowledge base ch. 21 section 1.9 (week 1 and 2 district matches; 2020 is week 1; 2026 counts tower points only)",
  },
  {
    id: "spread",
    title: "How far ahead the best robots were",
    axis: "Top 1% robot compared with the middle robot (times)",
    unit: "×",
    points: years([
      [2019, 2.2],
      [2020, 3.0],
      [2022, 3.6],
      [2023, 2.7],
      [2024, 3.1],
      [2025, 3.5],
      [2026, 6.4],
    ]),
    takeaway: "When driving sets the cycle time, a reliable simple robot stays close. When ball handling on the robot does, the layout matters much more.",
    source: "Knowledge base ch. 21 section 1.7 (ratio of 99th percentile to median season EPA)",
  },
  {
    id: "autolead",
    title: "Winning auto usually meant winning",
    axis: "Matches won by the auto leader (%)",
    unit: "%",
    points: years([
      [2019, 64],
      [2022, 80],
      [2023, 80],
      [2024, 81],
      [2025, 77],
      [2026, 76],
    ]),
    takeaway: "One dependable auto action is the cheapest way to be better than your level.",
    source: "Knowledge base ch. 21 section 1.2 (week 1 and 2 district matches in Michigan)",
  },
];

export interface PastFinding {
  title: string;
  body: string;
  source: string;
}

const CH = "Knowledge base ch. 21 section ";

export const PAST_FINDINGS: readonly PastFinding[] = [
  {
    title: "Teleop cycles win matches",
    body: "In district matches, teleop scoring made up 45% to 83% of the winner's margin. More cycles beat a bigger endgame.",
    source: `${CH}1.2`,
  },
  {
    title: "Design for the 8th-best robot",
    body: "At a Michigan district event that robot scores about 4 to 6 pieces in the easier games (about 73 balls in 2026), has a simple auto and takes the cheap endgame. It matches the State Championship bubble. It needs no more than two mechanisms.",
    source: `${CH}1.4 and 1.5`,
  },
  {
    title: "Ranking points: can one robot earn it?",
    body: "Bonuses one robot could earn alone or with a trivial partner action came in 31% to 53% of early district matches. Ones needing two capable partners came in 0% to 20%.",
    source: `${CH}1.6`,
  },
  {
    title: "Reliability beats peak ability",
    body: "A 10-cycle robot that works 60% of the time averages 6. A 7-cycle robot that works 95% of the time averages 6.7. Five mechanisms at 95% each all work only 77% of the time.",
    source: `${CH}1.7`,
  },
  {
    title: "Design for your second event",
    body: "Aim 30% above your week 1 estimate. District scores grew 18% to 37% between weeks 1-2 and weeks 5-6.",
    source: `${CH}1.11`,
  },
  {
    title: "Build the endgame or not?",
    body: "Compare the endgame points you expect with what the same weight, space and weeks would add to scoring. Build it above 1.5 times, or when it earns a ranking point you can get nearly alone. Skip it below 0.7.",
    source: `${CH}1.9 (our rule of thumb)`,
  },
  {
    title: "The simple loop wins at our level",
    body: "In every season studied, the mid-level answer was nearly the same: the easiest high-value loop done 5 to 7 times, the cheap endgame and an auto that scores the first piece.",
    source: `${CH}4.8 (the chapter's own synthesis)`,
  },
  {
    title: "Early forecasts run high",
    body: "Forecasts tended to expect too many cycles and too much from the hardest scoring method, and too little from auto and cheap endgames.",
    source: `${CH}4.8`,
  },
  {
    title: "Simple robots can be elite",
    body: "A fixed-shooter robot (9496, 2024, world #53) and a one-roller-motor elevator robot (5409, 2025, world #23) show how far a well run simple loop goes.",
    source: `${CH}4.8`,
  },
  {
    title: "Published cheap designs spread fast",
    body: "Everybot parts and public competitive concepts became the standard answer for their part of the robot within weeks. Plan to use them.",
    source: `${CH}4.8`,
  },
];
