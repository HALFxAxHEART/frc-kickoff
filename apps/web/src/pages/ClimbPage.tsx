import { useMemo, useState } from "react";
import { climbResult, climbSweep, type ClimbInput } from "@frckickoff/shared";
import { useSetupField } from "../features/sim/setup/SetupScope";
import { Assumptions, Notice, NumField, Stat } from "../features/sim/calcs/parts";
import { CalcShell, HowWorked, MOTOR_SOURCE, MotorFields, Warnings, knownMotor } from "../features/calc/CalcShell";
import { XYChart } from "../features/calc/XYChart";
import { ClimbDrawing } from "../features/power-labs/ClimbDrawing";
import { DataTable } from "../features/power-labs/DataTable";
import { CLIMB_FAILURES, ENDGAMES } from "../features/power-labs/climb-data";
import "../features/power-labs/power-labs.css";

export function ClimbPage() {
  return (
    <CalcShell tool="climb" title="Climb" lede="Can your climber lift the robot, how long does it take, what does it cost the battery, and does it stay up after the buzzer?">
      <Climb />
    </CalcShell>
  );
}

const ROPES = [
  { id: "dy18", label: "1/8 in Dyneema (about 2,500 lb)", lb: 2500 },
  { id: "dy764", label: "7/64 in Dyneema (about 1,600 lb)", lb: 1600 },
  { id: "strap", label: "1 in ratchet strap webbing (1,500 lb, low end)", lb: 1500 },
  { id: "cord", label: "550 cord (550 lb, very stretchy)", lb: 550 },
  { id: "custom", label: "Type my own breaking strength", lb: 0 },
];

const HOLDS = [
  { id: "brake", label: "Brake mode only", off: false },
  { id: "ratchet", label: "Ratchet and pawl (or ratchet wrench)", off: true },
  { id: "friction", label: "Friction or disc brake, spring applied", off: true },
  { id: "screw", label: "Self-locking worm or single-start lead screw", off: true },
  { id: "motor", label: "Motor holds position", off: false },
];

