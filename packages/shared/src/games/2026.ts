import type { GameBreakdown } from "./types";

export const GAME_2026_REBUILT: GameBreakdown = {
  year: 2026,
  gameName: "REBUILT",
  theme: "presented by Haas",
  summary:
    "Two alliances shoot foam FUEL balls into their HUB and climb a 3-level TOWER before time runs out. " +
    "The twist: each alliance's HUB alternates between active and inactive through the match, based on how " +
    "well they did in autonomous — so cycle planning has to account for dead scoring windows, not just raw speed.",
  matchDurationSeconds: 160,
  phases: [
    { id: "auto", label: "Autonomous", durationSeconds: 20, notes: "Both HUBs active. Up to 2 robots can climb TOWER Level 1 for 15 pts each." },
    { id: "transition", label: "Transition Shift", durationSeconds: 10, notes: "Both HUBs active again — a brief window between auto and driver control." },
    { id: "shift1", label: "Shift 1", durationSeconds: 25, notes: "Only one alliance's HUB is active (the one that scored less FUEL in auto)." },
    { id: "shift2", label: "Shift 2", durationSeconds: 25, notes: "Active HUB flips to the other alliance." },
    { id: "shift3", label: "Shift 3", durationSeconds: 25, notes: "Flips again." },
    { id: "shift4", label: "Shift 4", durationSeconds: 25, notes: "Flips again." },
    { id: "endgame", label: "End Game", durationSeconds: 30, notes: "Both HUBs active again. Last chance to climb the TOWER." },
  ],
  fieldZones: [
    { id: "hub", label: "Hub", description: "Central goal each alliance shoots FUEL into. Scores when a ball passes the sensor array at the top opening." },
    { id: "tower", label: "Tower", description: "3-rung climbing structure. Robots earn points for how high their bumpers clear a rung, not just for touching it." },
    { id: "depot", label: "Depot", description: "Enclosed FUEL staging area near each alliance, ~24 FUEL per depot at match start." },
    { id: "outpost", label: "Outpost / Outpost Chute", description: "Human player station — a teammate feeds FUEL to robots from here without leaving the alliance area." },
    { id: "neutral-zone", label: "Neutral Zone", description: "Center of the field (~206in x 72in), holds the bulk of loose FUEL (360-408 pieces). Robots can collect here but cannot score from it." },
    { id: "alliance-area", label: "Alliance Area", description: "Behind the human-player starting line on each side." },
  ],
  scoringActions: [
    {
      id: "fuel-hub",
      label: "Score FUEL in HUB",
      description: "1 point per ball, in auto or teleop — but only while your alliance's HUB is active for that phase.",
      pointsAuto: 1,
      pointsTeleop: 1,
      cycleable: true,
      mechanismTags: ["intake", "indexer", "shooter"],
      // Auto 20 s (both HUBs active) + transition 10 s + end game 30 s + 2 of the 4 shifts at 25 s (Table 6-2, 6-3).
      activeSecondsAuto: 20,
      activeSecondsTeleop: 10 + 30 + 2 * 25,
    },
    {
      id: "tower-l1",
      label: "Tower — Level 1",
      description: "Robot no longer touching carpet or tower base. Up to 2 robots can score this in auto (15 pts each); worth 10 pts in teleop.",
      pointsAuto: 15,
      pointsTeleop: 10,
      cycleable: false,
      mechanismTags: ["climber"],
      maxRobotsAuto: 2,
    },
    {
      id: "tower-l2",
      label: "Tower — Level 2",
      description: "Bumpers fully above the LOW rung. Teleop/endgame only.",
      pointsTeleop: 20,
      cycleable: false,
      mechanismTags: ["climber"],
    },
    {
      id: "tower-l3",
      label: "Tower — Level 3",
      description: "Bumpers fully above the MID rung. Teleop/endgame only, hardest and highest-value climb.",
      pointsTeleop: 30,
      cycleable: false,
      mechanismTags: ["climber"],
    },
  ],
  rankingPoints: [
    { id: "win", label: "Win", description: "Won the match.", points: 3 },
    { id: "tie", label: "Tie", description: "Tied the match.", points: 1 },
    { id: "energized", label: "Energized RP", description: "Alliance scored 100+ FUEL in an active HUB over the match.", points: 1 },
    { id: "supercharged", label: "Supercharged RP", description: "Alliance scored 360+ FUEL in an active HUB over the match.", points: 1 },
    { id: "traversal", label: "Traversal RP", description: "Alliance earned 50+ TOWER points over the match.", points: 1 },
  ],
  notableRules: [
    "HUB activity alternates: whichever alliance scored MORE fuel in auto gets their HUB set inactive first for Shift 1, then it flips every shift. Both HUBs are always active during Auto, the Transition Shift, and End Game.",
    "A robot can earn TOWER points once in auto AND again in teleop, but only one level per period — no stacking multiple levels in the same period.",
    "Minor foul = 5 pts to the opponent, major foul = 15 pts.",
    "504 FUEL on the field per match (up to 600 at District Championships/FIRST Championship): ~48 preloaded across robots, the rest split between depots, outpost chutes, and the neutral zone.",
  ],
  eventLevels: [
    { id: "event", label: "Regional / district event" },
    { id: "dcmp", label: "District championship" },
    { id: "cmp", label: "FIRST Championship" },
  ],
  // Manual 2026 (TU22) Table 6-4 (p.47) and Table 6-5 (p.48). The manual says champs thresholds may change in Team Updates.
  bonusRankingPoints: [
    { id: "energized", label: "Energized RP", measure: "count", actionIds: ["fuel-hub"], thresholds: { event: 100, dcmp: 240, cmp: 360 } },
    { id: "supercharged", label: "Supercharged RP", measure: "count", actionIds: ["fuel-hub"], thresholds: { event: 360, dcmp: 360, cmp: 500 } },
    { id: "traversal", label: "Traversal RP", measure: "points", actionIds: ["tower-l1", "tower-l2", "tower-l3"], thresholds: { event: 50, dcmp: 50, cmp: 50 } },
  ],
  // Manual 2026 (TU22), section 8. Page = page of the PDF.
  robotLimits: [
    { id: "perimeter", label: "Frame perimeter (all four sides added up)", type: "max", limit: 110, unit: "in", rule: "R104", page: 79, help: "Wrap a string around the frame at bumper height, pull it tight, and measure the string. Bumpers are not included." },
    { id: "height", label: "Height in starting configuration", type: "max", limit: 30, unit: "in", rule: "R104", page: 79, help: "Tallest point of the robot before the match starts, standing on a flat floor. R107 keeps the same 30 in limit while the robot plays." },
    { id: "extension", label: "Reach beyond the frame perimeter", type: "max", limit: 12, unit: "in", rule: "R105", page: 79, help: "How far anything can stick out past the frame. Only one side at a time (R106)." },
    { id: "weight", label: "Weight without bumpers and battery", type: "max", limit: 115, unit: "lb", rule: "R103", page: 78, help: "Bumpers and the battery (with its half of the Anderson connector) are left off the scale." },
    { id: "weightWithBumpers", label: "Weight with bumpers", type: "max", limit: 135, unit: "lb", rule: "R408", page: 90, help: "Robot as in R103 plus the bumpers." },
    { id: "bumperExtension", label: "Bumper sticking out from the frame", type: "max", limit: 4, unit: "in", rule: "R403", page: 88, help: "How far the bumper reaches out from the frame perimeter." },
    { id: "bumperZoneLow", label: "Bottom of the bumper zone (height off the floor)", type: "max", limit: 2.5, unit: "in", rule: "R405", page: 89, help: "Bumper padding and backing must fill the space from 2.5 in to 5.75 in off the floor. The bottom of your bumper must be at or below 2.5 in." },
    { id: "bumperZoneHigh", label: "Top of the bumper zone (height off the floor)", type: "min", limit: 5.75, unit: "in", rule: "R405", page: 89, help: "The top of your bumper must be at or above 5.75 in." },
  ],
  // FIRST drawing FE-2026 rev B ("REBUILT playing field"), sheets 3 and 4. Origin = top-left of the welded perimeter.
  fieldMap: {
    lengthIn: 651.22,
    widthIn: 317.69,
    elements: [
      // Hub centre line is 182.11 in from each end wall, on the field centre line (sheet 3); base is 47.00 square (sheets 3, 4).
      { id: "hub-a", label: "Hub", x: 182.11 - 23.5, y: 317.69 / 2 - 23.5, w: 47, h: 47, tone: "hub", source: "FE-2026 sheets 3, 4" },
      { id: "hub-b", label: "Hub", x: 651.22 - 182.11 - 23.5, y: 317.69 / 2 - 23.5, w: 47, h: 47, tone: "hub", source: "FE-2026 sheets 3, 4" },
      // Bumps: 73.00 across (sheet 4), 44.40 along the field (sheet 3), one each side of every hub.
      ...[182.11, 651.22 - 182.11].flatMap((cx, i) => [
        { id: `bump-${i}-n`, label: "Bump", x: cx - 22.2, y: 317.69 / 2 - 23.5 - 73, w: 44.4, h: 73, tone: "bump" as const, source: "FE-2026 sheets 3, 4" },
        { id: `bump-${i}-s`, label: "Bump", x: cx - 22.2, y: 317.69 / 2 + 23.5, w: 44.4, h: 73, tone: "bump" as const, source: "FE-2026 sheets 3, 4" },
      ]),
      // Trench: from the bump to the side wall (12.00 upright + opening, sheet 4); 47.00 long along the field (sheet 3).
      ...[182.11, 651.22 - 182.11].flatMap((cx, i) => [
        { id: `trench-${i}-n`, label: "Trench", x: cx - 23.5, y: 0, w: 47, h: 317.69 / 2 - 23.5 - 73, tone: "trench" as const, source: "FE-2026 sheets 3, 4" },
        { id: `trench-${i}-s`, label: "Trench", x: cx - 23.5, y: 317.69 / 2 + 23.5 + 73, w: 47, h: 317.69 / 2 - 23.5 - 73, tone: "trench" as const, source: "FE-2026 sheets 3, 4" },
      ]),
    ],
    leftOut: [
      "The tower, depots, outposts and the FUEL piles: their sizes were not read off the drawing with certainty, so they are not drawn.",
      "The drawing marks these as reference dimensions (no tolerance); controlled dimensions are on other sheets.",
    ],
    sourceNote:
      "Official FIRST drawing FE-2026 rev B, sheets 3 and 4 (reference dimensions, welded perimeter, inches). Field length 651.22 in is " +
      "measured to the diamond plate; width 317.69 in. Not for building a field: use the full drawing set.",
  },
  sourceNote:
    "Compiled 2026-08-14 from public post-kickoff summaries (frcmanual.com, team community game breakdowns), " +
    "cross-checked for internal consistency (phase durations sum to the stated 2:40 match length). " +
    "Verify exact numbers against the official 2026 FIRST Robotics Competition Game Manual before locking in " +
    "robot decisions — this is a planning aid, not a rules authority.",
};
