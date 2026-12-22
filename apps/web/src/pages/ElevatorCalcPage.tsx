import { useMemo } from "react";
import { Link } from "react-router-dom";
import { elevatorResult, elevatorSweep, type ElevatorInput, type Rigging } from "@frckickoff/shared";
import { useSetupField } from "../features/sim/setup/SetupScope";
import { Assumptions, NumField, Stat } from "../features/sim/calcs/parts";
import { CalcShell, HowWorked, MOTOR_SOURCE, MotorFields, Warnings, knownMotor } from "../features/calc/CalcShell";
import { XYChart } from "../features/calc/XYChart";

export function ElevatorCalcPage() {
  return (
    <CalcShell
      tool="elevator"
      title="Elevator calculator"
      lede={
        <>
          How fast will it go up, what does it take to hold it, and what numbers does the code start with? Change anything and the page recalculates. Planning stage
          lengths instead? Use the <Link to="/simulate?tool=climber">stage configurator</Link>.
        </>
      }
    >
      <Elevator />
    </CalcShell>
  );
}

function Elevator() {
  const [motor, setMotor] = useSetupField("motorId", "kraken-x60");
  const [numMotors, setNumMotors] = useSetupField("numMotors", 2);
  const [ratio, setRatio] = useSetupField("ratio", 5);
  const [drum, setDrum] = useSetupField("drumIn", 1.8);
  const [rigging, setRigging] = useSetupField<Rigging>("rigging", "continuous");
  const [stages, setStages] = useSetupField("movingStages", 1);
  const [stageLb, setStageLb] = useSetupField("stageLb", 5);
  const [carriageLb, setCarriageLb] = useSetupField("carriageLb", 15);
  const [travel, setTravel] = useSetupField("travelIn", 48);
  const [limit, setLimit] = useSetupField("limitA", 60);
  const [effPct, setEffPct] = useSetupField("effPct", 85);
  const [volts, setVolts] = useSetupField("volts", 12);
  const [spring, setSpring] = useSetupField("springLb", 0);

  const motorId = knownMotor(motor, "kraken-x60");
  const input: ElevatorInput = {
    motorId,
    numMotors,
    ratio,
    drumDiameterIn: drum,
    rigging: rigging === "cascade" ? "cascade" : "continuous",
    movingStages: stages,
    stageWeightLb: stageLb,
    carriageWeightLb: carriageLb,
    travelIn: travel,
    currentLimitA: limit,
    efficiency: effPct / 100,
    voltage: volts,
    springLb: spring,
  };
  const key = JSON.stringify(input);
  const r = useMemo(() => elevatorResult(input), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const sweep = useMemo(() => elevatorSweep(input), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const toIn = 1 / 0.0254;
  const secs = (ok: boolean, t: number) => (ok ? `${t.toFixed(2)} s` : "cannot");
  const ff = r.feedforward;
  const here = r.up.reaches ? [{ x: ratio, y: r.up.timeS, label: `yours ${ratio}:1`, color: "var(--series-2)" }] : [];
  const bestMark = sweep.best ? [{ x: sweep.best.ratio, y: sweep.best.timeS as number, label: `best ${sweep.best.ratio}:1`, color: "var(--series-3)" }] : [];

  return (
    <div>
      <div className="two-col">
        <div className="card">
          <h3>Mechanism</h3>
          <div className="field-row">
            <div className="field">
              <label>Rigging</label>
              <select value={input.rigging} onChange={(e) => setRigging(e.target.value === "cascade" ? "cascade" : "continuous")}>
                <option value="continuous">Continuous (one rope or belt)</option>
                <option value="cascade">Cascade (all stages move together)</option>
              </select>
            </div>
            <NumField label="Moving stages, not counting the carriage" value={stages} onChange={(v) => setStages(Math.min(5, Math.max(0, Math.round(v))))} step={1} min={0} max={5} hint="A usual '2-stage' elevator: enter 1." />
          </div>
          <div className="field-row">
            <NumField label="Carriage + mechanism + piece (lb)" value={carriageLb} onChange={setCarriageLb} step={0.5} min={0} />
            <NumField label="Each moving stage (lb)" value={stageLb} onChange={setStageLb} step={0.5} min={0} />
            <NumField label="Travel to full height (in)" value={travel} onChange={setTravel} step={1} min={1} />
          </div>
          <div className="field-row">
            <NumField label="Spool or pulley diameter (in)" value={drum} onChange={setDrum} step={0.05} min={0.25} />
            <NumField label="Gear ratio (motor turns : pulley turn)" value={ratio} onChange={setRatio} step={0.5} min={0.5} />
            <NumField label="Constant-force spring pull (lb, 0 = none)" value={spring} onChange={setSpring} step={0.5} min={0} />
          </div>
          <h3>Motors</h3>
          <MotorFields motorId={motorId} numMotors={numMotors} onMotor={setMotor} onCount={setNumMotors} />
          <div className="field-row">
            <NumField label="Stator current limit per motor (A)" value={limit} onChange={setLimit} step={5} min={5} />
            <NumField label="Efficiency (%)" value={effPct} onChange={setEffPct} step={1} min={20} max={100} />
            <NumField label="Voltage (V)" value={volts} onChange={setVolts} step={0.5} min={6} max={12} hint="Try 10.5 for a tired battery." />
          </div>
        </div>

        <div className="card">
          <h3>Result (estimate)</h3>
          <Warnings list={r.warnings} ok="Lifts with at least 2× to spare and holds under 20 A." />
          <div className="calc-stats">
            <Stat label="Up, as fast as the motors can" value={secs(r.up.reaches, r.up.timeS)} tone="accent" />
            <Stat label="Down" value={secs(r.down.reaches, r.down.timeS)} />
            <Stat label="Up, with the code profile below" value={r.up.trapezoid ? `${r.up.trapezoid.timeS.toFixed(2)} s` : "n/a"} sub="80 % of what is available" />
            <Stat label="Top speed" value={r.up.reaches ? `${r.maxSpeedInPerSec.toFixed(0)} in/s` : "n/a"} />
            <Stat label="Holding current per motor" value={`${r.holdCurrentA.toFixed(1)} A`} tone={r.holdCurrentA > 20 ? "warn" : "good"} />
            <Stat label="Holding voltage" value={`${r.holdVoltage.toFixed(2)} V`} />
            <Stat label="Most it can lift at the current limit" value={`${r.maxLiftLb.toFixed(0)} lb`} sub={`load on the carriage side: ${r.netLoadLb.toFixed(1)} lb`} />
            <Stat label="Safety margin" value={r.safetyMargin === null ? "spring holds it" : `${r.safetyMargin.toFixed(1)}×`} tone={r.safetyMargin !== null && r.safetyMargin < 2 ? "warn" : "good"} />
          </div>
          <h3>Belt or rope tension (drive strand)</h3>
          <div className="calc-stats">
            <Stat label="Holding still" value={`${r.tensionHoldLb.toFixed(0)} lb`} />
            <Stat label="Hardest acceleration" value={`${r.tensionAccelLb.toFixed(0)} lb`} />
            <Stat label="Driven into a hard stop" value={`${r.tensionStallLb.toFixed(0)} lb`} sub="size the belt, rope and anchors for this" />
          </div>
        </div>
      </div>

      <h2>Code starting values</h2>
      <div className="card calc-table-wrap">
        <p className="muted">Starting points only. Run a system identification or tune on the real elevator; kS (friction) has to be measured.</p>
        <div className="calc-stats">
          <Stat label="kG" value={`${ff.kG.toFixed(3)} V`} />
          <Stat label="kV (carriage metres)" value={`${ff.kV.toFixed(2)} V·s/m`} />
          <Stat label="kA (carriage metres)" value={`${ff.kA.toFixed(3)} V·s²/m`} />
          <Stat label="kV (per motor rotation/s)" value={`${ff.kVRotor.toFixed(4)} V`} />
          <Stat label="kA (per motor rotation/s²)" value={`${ff.kARotor.toFixed(5)} V`} />
          <Stat label="Carriage travel per motor turn" value={`${r.inchesPerMotorTurn.toFixed(3)} in`} />
        </div>
        {r.up.trapezoid && (
          <p>
            Profile: cruise <strong>{(r.up.trapezoid.cruiseVelocity * toIn).toFixed(0)} in/s</strong> ({r.up.trapezoid.cruiseVelocity.toFixed(2)} m/s), acceleration{" "}
            <strong>{(r.up.trapezoid.acceleration * toIn).toFixed(0)} in/s²</strong> ({r.up.trapezoid.acceleration.toFixed(2)} m/s²).
          </p>
        )}
      </div>

      <h2>Which ratio is fastest?</h2>
      <div className="card">
        <XYChart
          series={[{ label: "Time up", color: "var(--series-1)", points: sweep.points.map((p) => ({ x: p.ratio, y: p.timeS })) }]}
          marks={[...bestMark, ...here]}
          xLabel="Gear ratio"
          yLabel="seconds to full height"
          logX
        />
        <p className="muted">
          Ratios that cannot hold the load with 1.5× to spare are left blank. {sweep.best ? `Fastest: ${sweep.best.ratio}:1 at ${(sweep.best.timeS as number).toFixed(2)} s.` : "No ratio from 1.5:1 to 40:1 works."} A little slower than
          the fastest is usually worth it for less current and gentler stops.
        </p>
        {sweep.best && (
          <button onClick={() => setRatio(sweep.best!.ratio)}>Use {sweep.best.ratio}:1</button>
        )}
      </div>

      <h2>The move</h2>
      <div className="card">
        <XYChart series={[{ label: "Height (in)", color: "var(--series-1)", points: r.up.trace.map((p) => ({ x: p.tSeconds, y: p.position * toIn })) }]} xLabel="seconds" yLabel="height (in)" />
        <XYChart series={[{ label: "Speed (in/s)", color: "var(--series-3)", points: r.up.trace.map((p) => ({ x: p.tSeconds, y: p.velocity * toIn })) }]} xLabel="seconds" yLabel="speed (in/s)" />
      </div>

      <HowWorked>
        <pre>{`moving parts      = carriage + ${input.movingStages} stage(s)
speed multiplier  = ${r.speedMultiplier} (cascade: number of moving parts; continuous: 1)
load at carriage  = sum of (how far each part moves per inch of carriage × its weight) − spring
                  = ${r.netLoadLb.toFixed(2)} lb
motor torque to hold = load × pulley radius × multiplier ÷ (ratio × motors × efficiency)
holding current   = that torque ÷ Kt          (Kt = stall torque ÷ stall current)  = ${r.holdCurrentA.toFixed(1)} A
kG = holding current × winding resistance (12 V ÷ stall current)                  = ${ff.kG.toFixed(3)} V
kV = motor turns per metre ÷ motor speed per volt                                 = ${ff.kV.toFixed(3)} V per m/s
kA = volts needed per 1 m/s² of the moving mass                                   = ${ff.kA.toFixed(4)} V per m/s²
drive tension     = load × multiplier (+ mass × acceleration while speeding up)`}</pre>
        <p>
          Time is worked out in small steps: at each height the motor torque comes from its speed-torque curve, capped at the current limit, and the carriage brakes as hard as the
          same limit allows so it arrives stopped.
        </p>
        <Assumptions>
          <li>{MOTOR_SOURCE}</li>
          <li>Continuous rigging is treated as the worst case: every stage moving with the carriage. Real stages move one after another.</li>
          <li>Efficiency is one number for gears, belts and sliding friction. Losses slow the lift and help the braking.</li>
          <li>Motor rotor and gear inertia are ignored; at low ratios the real time is a little longer. No battery (supply current) limit.</li>
          <li>The spring is a constant pull over the whole travel.</li>
        </Assumptions>
      </HowWorked>
    </div>
  );
}