function Climb() {
  const [kind, setKind] = useSetupField("kind", "winch");
  const [robotLb, setRobot] = useSetupField("robotLb", 150);
  const [partnerLb, setPartner] = useSetupField("partnerLb", 0);
  const [motor, setMotor] = useSetupField("motorId", "kraken-x60");
  const [numMotors, setNumMotors] = useSetupField("numMotors", 1);
  const [ratio, setRatio] = useSetupField("ratio", 30);
  const [limit, setLimit] = useSetupField("limitA", 40);
  const [effPct, setEff] = useSetupField("effPct", 75);
  const [volts, setVolts] = useSetupField("volts", 12);
  const [drumDia, setDrum] = useSetupField("drumDiaIn", 1);
  const [ropeDia, setRopeDia] = useSetupField("ropeDiaIn", 0.125);
  const [drumWidth, setWidth] = useSetupField("drumWidthIn", 1.5);
  const [deadWraps, setDead] = useSetupField("deadWraps", 3);
  const [heightIn, setHeight] = useSetupField("heightIn", 24);
  const [armIn, setArm] = useSetupField("armIn", 10);
  const [startDeg, setStart] = useSetupField("startDeg", -60);
  const [endDeg, setEnd] = useSetupField("endDeg", 30);
  const [hold, setHold] = useSetupField("hold", "ratchet");
  const [rope, setRope] = useSetupField("rope", "dy18");
  const [customLb, setCustom] = useSetupField("customBreakLb", 2000);
  const [knot, setKnot] = useSetupField("knotted", false);
  const [at, setAt] = useState(0.5);

  const motorId = knownMotor(motor, "kraken-x60");
  const winch = kind !== "arm";
  const input: ClimbInput = {
    kind: winch ? "winch" : "arm",
    robotLb,
    partnerLb,
    motorId,
    numMotors,
    ratio,
    currentLimitA: limit,
    efficiency: Math.min(1, Math.max(0.2, effPct / 100)),
    volts,
    drumDiaIn: Math.max(0.1, drumDia),
    ropeDiaIn: ropeDia,
    drumWidthIn: drumWidth,
    deadWraps,
    heightIn,
    armIn,
    startDeg,
    endDeg,
  };
  const key = JSON.stringify(input);
  const ok = robotLb > 0 && ratio > 0 && limit > 0 && (winch ? heightIn > 0 : armIn > 0 && endDeg > startDeg);
  const r = useMemo(() => climbResult(input), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const sweep = useMemo(() => (ok ? climbSweep(input) : []), [key, ok]); // eslint-disable-line react-hooks/exhaustive-deps

  const holdKind = HOLDS.find((h) => h.id === hold) ?? HOLDS[0]!;
  const ropeKind = ROPES.find((x) => x.id === rope) ?? ROPES[0]!;
  const breakLb = (ropeKind.id === "custom" ? customLb : ropeKind.lb) * (knot ? 0.5 : 1);
  const stallPullLb = Math.max(r.pullAvailableLb, r.linePullLb);
  const sfLift = r.linePullLb > 0 ? breakLb / r.linePullLb : 0;
  const sfStop = stallPullLb > 0 ? breakLb / stallPullLb : 0;
  const NM_TO_LBIN = 1 / 0.112985;

  const warnings: string[] = [];
  if (!ok) warnings.push(winch ? "Enter a weight, ratio, current limit and height above zero." : "Enter a weight, ratio, current limit and arm length, with the end angle above the start.");
  else {
    if (!r.move.reaches || r.margin < 1) warnings.push("It cannot make the climb at this current limit. Use more ratio, a smaller drum or more motors.");
    else if (r.margin < 1.5) warnings.push("Less than 1.5× torque to spare. Friction, rope build-up or a tired battery could stall it.");
    if (r.statorA > 40) warnings.push("Over 40 A per motor while lifting. Fine for a short burst, hot if it lasts.");
    if (!holdKind.off) warnings.push("With power off, nothing here keeps it up. It sinks after the buzzer.");
    if (winch && sfStop < 3) warnings.push("The rope has less than 3× to spare if the climber hits a hard stop at the current limit.");
  }
  const t = r.move.reaches && r.margin >= 1 ? r.move.timeS : null;

  const holding =
    hold === "brake"
      ? `Brake mode only slows the fall and does nothing once the robot is disabled or the battery dies. With power, this one creeps down about ${r.brakeSinkInPerSec.toFixed(2)} in/s, about ${(r.brakeSinkInPerSec * 3).toFixed(1)} in during a 3 s scoring check (estimate).`
      : hold === "ratchet"
        ? `Stays up with power off. The pawl holds ${(r.loadNm * NM_TO_LBIN).toFixed(0)} lbf·in if it sits on the ${winch ? "drum" : "pivot"} shaft. Spring the pawl into the engaged position, and plan how to release it to get the robot down.`
        : hold === "friction"
          ? `Stays up with power off if the brake is rated above the load and clean. It must hold ${(r.loadNm * NM_TO_LBIN).toFixed(0)} lbf·in on the ${winch ? "drum" : "pivot"} shaft, or about ${(r.backDriveMotorNm * numMotors * NM_TO_LBIN).toFixed(1)} lbf·in on a motor shaft.`
          : hold === "screw"
            ? "Stays up with power off. Costs a lot of efficiency (worm gearboxes run 40 to 70 %), so set the efficiency above to match. Vibration can make a marginal worm creep. Ball screws do not lock."
            : `Holding takes ${r.holdCurrentA.toFixed(1)} A per motor, ${r.holdHeatW.toFixed(0)} W of heat each, and it stops the moment the match ends. At 0:00 the field disables every output.`;

  return (
    <div>
      <div className="two-col">
        <div className="pl-inputs">
          <div className="card">
            <h3>Load</h3>
            <div className="field">
              <label>Climber type</label>
              <select value={winch ? "winch" : "arm"} onChange={(e) => { setKind(e.target.value); setRatio(e.target.value === "arm" ? 500 : 30); }}>
                <option value="winch">Winch pulling a line</option>
                <option value="arm">Arm or pivot swinging the robot</option>
              </select>
            </div>
            <div className="field-row">
              <NumField label="Robot with battery and bumpers (lb)" value={robotLb} onChange={setRobot} step={5} min={0} />
              <NumField label="Partner being lifted (lb)" value={partnerLb} onChange={setPartner} step={5} min={0} />
            </div>
          </div>
          <div className="card">
            <h3>{winch ? "Winch" : "Arm"}</h3>
            {winch ? (
              <div className="field-row">
                <NumField label="Lift height (in)" value={heightIn} onChange={setHeight} step={1} min={0} />
                <NumField label="Bare drum diameter (in)" value={drumDia} onChange={setDrum} step={0.125} min={0.1} />
                <NumField label="Rope diameter (in)" value={ropeDia} onChange={setRopeDia} step={0.015625} min={0} />
                <NumField label="Drum width between flanges (in)" value={drumWidth} onChange={setWidth} step={0.25} min={0.1} />
                <NumField label="Dead wraps" value={deadWraps} onChange={setDead} step={1} min={0} hint="Keep 2 to 3 on at full extension." />
              </div>
            ) : (
              <div className="field-row">
                <NumField label="Pivot to robot centre of gravity (in)" value={armIn} onChange={setArm} step={0.5} min={0} />
                <NumField label="Start angle from level (°)" value={startDeg} onChange={setStart} step={5} min={-90} max={90} />
                <NumField label="End angle from level (°)" value={endDeg} onChange={setEnd} step={5} min={-90} max={90} />
              </div>
            )}
          </div>
          <div className="card">
            <h3>Motors and gearing</h3>
            <MotorFields motorId={motorId} numMotors={numMotors} onMotor={setMotor} onCount={setNumMotors} />
            <div className="field-row">
              <NumField label={winch ? "Gear ratio" : "Total ratio to the pivot"} value={ratio} onChange={setRatio} step={1} min={1} />
              <NumField label="Stator limit per motor (A)" value={limit} onChange={setLimit} step={5} min={1} />
              <NumField label="Efficiency (%)" value={effPct} onChange={setEff} step={1} min={20} max={100} hint="Plan on 75 for winches." />
              <NumField label="Voltage (V)" value={volts} onChange={setVolts} step={0.5} min={6} max={12.8} hint="Try 10 for a tired battery." />
            </div>
          </div>
        </div>

        <div>
          <div className="card">
            <h3>Results (estimate)</h3>
            <Warnings list={warnings} ok="Lifts with room to spare and stays up with power off." />
            <div className="calc-stats">
              <Stat label="Climb time" value={t === null || !ok ? "cannot" : `${t.toFixed(2)} s`} tone="accent" sub="add a little for rope slack" />
              <Stat label="Torque margin at the limit" value={`${Number.isFinite(r.margin) ? r.margin.toFixed(1) : "∞"}×`} tone={r.margin < 1 ? "bad" : r.margin < 1.5 ? "warn" : "good"} />
              {winch ? (
                <Stat label="Line pull needed / available" value={`${r.linePullLb.toFixed(0)} / ${r.pullAvailableLb.toFixed(0)} lb`} sub="available at the fullest drum" />
              ) : (
                <Stat label="Torque needed / available" value={`${(r.loadNm * NM_TO_LBIN).toFixed(0)} / ${(r.availableNm * NM_TO_LBIN).toFixed(0)}`} sub="lbf·in at the pivot" />
              )}
              <Stat label="Current while lifting" value={`${r.statorA.toFixed(0)} A`} tone={r.statorA > 40 ? "warn" : undefined} sub={`stator per motor; about ${r.batteryA.toFixed(0)} A from the battery`} />
              <Stat label="Energy from the battery" value={r.move.reaches ? `${(r.energyJ / 3600).toFixed(2)} Wh` : "n/a"} sub={`${r.energyJ.toFixed(0)} J; the lift itself is ${r.usefulJ.toFixed(0)} J`} />
              <Stat label="Stays up with power off?" value={holdKind.off ? "Yes" : "No"} tone={holdKind.off ? "good" : "bad"} />
            </div>
            <ClimbDrawing input={input} liftIn={r.liftIn} at={at} partner={partnerLb > 0} />
            <div className="field">
              <label htmlFor="pl-at">Move the climb</label>
              <input id="pl-at" className="pl-slider" type="range" min={0} max={1} step={0.01} value={at} onChange={(e) => setAt(Number(e.target.value))} />
            </div>
            {winch && <p className="calc-hint">Drum diameter to the middle of the rope: {r.startDiaIn.toFixed(2)} in at the start, {r.endDiaIn.toFixed(2)} in at the top. A fuller drum pulls less and moves faster.</p>}
          </div>
        </div>
      </div>

      <h2>Which ratio?</h2>
      <div className="card">
        <XYChart
          series={[
            { label: "1.5× margin or more", color: "var(--series-1)", points: sweep.map((p) => ({ x: p.ratio, y: p.margin >= 1.5 ? p.timeS : null })) },
            { label: "Thin margin, 1 to 1.5×", color: "var(--status-warning)", dashed: true, points: sweep.map((p) => ({ x: p.ratio, y: p.margin < 1.6 ? p.timeS : null })) },
          ]}
          marks={ok && t !== null ? [{ x: ratio, y: t, label: `yours ${ratio}:1`, color: "var(--series-2)" }] : []}
          xLabel="Gear ratio"
          yLabel="climb time (s)"
          logX
        />
        <p className="muted">Ratios that stall are left blank. The dashed part is the region close to stall.</p>
      </div>

      <h2>Holding it up</h2>
      <div className="card">
        <div className="field">
          <label>Hold method</label>
          <select value={hold} onChange={(e) => setHold(e.target.value)}>
            {HOLDS.map((h) => (
              <option key={h.id} value={h.id}>
                {h.label}
              </option>
            ))}
          </select>
        </div>
        <Notice tone={holdKind.off ? "good" : "warn"}>{holding}</Notice>
        <div className="calc-stats">
          <Stat label="Back-drive torque at each motor" value={`${(r.backDriveMotorNm * NM_TO_LBIN).toFixed(2)} lbf·in`} sub="gearbox friction helps a little" />
          <Stat label="Current to hold with motors" value={`${r.holdCurrentA.toFixed(1)} A`} tone={r.holdCurrentA > 30 ? "bad" : r.holdCurrentA > 15 ? "warn" : "good"} sub="per motor, stator" />
          <Stat label="Heat per motor while holding" value={`${r.holdHeatW.toFixed(0)} W`} />
        </div>
        <p className="muted">Our knowledge base rule for Kraken-class motors: design for 10 to 15 A or less held continuously, 30 A or less for a few seconds, and treat 40 A or more as a red flag.</p>
      </div>

      {winch && (
        <>
          <h2>Rope load</h2>
          <div className="card">
            <div className="field-row">
              <div className="field">
                <label>Rope</label>
                <select value={rope} onChange={(e) => setRope(e.target.value)}>
                  {ROPES.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.label}
                    </option>
                  ))}
                </select>
              </div>
              {ropeKind.id === "custom" && <NumField label="Breaking strength (lb)" value={customLb} onChange={setCustom} step={100} min={0} />}
            </div>
            <label className="pl-check">
              <input type="checkbox" checked={knot} onChange={(e) => setKnot(e.target.checked)} />
              <span>Tied with an ordinary knot (in Dyneema this can cut strength by half or more)</span>
            </label>
            <div className="calc-stats">
              <Stat label="Safety factor while lifting" value={`${sfLift.toFixed(1)}×`} tone={sfLift < 3 ? "bad" : "good"} sub={`${r.linePullLb.toFixed(0)} lb on the line`} />
              <Stat label="Safety factor at a hard stop" value={`${sfStop.toFixed(1)}×`} tone={sfStop < 3 ? "bad" : "good"} sub={`${stallPullLb.toFixed(0)} lb at the current limit`} />
            </div>
            <p className="muted">Strengths are class figures that our knowledge base has not verified, so check your rope's own rating. Aim for at least 3× on every part from the rung to the frame, and add soft limits so it never drives into the stop.</p>
          </div>
        </>
      )}

      <h2>Endgames by season</h2>
      <div className="card">
        <p>When the endgame was worth a quarter or more of a typical score (2017, 2018, 2022), every competitive robot had one and speed decided matches. When it was worth under a tenth (2026, and the 30-point climb in 2013), teams skipped it.</p>
        <DataTable
          head={["Game", "Task", "Points", "What won", "Source"]}
          rows={ENDGAMES.map((e) => [e.game, e.task, e.points, e.won, <span className="pl-tag">{e.checked ? "read from manual" : "from memory"}</span>])}
        />
        <p className="muted">Rows marked from memory have points that were not checked against the archived manuals. "What won" is a summary, not an official record.</p>
      </div>

      <h2>Common failures checklist</h2>
      <div className="card">
        <Checklist />
      </div>

      <HowWorked>
        <pre>{`winch torque   = weight × drum radius (rope layers included)        = ${(r.loadNm * NM_TO_LBIN).toFixed(0)} lbf·in worst
arm torque     = weight × arm length × cos(angle from level)
margin         = torque at the current limit × ratio × motors × efficiency ÷ torque needed
current        = free current + torque ÷ (ratio × motors × efficiency × Kt)
hold current   = torque ÷ (ratio × motors × Kt)
brake creep    = back-drive torque ÷ (Kt² ÷ resistance), then through the ratio
climb time     = the move stepped along the lift, speeding up and stopping at the top`}</pre>
        <Assumptions>
          <li>{MOTOR_SOURCE}</li>
          <li>One straight line or one arm. Pulleys, cascades, springs, swinging and a shifting centre of gravity are not modelled.</li>
          <li>The partner is treated as more weight on the same line.</li>
          <li>Rope layers are assumed to stack without nesting, so the full drum is slightly large.</li>
          <li>Battery current is an estimate with no sag and a lossless motor controller.</li>
        </Assumptions>
      </HowWorked>
    </div>
  );
}

function Checklist() {
  const [done, setDone] = useState<number[]>([]);
  return (
    <>
      {CLIMB_FAILURES.map(([failure, cause, fix], i) => (
        <label key={failure} className={`pl-check${done.includes(i) ? " done" : ""}`}>
          <input type="checkbox" checked={done.includes(i)} onChange={(e) => setDone(e.target.checked ? [...done, i] : done.filter((j) => j !== i))} />
          <span>
            <strong>{failure}.</strong> Cause: {cause}. Fix: {fix}.
          </span>
        </label>
      ))}
      <p className="muted">Ticks are not saved.</p>
    </>
  );
}
