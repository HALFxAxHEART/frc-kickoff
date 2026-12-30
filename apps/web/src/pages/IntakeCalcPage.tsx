import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  INTAKE_COMPRESSION,
  MOTOR_SPECS,
  armCalcResult,
  compressionResult,
  compressionStart,
  findPiece,
  lieOf,
  rollerResult,
  type ArmCalcInput,
  type GamePiece,
  type PieceStiffness,
} from "@frckickoff/shared";
import { LieSelect, PieceFields, PieceSelect } from "../features/pieces/PiecePicker";
import { useSetupField } from "../features/sim/setup/SetupScope";
import { Assumptions, Notice, NumField, Stat } from "../features/sim/calcs/parts";
import { CalcShell, HowWorked, MOTOR_SOURCE, MotorFields, Warnings, knownMotor } from "../features/calc/CalcShell";

export function IntakeCalcPage() {
  return (
    <CalcShell
      tool="intakecalc"
      title="Intake speed and grip"
      lede={
        <>
          Roller speed, pull, squeeze and deploy time in plain numbers. To watch a piece actually go through your rollers, or to design a 4-bar linkage, use the{" "}
          <Link to="/intake-lab">Rollers lab</Link>.
        </>
      }
    >
      <Intake />
    </CalcShell>
  );
}

type DeployKind = "pivot" | "fourbar";

