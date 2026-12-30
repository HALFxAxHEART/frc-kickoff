// Lab families: every calculator and simulator, grouped by the part of the robot it is for.
// The Labs menu, the Labs page, the home page and the tab bar above each lab all read this one list.
// To add a lab: add its <Route> in App.tsx and one entry here.
import type { IconName } from "./shell/Icon";

export interface LabTool {
  /** Address, with the ?tab= or ?tool= that picks this view when the page has several. */
  to: string;
  label: string;
  desc: string;
  icon: IconName;
  /** The view a page shows when the address does not say which. */
  fallback?: boolean;
  /** Extra search words. */
  words?: string;
}

export interface LabFamily {
  key: string;
  label: string;
  desc: string;
  icon: IconName;
  tools: LabTool[];
}

export const LAB_FAMILIES: LabFamily[] = [
  {
    key: "shooter",
    label: "Shooter",
    desc: "From the wheel to the goal: speed, spin, squeeze, aim and how fast you can feed it.",
    icon: "shooter",
    tools: [
      { to: "/shooter-lab?tab=flight", label: "Flight", icon: "arc", fallback: true, desc: "Fly any game piece at a real goal. Change spin, angle and power and watch the arc.", words: "shooting lab trajectory goal magnus" },
      { to: "/shot-map", label: "RPM and spin map", icon: "map", desc: "Wheel RPM, hood angle and spin for every distance, ready to copy into the code.", words: "rps flywheel lookup table interpolate" },
      { to: "/shooter-lab?tab=wheels", label: "Wheels and test log", icon: "wheel", desc: "Compression, exit speed and spin-up, plus a log of real test shots.", words: "squeeze flywheel prototype" },
      { to: "/moving-shot", label: "Shoot on the move", icon: "move", desc: "How far to lead the goal while the robot is driving.", words: "virtual target lead sotm" },
      { to: "/turret", label: "Turret", icon: "turret", desc: "Turn time, tracking while driving, wrap limits and absolute angle.", words: "aim ring gear encoder" },
      { to: "/feed-rate", label: "Feed rate", icon: "feed", desc: "Pieces per second from hopper to goal, and which stage holds you back.", words: "indexer hopper bps throughput" },
      { to: "/simulate?tool=trajectory", label: "Quick arc", icon: "target", desc: "One shot, a few inputs: does it go in and how much error is allowed?", words: "trajectory" },
      { to: "/simulate?tool=shooter", label: "Flywheel spin-up", icon: "speed", desc: "Time to speed for a plain flywheel of any size.", words: "rpm inertia" },
    ],
  },
  {
    key: "intake",
    label: "Intake",
    desc: "Get the piece off the floor and through the robot without jams.",
    icon: "intake",
    tools: [
      { to: "/intake-lab?tab=rollers", label: "Rollers", icon: "intake", fallback: true, desc: "Place rollers, run the piece through them and see where it sticks.", words: "intake lab over bumper" },
      { to: "/intake-lab?tab=slapdown", label: "Slap-down", icon: "arm", desc: "A fold-down roller intake with real piece contact.", words: "pivot deploy" },
      { to: "/intake-lab?tab=straightener", label: "Straightener", icon: "align", desc: "Turn a crooked piece the right way as it comes in.", words: "center align" },
      { to: "/intake-lab?tab=path", label: "Roller path", icon: "path", desc: "Follow a piece from floor to shooter or amp exit.", words: "indexer handoff serializer" },
      { to: "/intake-calc", label: "Speed and grip", icon: "speed", desc: "Roller speed against robot speed, pull force and squeeze.", words: "intake calculator" },
      { to: "/simulate?tool=slapdown", label: "Deploy speed", icon: "clock", desc: "How fast an intake arm drops and how hard it lands.", words: "slapdown simulator" },
    ],
  },
  {
    key: "lift",
    label: "Elevator, arm, climber",
    desc: "Everything that raises a game piece or the whole robot.",
    icon: "elevator",
    tools: [
      { to: "/elevator", label: "Elevator", icon: "elevator", desc: "Time to height, holding current, belt tension and the best ratio.", words: "cascade continuous" },
      { to: "/simulate?tool=climber", label: "Stages", icon: "stages", desc: "How many stages, how long each, and what fits under the height limit.", words: "climber elevator telescope" },
      { to: "/arm", label: "Arm", icon: "arm", desc: "Gravity torque, move time, tip speed and counterbalance.", words: "pivot wrist gas spring" },
      { to: "/simulate?tool=arm", label: "4-bar", icon: "linkage", fallback: true, desc: "Link lengths and pivots, animated through the whole swing.", words: "linkage" },
      { to: "/simulate?tool=pinkarm", label: "Pivot and telescope", icon: "telescope", desc: "An arm that swings and extends, or an elevator on a pivot.", words: "pink arm" },
      { to: "/climb", label: "Climb", icon: "climb", desc: "Line pull, climb time, current and whether it stays up with the power off.", words: "winch hang ratchet endgame" },
      { to: "/simulate?tool=linear", label: "Linear", icon: "linear", desc: "Rack, belt or cable slides with a spring assist.", words: "rack pinion extension" },
    ],
  },
  {
    key: "drive",
    label: "Drive, motors, power",
    desc: "Pick motors and ratios, and check the battery, weight and drivetrain can take it.",
    icon: "drive",
    tools: [
      { to: "/simulate?tool=drivetrain", label: "Drivetrain", icon: "drive", desc: "Top speed, sprint time and pushing force for swerve or tank.", words: "swerve gear ratio" },
      { to: "/motors", label: "Motors", icon: "motor", desc: "Compare motors side by side and find the ratio for a job.", words: "kraken neo vortex curve" },
      { to: "/simulate?tool=power", label: "Battery budget", icon: "battery", desc: "Add up every mechanism and see the voltage sag.", words: "brownout current" },
      { to: "/simulate?tool=weight", label: "Weight and balance", icon: "weight", desc: "Total weight, centre of gravity and tipping.", words: "cg tip" },
      { to: "/simulate?tool=belts", label: "Belts and chain", icon: "belt", desc: "Centre distances and lengths for belts and chain.", words: "pulley sprocket htd gt2" },
      { to: "/simulate?tool=pneumatics", label: "Pneumatics", icon: "air", desc: "Cylinder force and how long the air lasts.", words: "piston solenoid" },
      { to: "/simulate?tool=parts", label: "Ratios and vendors", icon: "parts", desc: "Multi-stage gear ratios and links to the parts.", words: "gear wcp rev andymark" },
    ],
  },
];

interface Where {
  pathname: string;
  search?: string;
}

const split = (to: string): { path: string; params: URLSearchParams } => {
  const [path = "/", query = ""] = to.split("?");
  return { path, params: new URLSearchParams(query) };
};

/** Which lab is open, or null when the page is not a lab. */
export function activeLab(loc: Where): { family: LabFamily; tool: LabTool } | null {
  const here = loc.pathname.replace(/\/+$/, "") || "/";
  const now = new URLSearchParams(loc.search ?? "");
  // Shooter links and saved setups from before the flight view have no tab and belong to the wheels view.
  if (here === "/shooter-lab" && !["flight", "wheels"].includes(now.get("tab") ?? "") && (now.has("s") || now.has("setup"))) now.set("tab", "wheels");
  let spare: { family: LabFamily; tool: LabTool } | null = null;
  for (const family of LAB_FAMILIES) {
    for (const tool of family.tools) {
      const { path, params } = split(tool.to);
      if (path !== here) continue;
      if ([...params].every(([k, v]) => now.get(k) === v)) return { family, tool };
      if (tool.fallback) spare = { family, tool };
    }
  }
  return spare;
}
