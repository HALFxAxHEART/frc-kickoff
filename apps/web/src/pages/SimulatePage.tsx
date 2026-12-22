import { useEffect, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { ArmSimulator } from "../features/sim/ArmSimulator";
import { LinearSimulator } from "../features/sim/LinearSimulator";
import { FlywheelSimulator } from "../features/sim/FlywheelSimulator";
import { ClimberConfigurator } from "../features/sim/ClimberConfigurator";
import { PartsAndVendors } from "../features/sim/PartsAndVendors";
import { PinkArmSimulator } from "../features/sim/PinkArmSimulator";
import { DrivetrainCalculator } from "../features/sim/calcs/DrivetrainCalculator";
import { TrajectoryCalculator } from "../features/sim/calcs/TrajectoryCalculator";
import { PneumaticsCalculator } from "../features/sim/calcs/PneumaticsCalculator";
import { BeltChainCalculator } from "../features/sim/calcs/BeltChainCalculator";
import { PowerBudgetCalculator } from "../features/sim/calcs/PowerBudgetCalculator";
import { WeightCgCalculator } from "../features/sim/calcs/WeightCgCalculator";
import { SetupScope } from "../features/sim/setup/SetupScope";
import { SetupBar } from "../features/sim/setup/SetupBar";
import type { SetupTool } from "@frckickoff/shared";

const TOOLS = [
  { id: "arm", label: "4-Bar / Arm" },
  { id: "slapdown", label: "Slapdown Intake" },
  { id: "linear", label: "Linear" },
  { id: "pinkarm", label: "Pivot + Telescope" },
  { id: "shooter", label: "Shooter" },
  { id: "climber", label: "Climber / Elevator Stages" },
  { id: "drivetrain", label: "Drivetrain / Swerve" },
  { id: "trajectory", label: "Shooter Trajectory" },
  { id: "pneumatics", label: "Pneumatics" },
  { id: "belts", label: "Belt & Chain" },
  { id: "power", label: "Battery Budget" },
  { id: "weight", label: "Weight & CG" },
  { id: "parts", label: "Parts & Vendors" },
] as const satisfies readonly { id: SetupTool; label: string }[];

type ToolId = (typeof TOOLS)[number]["id"];

// Two-level picker: a short row of groups, then only that group's tabs. In-page only; the site nav is not touched.
const GROUPS: { id: string; label: string; tools: ToolId[] }[] = [
  { id: "mechanisms", label: "Mechanisms", tools: ["arm", "slapdown", "linear", "pinkarm", "shooter", "climber"] },
  { id: "robot", label: "Robot", tools: ["drivetrain", "trajectory", "pneumatics", "belts", "power", "weight"] },
  { id: "parts", label: "Parts", tools: ["parts"] },
];

export function SimulatePage() {
  // The URL is the single source of truth for which tab is active — no local state to keep in
  // sync. The Climber / Elevator Stages tab links here with a new `?tool=` param without
  // unmounting this page (same route); deriving `tool` straight from searchParams on every
  // render means that Link always takes effect immediately, with no risk of stale local state.
  const [searchParams, setSearchParams] = useSearchParams();
  const fromQuery = searchParams.get("tool") as ToolId | null;
  const tool: ToolId = fromQuery && TOOLS.some((t) => t.id === fromQuery) ? fromQuery : "arm";

  const group = GROUPS.find((g) => g.tools.includes(tool)) ?? (GROUPS[0] as (typeof GROUPS)[number]);
  // With 13 tabs the row scrolls sideways; keep the active one in view (also after following a "size it" link).
  const tabsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    tabsRef.current?.querySelector<HTMLElement>("button.active")?.scrollIntoView({ inline: "nearest", block: "nearest" });
  }, [tool]);

  function selectTool(id: ToolId) {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set("tool", id);
      // The inputs (`s`) and the loaded saved setup belong to the tab they were made on.
      next.delete("s");
      next.delete("setup");
      return next;
    });
  }

  return (
    <div className="sim-scope">
      <h1>Simulate</h1>
      <p className="lede">
        Recalc-style mechanism calculators — plug in a motor, gearing, and geometry and see real speed, time, and
        current numbers before you cut metal. All physics runs locally in your browser as you type.
      </p>

      <div className="tabs" role="tablist" aria-label="Simulator group">
        {GROUPS.map((g) => (
          <button key={g.id} role="tab" aria-selected={g.id === group.id} className={g.id === group.id ? "active" : ""} onClick={() => g.id !== group.id && selectTool(g.tools[0] as ToolId)}>
            {g.label}
          </button>
        ))}
      </div>
      {group.tools.length > 1 && (
        <div className="tabs" ref={tabsRef} role="tablist" aria-label={`${group.label} tools`}>
          {group.tools.map((id) => (
            <button key={id} role="tab" aria-selected={id === tool} className={id === tool ? "active" : ""} onClick={() => selectTool(id)}>
              {TOOLS.find((t) => t.id === id)?.label}
            </button>
          ))}
        </div>
      )}

      {/* key={tool}: each tab starts from its own defaults (or its own `s` link) when you switch. */}
      <SetupScope key={tool} tool={tool}>
        <SetupBar tool={tool} />
        {tool === "arm" && <ArmSimulator variant="arm" />}
        {tool === "slapdown" && <ArmSimulator variant="slapdown" />}
        {tool === "linear" && <LinearSimulator />}
        {tool === "pinkarm" && <PinkArmSimulator />}
        {tool === "shooter" && <FlywheelSimulator />}
        {tool === "climber" && <ClimberConfigurator />}
        {tool === "drivetrain" && <DrivetrainCalculator />}
        {tool === "trajectory" && <TrajectoryCalculator />}
        {tool === "pneumatics" && <PneumaticsCalculator />}
        {tool === "belts" && <BeltChainCalculator />}
        {tool === "power" && <PowerBudgetCalculator />}
        {tool === "weight" && <WeightCgCalculator />}
        {tool === "parts" && <PartsAndVendors />}
      </SetupScope>

      {(tool === "arm" || tool === "slapdown" || tool === "linear" || tool === "pinkarm" || tool === "shooter" || tool === "climber") && (
        <p className="source-note">
          Motor specs (free speed, stall torque, stall current) verified 2026-08-14 against vendor datasheets and
          WPILib's motor dataset — the same figures reca.lc and the JVN calculator use. The motor model doesn't
          account for battery voltage sag or motor-controller current limiting, both of which reduce real torque
          below what's shown here under heavy load — treat these numbers as a sizing starting point, not a
          guarantee, and validate against a real prototype before committing a final design.
        </p>
      )}
    </div>
  );
}
