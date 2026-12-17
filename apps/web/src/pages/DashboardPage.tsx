import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { useTRPC } from "../lib/trpc";

const TILES = [
  { to: "/weekend", emoji: "🚀", title: "Kickoff Weekend", desc: "Live team board for kickoff weekend: run of show, field parts, mock game, team vote, small groups, deep dive, and the Robot Will Do list." },
  { to: "/game", emoji: "📖", title: "Game Breakdown", desc: "Match timing, field zones, scoring table, and ranking points for the current game." },
  { to: "/playbook", emoji: "🧭", title: "Kickoff & Build Season Playbook", desc: "A process grounded in how 1678 and 254 actually run their first weeks — game analysis, fast prototyping, and a build timeline." },
  { to: "/cycle-time", emoji: "⏱️", title: "Cycle Time Calculator", desc: "Model pickup vs. score time and see how many pieces and points a design can realistically put up." },
  { to: "/simulate", emoji: "🧮", title: "Simulate", desc: "Recalc-style physics calculators: 4-bar/arm, slapdown, linear, shooter, and a climber stage configurator." },
  { to: "/intake-lab", emoji: "🌀", title: "Intake Lab", desc: "Build a roller intake in 2D: drag rollers, pick poly tubes or wheels, add game pieces, and watch whether the piece gets pulled in. Shows all the math." },
  { to: "/design-matrix", emoji: "📐", title: "Robot Design Matrix", desc: "Weigh robot concepts against your own criteria and let the numbers rank them." },
  { to: "/mechanisms", emoji: "⚙️", title: "Mechanism Library", desc: "Intakes, shooters, indexers, climbers — variants, tradeoffs, and real examples." },
  { to: "/wiring/", emoji: "🔌", title: "5090 Wiring", desc: "Draw the robot's wiring (power, CAN, network) with real device icons and ports, check it for mistakes, and save it for the whole team. Starts from the 5090 standard robot. Built on Team 2102's Paradox Diagram." },
  { to: "/cnc", emoji: "🪚", title: "CNC Part Checker", desc: "Upload a STEP file of a plate or tube: get a pass / warnings verdict against the 5090 CAD Standards, the sheet size to grab, a printable spec sheet and G-code for the Onefinity." },
  { to: "/concepts", emoji: "🗂️", title: "Concepts", desc: "Save named robot concepts that bundle a design-matrix result and cycle-time scenarios." },
];

export function DashboardPage() {
  const trpc = useTRPC();
  const { data: game } = useQuery(trpc.game.current.queryOptions());

  return (
    <div>
      <h1>Kickoff Strategy</h1>
      <p className="lede">
        {game
          ? `Currently set up for ${game.year} — ${game.gameName}${game.theme ? " " + game.theme : ""}. Tell Claude the new game each Kickoff and this updates.`
          : "Loading this year's game…"}
      </p>
      <div className="card-grid" style={{ marginTop: 20 }}>
        {TILES.map((tile) => (
          <Link key={tile.to} to={tile.to} className="tile-link" reloadDocument={tile.to.startsWith("/wiring")}>
            <div className="card">
              <div className="tile-emoji">{tile.emoji}</div>
              <h3>{tile.title}</h3>
              <p className="muted" style={{ margin: 0, fontSize: "0.88rem" }}>
                {tile.desc}
              </p>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
