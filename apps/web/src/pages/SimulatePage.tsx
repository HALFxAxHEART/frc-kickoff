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
  { id: "arm", title: "4-bar linkage" },
  { id: "slapdown", title: "Intake deploy speed" },
  { id: "linear", title: "Linear motion" },
  { id: "pinkarm", title: "Pivot and telescope" },
  { id: "shooter", title: "Flywheel spin-up" },
  { id: "climber", title: "Elevator and climber stages" },
  { id: "drivetrain", title: "Drivetrain" },
  { id: "trajectory", title: "Quick arc" },
  { id: "pneumatics", title: "Pneumatics" },
  { id: "belts", title: "Belts and chain" },
  { id: "power", title: "Battery budget" },
  { id: "weight", title: "Weight and balance" },
  { id: "parts", title: "Gear ratios and vendors" },
] as const satisfies readonly { id: SetupTool; title: string }[];

type ToolId = (typeof TOOLS)[number]["id"];

export function SimulatePage() {
  // The address alone decides which tool shows. The lab bar above the page links to each one.
  const [searchParams] = useSearchParams();
  const fromQuery = searchParams.get("tool") as ToolId | null;
  const tool: ToolId = fromQuery && TOOLS.some((t) => t.id === fromQuery) ? fromQuery : "arm";

  return (
    <div className="sim-scope">
      <h1>{TOOLS.find((t) => t.id === tool)?.title}</h1>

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