function Intake() {
  const [motor, setMotor] = useSetupField("motorId", "kraken-x44");
  const [numMotors, setNumMotors] = useSetupField("numMotors", 1);
  const [ratio, setRatio] = useSetupField("ratio", 1.6);
  const [diameter, setDiameter] = useSetupField("rollerIn", 2);
  const [limit, setLimit] = useSetupField("limitA", 30);
  const [effPct, setEffPct] = useSetupField("effPct", 90);
  const [speed, setSpeed] = useSetupField("robotFps", 15);
  const [piece, setPiece] = useSetupField("pieceIn", 5.91);
  const [gap, setGap] = useSetupField("gapIn", 5.5);
  const [stiff, setStiff] = useSetupField<PieceStiffness>("stiffness", "foam");
  // the chosen game piece only fills in the two numbers below; typing your own numbers is still fine
  const [pieceId, setPieceId] = useSetupField("gamePieceId", "fuel-2026");
  const [lie, setLie] = useSetupField("gamePieceLie", "ball");
  const [own, setOwn] = useState<GamePiece | null>(null);
  const game = findPiece(pieceId) ?? own ?? { ...findPiece("fuel-2026")!, id: "own", name: "My own piece" };
  const choose = (next: GamePiece, way: string) => {
    if (next.id === "own") setOwn(next);
    setPieceId(next.id);
    setLie(lieOf(next, way).id);
    const start = compressionStart(next, way);
    setPiece(start.sizeIn);
    setStiff(start.stiffness);
    setGap(Math.max(0, Math.round((start.sizeIn - (INTAKE_COMPRESSION[start.stiffness].minIn + INTAKE_COMPRESSION[start.stiffness].maxIn) / 2) * 100) / 100));
  };

  const [kind, setKind] = useSetupField<DeployKind>("deployKind", "pivot");
  const [dMotor, setDMotor] = useSetupField("deployMotorId", "kraken-x44");
  const [dRatio, setDRatio] = useSetupField("deployRatio", 36);
  const [dWeight, setDWeight] = useSetupField("deployLb", 8);
  const [dDist, setDDist] = useSetupField("deployCgIn", 9);
  const [dLen, setDLen] = useSetupField("deployLengthIn", 14);
  const [dStow, setDStow] = useSetupField("stowDeg", 95);
  const [dOut, setDOut] = useSetupField("outDeg", 10);
  const [dLimit, setDLimit] = useSetupField("deployLimitA", 40);

  const motorId = knownMotor(motor, "kraken-x44");
  const deployMotorId = knownMotor(dMotor, "kraken-x44");
  const stiffness: PieceStiffness = stiff in INTAKE_COMPRESSION ? stiff : "foam";
  const range = INTAKE_COMPRESSION[stiffness];
  const roller = rollerResult({ motorId, numMotors, ratio, rollerDiameterIn: diameter, currentLimitA: limit, efficiency: effPct / 100, robotSpeedFtPerSec: speed });
  const squeeze = compressionResult(piece, gap, range);

  // A parallelogram 4-bar carries its load without turning it, so for torque it is a pivot with that weight at the link length.
  const armInput: ArmCalcInput = {
    motorId: deployMotorId,
    numMotors: 1,
    ratio: dRatio,
    masses: [{ name: "intake", weightLb: dWeight, distIn: kind === "fourbar" ? dLen : dDist, lengthIn: 0 }],
    armLengthIn: dLen,
    startDeg: dStow,
    endDeg: dOut,
    currentLimitA: dLimit,
    efficiency: 0.8,
    voltage: 12,
    counterbalance: { kind: "none" },
  };
  const key = JSON.stringify(armInput);
  const deploy = useMemo(() => armCalcResult(armInput), [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const squeezeText = {
    none: "The gap is bigger than the piece: the rollers will not touch it.",
    low: "Less squeeze than usual to start with. Grip may be poor, especially with a worn piece.",
    ok: "Inside the usual starting range.",
    high: "More squeeze than usual. Expect high current, stalls and wear; add grip before adding squeeze.",
  }[squeeze.verdict];

  return (
    <div>
      <h2>Rollers</h2>
      <div className="two-col">
        <div className="card">
          <MotorFields motorId={motorId} numMotors={numMotors} onMotor={setMotor} onCount={setNumMotors} />
          <div className="field-row">
            <NumField label="Ratio (motor turns : roller turn)" value={ratio} onChange={setRatio} step={0.1} min={0.2} />
            <NumField label="Roller or wheel diameter (in)" value={diameter} onChange={setDiameter} step={0.25} min={0.25} />
          </div>
          <div className="field-row">
            <NumField label="Robot driving speed (ft/s)" value={speed} onChange={setSpeed} step={0.5} min={0} />
            <NumField label="Stator current limit (A)" value={limit} onChange={setLimit} step={5} min={5} />
            <NumField label="Efficiency (%)" value={effPct} onChange={setEffPct} step={1} min={20} max={100} />
          </div>
        </div>
        <div className="card">
          <h3>Result (estimate)</h3>
          <Warnings list={roller.warnings} ok="Roller speed is at least 2× robot speed." />
          <div className="calc-stats">
            <Stat label="Surface speed, working" value={`${roller.workingSurfaceFtPerSec.toFixed(1)} ft/s`} tone="accent" sub={`${roller.freeSurfaceFtPerSec.toFixed(1)} ft/s with no load`} />
            <Stat label="Compared with the robot" value={roller.speedRatio === null ? "n/a" : `${roller.speedRatio.toFixed(1)}×`} tone={roller.speedRatio !== null && roller.speedRatio < 2 ? "warn" : "good"} sub="aim for 2× or more" />
            <Stat label="Pull at the roller surface" value={`${roller.pullForceLb.toFixed(0)} lb`} sub={`at ${limit} A`} />
            <Stat label="Ratio for exactly 2×" value={roller.ratioFor2x === null ? "n/a" : `${roller.ratioFor2x.toFixed(2)}:1`} sub="lower number = faster" />
            <Stat label="Roller speed, no load" value={`${roller.rollerRpm.toFixed(0)} RPM`} />
          </div>
        </div>
      </div>

      <h2>Compression (squeeze)</h2>
      <div className="two-col">
        <div className="card">
          <PieceSelect piece={game} onChange={(next) => choose(next, lie)} />
          <LieSelect piece={game} lie={lie} onChange={(way) => choose(game, way)} />
          {pieceId === "own" && <PieceFields piece={game} onChange={(next) => choose(next, lie)} feel={false} />}
          <div className="field">
            <label>How hard is the game piece?</label>
            <select value={stiffness} onChange={(e) => setStiff(e.target.value === "rigid" ? "rigid" : e.target.value === "inflated" ? "inflated" : "foam")}>
              {(Object.keys(INTAKE_COMPRESSION) as PieceStiffness[]).map((k) => (
                <option key={k} value={k}>
                  {INTAKE_COMPRESSION[k].label}
                </option>
              ))}
            </select>
          </div>
          <div className="field-row">
            <NumField label="Game piece size (in)" value={piece} onChange={setPiece} step={0.1} min={0.5} hint="The thinnest way across it from the side. Measure the real piece." />
            <NumField label="Gap it goes through (in)" value={gap} onChange={setGap} step={0.05} min={0} hint="Roller surface to the other roller, bumper or plate." />
          </div>
        </div>
        <div className="card">
          <Notice tone={squeeze.verdict === "ok" ? "good" : squeeze.verdict === "none" ? "bad" : "warn"}>{squeezeText}</Notice>
          <div className="calc-stats">
            <Stat label="Squeeze" value={`${squeeze.squishIn.toFixed(2)} in`} tone="accent" sub={`${squeeze.percent.toFixed(0)} % of the piece`} />
            <Stat label="Usual starting range" value={`${range.minIn} to ${range.maxIn} in`} />
            <Stat label="Gap for that range" value={`${(piece - range.maxIn).toFixed(2)} to ${(piece - range.minIn).toFixed(2)} in`} />
          </div>
          <p className="muted">{range.note} Make the gap adjustable and test on either side.</p>
        </div>
      </div>

      <h2>Deploy</h2>
      <div className="two-col">
        <div className="card">
          <div className="field">
            <label>How it swings out</label>
            <select value={kind} onChange={(e) => setKind(e.target.value === "fourbar" ? "fourbar" : "pivot")}>
              <option value="pivot">Pivot (slapdown)</option>
              <option value="fourbar">Parallelogram 4-bar</option>
            </select>
          </div>
          {kind === "fourbar" && (
            <p className="calc-hint">
              Only right when the two links are equal and parallel. For any other 4-bar, draw it in the <Link to="/intake-lab">Rollers lab</Link>, which solves the real linkage.
            </p>
          )}
          <div className="field-row">
            <NumField label="Weight that moves (lb)" value={dWeight} onChange={setDWeight} step={0.5} min={0} />
            {kind === "pivot" && <NumField label="Its centre from the pivot (in)" value={dDist} onChange={setDDist} step={0.5} min={0} />}
            <NumField label={kind === "fourbar" ? "Driver link length (in)" : "Pivot to furthest tip (in)"} value={dLen} onChange={setDLen} step={0.5} min={1} />
          </div>
          <div className="field-row">
            <NumField label="Stowed angle (° from level)" value={dStow} onChange={setDStow} step={5} />
            <NumField label="Deployed angle (°)" value={dOut} onChange={setDOut} step={5} />
          </div>
          <div className="field-row">
            <div className="field">
              <label>Deploy motor</label>
              <MotorOnly value={deployMotorId} onChange={setDMotor} />
            </div>
            <NumField label="Total ratio" value={dRatio} onChange={setDRatio} step={1} min={1} hint="About 30:1 to 42:1 suits most intakes." />
            <NumField label="Current limit (A)" value={dLimit} onChange={setDLimit} step={5} min={5} />
          </div>
        </div>
        <div className="card">
          <h3>Result (estimate)</h3>
          <Warnings list={deploy.warnings} ok="Deploys and retracts with torque to spare." />
          <div className="calc-stats">
            <Stat label="Deploy" value={deploy.forward.reaches ? `${deploy.forward.timeS.toFixed(2)} s` : "cannot"} tone="accent" />
            <Stat label="Retract" value={deploy.back.reaches ? `${deploy.back.timeS.toFixed(2)} s` : "cannot"} />
            <Stat label="Worst torque to hold" value={`${(Math.abs(deploy.worst.netNm) / 0.1129848).toFixed(0)} lbf·in`} sub={`at ${deploy.worst.angleDeg.toFixed(0)}°`} />
            <Stat label="Holding current" value={`${deploy.holdCurrentA.toFixed(1)} A`} />
            <Stat label="Stall margin" value={deploy.safetyMargin === null ? "balanced" : `${deploy.safetyMargin.toFixed(1)}×`} />
            <Stat label="kG" value={`${deploy.feedforward.kG.toFixed(2)} V`} />
          </div>
          <p className="muted">
            More detail (charts, ratio sweep, counterbalance): <Link to="/arm">Arm calculator</Link>.
          </p>
        </div>
      </div>

      <HowWorked>
        <pre>{`surface speed      = π × diameter × motor free speed ÷ ratio          = ${roller.freeSurfaceFtPerSec.toFixed(1)} ft/s no load
working speed      = 80 % of that                                     = ${roller.workingSurfaceFtPerSec.toFixed(1)} ft/s
pull force         = Kt × current limit × motors × ratio × efficiency ÷ roller radius = ${roller.pullForceLb.toFixed(1)} lb
squeeze            = piece size − gap                                 = ${squeeze.squishIn.toFixed(2)} in (${squeeze.percent.toFixed(0)} %)
deploy torque      = weight × distance × cos(angle)`}</pre>
        <p>
          The "2× robot speed" rule: a piece rolling under one roller needs the roller surface to move at twice the robot's speed to still pull it in while you drive at it. It is
          the classic rule from Andrew Torrance (Team 254), repeated in FRCDesign.org's intake golden rules.
        </p>
        <Assumptions>
          <li>{MOTOR_SOURCE}</li>
          <li>The 80 % working-speed factor is the planning figure in the same golden rules, not a measurement of your intake.</li>
          <li>Pull force is what the motor can supply. What the piece actually gets also depends on friction: grip times squeeze force.</li>
          <li>Squeeze ranges are starting points from the team's knowledge base (intake chapter). Prototype around them.</li>
          <li>Deploy uses 80 % efficiency, 12 V and one motor; the moving weight is treated as a lump.</li>
        </Assumptions>
      </HowWorked>
    </div>
  );
}

function MotorOnly({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} aria-label="Deploy motor">
      {MOTOR_SPECS.map((m) => (
        <option key={m.id} value={m.id}>
          {m.label}
        </option>
      ))}
    </select>
  );
}
