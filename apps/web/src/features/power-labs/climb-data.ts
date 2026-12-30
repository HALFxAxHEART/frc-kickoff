/** Team knowledge base chapter 07, section A4. `checked` is true where the chapter says the points were read from that year's manual (2020 and 2022: only the heights were). */
export const ENDGAMES = [
  { game: "2007 Rack 'n Roll", task: "Lift partner robots 4 in or 12 in off the floor", points: "15 / 30 per robot", won: "Fold-down ramps and scissor or pneumatic platforms (from memory)", checked: false },
  { game: "2010 Breakaway", task: "Hang from a tower bar, or hang a partner", points: "2 / 3", won: "Winch with a telescoping or arm hook; a strong cycling robot made hanging matter little", checked: false },
  { game: "2011 Logomotion", task: "Launch a small robot that races up a pole", points: "30 / 20 / 15 / 10 by finish order", won: "Spring or tubing launched ramps and magnet-drive mini robots; deploying under 1 s mattered most", checked: false },
  { game: "2013 Ultimate Ascent", task: "Climb a 3-level pyramid", points: "10 / 20 / 30", won: "Passive 10-point hooks were the efficient choice; 30-point climbers were rare", checked: false },
  { game: "2016 Stronghold", task: "Scale the castle tower (rung about 6 ft 4 in)", points: "Challenge 5, scale 15", won: "Telescoping or scissor hook with a winch, tape-measure deployers", checked: false },
  { game: "2017 Steamworks", task: "Climb a rope and press a touchpad", points: "50", won: "Velcro or hook drum with a ratchet wrench; fast climbs under 3 s were common", checked: false },
  { game: "2018 Power Up", task: "Hang from a rung 7 ft up", points: "30 per climb, park 5", won: "Tall elevator hooks with a winch; lifting partners with forks or ramps", checked: false },
  { game: "2019 Deep Space", task: "Get up onto platform level 2 (6 in) or level 3 (19 in)", points: "3 / 6 / 12", won: "Stilts, elevator pushing down on rear legs, arm levers, suction, buddy ramps", checked: false },
  { game: "2020/21 Infinite Recharge", task: "Hang from a tilting bar, try to level it", points: "Hang 25, level +15, park 5", won: "Telescoping tubes and winch; some drove along the bar to level it", checked: false },
  { game: "2022 Rapid React", task: "Four rungs up to 7 ft 7 in", points: "4 / 6 / 10 / 15", won: "Telescoping plus pivoting arms, windmill rotators, elevator with a passive arm", checked: false },
  { game: "2023 Charged Up", task: "Balance on a tilting platform (not a climb)", points: "Docked 6, engaged 10", won: "Gyro auto-balance, wheels locked in an X, brakes", checked: false },
  { game: "2024 Crescendo", task: "Hang on a sagging chain, optionally score in the trap", points: "Park 1, onstage 3 (4 spotlit), harmony +2, trap 5", won: "Twin telescoping hooks, elevator climb with trap arm, hooks on the shooter pivot", checked: true },
  { game: "2025 Reefscape", task: "Hang from a shallow or deep cage", points: "Park 2, shallow 6, deep 12", won: "Pivot climbers that swing the robot under the cage, funnel plus latch plus winch; the shallow cage was almost unused", checked: true },
  { game: "2026 Rebuilt", task: "Tower rungs, three levels", points: "Auto level 1: 15. Teleop 10 / 20 / 30", won: "Flip climbs. Many strong robots skipped the climb because scoring was worth more", checked: true },
];

export const CLIMB_FAILURES: [string, string, string][] = [
  ["Robot sinks after the buzzer", "Brake mode only, low ratio", "Ratchet or no-back clutch; more ratio"],
  ["Rope snaps or pulls out of the drum", "Knot in Dyneema, driving into the hard stop at full current, sharp edge", "Splice or clamp it; soft limits and a current limit; round every edge the rope touches"],
  ["Rope jumps the flange and wraps the shaft", "Rope comes in at too steep an angle, or goes slack", "Taller flanges, a guide, springs to keep tension while extending"],
  ["Telescope will not extend", "Broken or tired spring, ratchet engaged, dented tube", "Replace springs each event; software check on the pawl; thicker tube"],
  ["Left and right sides uneven", "Two separate winches", "Both drums on one shaft, or closed-loop sync with gyro roll correction"],
  ["Hook misses or half seats", "No lead-in, driver cannot see", "Funnels, seat sensors, a camera"],
  ["Gearbox plate bends or bolts shear", "Winch mount not built for the rope tension", "Bolts in shear into tube; plates on both sides"],
  ["Breaker trips mid-climb", "Stall against a jam or hard stop, ratio too low", "Current limits, right ratio, test with a weak battery"],
  ["Robot is stuck on the field", "Ratchet with no release", "A manual pawl release reachable from outside; practise removal"],
  ["Climber deploys in the match or pit by accident", "Weak spring retention", "Positive latch and a transport pin; treat sprung parts as loaded"],
  ["Height or extension foul", "Springs push past the legal limit", "Straps as physical limits"],
];
