/** Copied from the team knowledge base, chapter 05 sections 7.1 and 7.8. Caveats kept. */
export const REAL_TURRETS = [
  { robot: "254 (2022)", drive: "1 Falcon 500, 45:1", travel: "±120°", note: "12 in ID bearing, three hall sensors.", url: "https://media.team254.com/2022/10/8f2407a5-Team_254_Tech_Binder_2022.pdf" },
  { robot: "254 (2024)", drive: "1 Kraken, 46.4:1", travel: "720°", note: "8 in ID bearing, two encoders for multi-turn position.", url: "https://media.team254.com/2024/10/8f2607a0-2024-Tech-Binder.pdf" },
  { robot: "2056 (2026)", drive: "1 Kraken X44, 50:1", travel: "±185°", note: "8 in ID bearing, magnetic homing switch, printed cable chain.", url: "https://2056.ca/wp-content/uploads/2026/10/OPR26-B-2056-Technical-Binder.pdf" },
  { robot: "4414 (2026)", drive: "1 Kraken X44, 55.7:1", travel: "not stated", note: "Low stack of shoulder bolts as the bearing.", url: "https://2026.team4414.com/" },
  { robot: "1690 (2026)", drive: "not stated", travel: "640° (from a dashboard)", note: "Tight slots made it stiff; they said they would use thin bearings next time.", url: "https://www.chiefdelphi.com/t/frc-orbit-1690-2026-robot-cad-release/520673" },
  { robot: "1690 (2022)", drive: "not stated", travel: "about 420 to 450°", note: "From local research notes of a reveal thread.", url: "https://www.chiefdelphi.com/t/403533" },
  { robot: "971 (2022)", drive: "1 Falcon, 102.4:1", travel: "not stated", note: "The turret also carried the climber. From a search summary of their document.", url: "https://www.frc971.org/_files/ugd/00c1f8_d1dfd21a0c9141c38ac28480476eece2.pdf" },
  { robot: "359 (2026)", drive: "Kraken X44, 50:1", travel: "not stated", note: "From a community dashboard.", url: "https://dmeglan.github.io/frc2026-rebuilt-dashboard/" },
  { robot: "1706 (2026)", drive: "not stated", travel: "fully rotating", note: "Two turrets. From a dashboard citing Chief Delphi.", url: "https://www.chiefdelphi.com/t/522276" },
];

export const AIM_TRADES: [string, string, string][] = [
  ["Aim speed", "0.1 to 0.5 s, small thing to turn", "0.2 to 0.6 s, the whole robot turns; fine with a good heading controller"],
  ["Shooting while driving", "Excellent: the driver keeps rotation, the intake can face where you go", "Possible, but the shot takes over the robot's heading"],
  ["Under defence", "Stays aimed when bumped or spun", "A hit turns the whole shooter, so it has to settle again"],
  ["Pieces per second (2026)", "One stream through the middle: about 8 to 18 balls per second", "Full-width drum: 20 to 34 balls per second"],
  ["Weight", "About 8 to 15 lb more, up high (estimate)", "None"],
  ["Mechanical work", "Bearing, gear ring, cable chain, position sensing, a ball path through a rotating joint", "Nothing extra"],
  ["Software", "Wrap logic, feedforward, camera-to-turret calibration", "Heading controller"],
  ["What breaks", "Cables wear out, lost zero, jams at the joint, hood hits", "Fewer things"],
  ["When it wins", "Few pieces per cycle and long travel (2020, 2022), heavy defence, goals you circle", "Volume games where a wide feed beats a narrow one, and teams short on build time"],
];
