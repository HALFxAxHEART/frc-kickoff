import { Link } from "react-router-dom";
import {
  DEFAULT_SLIP,
  FLIGHT_GOALS,
  distanceSteps,
  findPiece,
  lookupShot,
  solveMovingShot,
  twoPointShot,
  type ShotMapInput,
  type StandingShot,
} from "@frckickoff/shared";
import { CalcShell, HowWorked, Warnings } from "../features/calc/CalcShell";
import { useSetupField } from "../features/sim/setup/SetupScope";
import { Assumptions, Notice, NumField, Stat } from "../features/sim/calcs/parts";
import { goalPreset } from "../features/shot-labs/goals";
import { TopView } from "../features/shot-labs/TopView";
import { useShotMap } from "../features/shot-labs/useShotMap";
import "../features/shot-labs/shot-labs.css";

export function MovingShotPage() {
  return (
    <CalcShell
      tool="movingshot"
      title="Shoot on the move"
      lede={
        <>
          A piece fired from a moving robot keeps the robot's speed. So aim at a "virtual goal": the real goal moved backwards by speed × flight time. This page finds it, the lead angle, the new RPM and
          how fast a turret must turn. Standing shots: <Link to="/shot-map">RPM and spin map</Link>.
        </>
      }
    >
      <Moving />
    </CalcShell>
  );
}

function Moving() {
  const [source, setSource] = useSetupField("source", "solve");
  const [goalId, setGoalId] = useSetupField("goalId", "2026");
  const [angle, setAngle] = useSetupField("angleDeg", 65);
  const [release, setRelease] = useSetupField("releaseIn", 24);
  const [wheelIn, setWheelIn] = useSetupField("wheelIn", 4);
  const [factor, setFactor] = useSetupField("factor", DEFAULT_SLIP.hood);
  const [nearFt, setNearFt] = useSetupField("nearFt", 8);
  const [nearS, setNearS] = useSetupField("nearS", 0.97);
  const [nearRpm, setNearRpm] = useSetupField("nearRpm", 1500);
  const [farFt, setFarFt] = useSetupField("farFt", 14);
  const [farS, setFarS] = useSetupField("farS", 1.18);
  const [farRpm, setFarRpm] = useSetupField("farRpm", 1830);

  const [distFt, setDist] = useSetupField("distFt", 11);
  const [bearing, setBearing] = useSetupField("bearingDeg", 0);
  const [heading, setHeading] = useSetupField("headingDeg", 0);
  const [vx, setVx] = useSetupField("vxFps", 0);
  const [vy, setVy] = useSetupField("vyFps", 6);
  const [omega, setOmega] = useSetupField("omegaDps", 0);
  const [offF, setOffF] = useSetupField("offsetFwdIn", 0);
  const [offL, setOffL] = useSetupField("offsetLeftIn", 0);
  const [delay, setDelay] = useSetupField("delayS", 0.03);
  const [dragK, setDragK] = useSetupField("dragK", 0.375);

  const preset = goalPreset(goalId) ?? goalPreset("2026")!;
  const solving = source !== "typed";
  const input: ShotMapInput = {
    piece: findPiece(preset.start.pieceId)!,
    goal: preset.goal,
    wheels: { mode: "hood", wheelIn, exitFactor: factor, secondRatio: 1, motorId: "kraken-x60", ratio: 1 },
    hood: { adjustable: false, angleDeg: Math.min(85, Math.max(0, angle)), minDeg: 0, maxDeg: 85, pick: "slowest" },
    releaseIn: Math.max(0, release),
  };
  const base = preset.start.distanceFt * 12;
  // nothing to solve when the numbers are typed: a one-row job costs next to nothing
  const map = useShotMap({ input, distancesIn: solving ? distanceSteps(base * 0.4, base * 2.2, 12) : [base] });
  const table = map.rows.filter((r) => r?.ok);
  const distanceIn = Math.max(12, distFt * 12);

  const shot: StandingShot | null = solving
    ? table.length >= 2
      ? (d) => {
          const v = lookupShot(table, d)!;
          return { timeS: v.timeS, rpm: v.wheelRpm };
        }
      : null
    : twoPointShot({ distanceIn: nearFt * 12, timeS: nearS, rpm: nearRpm }, { distanceIn: farFt * 12, timeS: farS, rpm: farRpm });

  const result = shot
    ? solveMovingShot(
        { distanceIn, bearingDeg: bearing, headingDeg: heading, offsetForwardIn: offF, offsetLeftIn: offL, vxFps: vx, vyFps: vy, omegaDps: omega, delayS: Math.max(0, delay), dragK: Math.max(0, dragK) },
        shot,
      )
    : null;

  const warnings: string[] = [];
  if (result) {
    if (!result.converged) warnings.push("The answer did not settle: at this speed the flight time changes too fast with distance. Treat it as rough.");
    if (solving && !map.busy && lookupShot(table, result.virtualDistanceIn)?.outside)
      warnings.push(`The virtual goal (${(result.virtualDistanceIn / 12).toFixed(1)} ft) is outside the distances that have a shot at this hood angle. The end of the table is used.`);
  }

  const side = (deg: number) => (Math.abs(deg) < 0.05 ? "straight" : deg > 0 ? "left of the goal" : "right of the goal");

  return (
    <div>
      <div className="slab-layout">
        <div className="card slab-inputs">
          <h3>Robot right now</h3>
          <p className="calc-hint">Field directions: 0° is up the drawing, angles turn counter-clockwise, +y is left.</p>
          <div className="field-row">
            <NumField label="Distance to goal (ft)" value={distFt} onChange={setDist} step={0.5} min={1} />
            <NumField label="Direction to goal (°)" value={bearing} onChange={setBearing} step={5} />
            <NumField label="Robot heading (°)" value={heading} onChange={setHeading} step={5} />
          </div>
          <div className="field-row">
            <NumField label="Velocity x, up (ft/s)" value={vx} onChange={setVx} step={0.5} />
            <NumField label="Velocity y, left (ft/s)" value={vy} onChange={setVy} step={0.5} />
            <NumField label="Turn rate (°/s)" value={omega} onChange={setOmega} step={10} />
          </div>
          <h3>Shooter and timing</h3>
          <div className="field-row">
            <NumField label="Shooter forward of centre (in)" value={offF} onChange={setOffF} step={1} />
            <NumField label="Shooter left of centre (in)" value={offL} onChange={setOffL} step={1} />
          </div>
          <div className="field-row">
            <NumField label="System delay (s)" value={delay} onChange={setDelay} step={0.01} min={0} hint="Team 6328 used 0.03 s." />
            <NumField label="Drag correction k (1/s)" value={dragK} onChange={setDragK} step={0.025} min={0} hint="6328: 0.375. 0 turns it off." />
          </div>
          <h3>Flight time and RPM</h3>
          <div className="field">
            <label htmlFor="ms-source">Where they come from</label>
            <select id="ms-source" value={solving ? "solve" : "typed"} onChange={(e) => setSource(e.target.value)}>
              <option value="solve">Solve them for a past-game goal</option>
              <option value="typed">Type two measured shots</option>
            </select>
          </div>
          {solving ? (
            <>
              <div className="field">
                <label htmlFor="ms-goal">Goal and its game piece</label>
                <select
                  id="ms-goal"
                  value={preset.id}
                  onChange={(e) => {
                    const next = goalPreset(e.target.value);
                    if (!next) return;
                    setGoalId(next.id);
                    setRelease(next.start.releaseIn);
                    setAngle(Math.round(next.start.angleDeg));
                    setDist(next.start.distanceFt);
                  }}
                >
                  {FLIGHT_GOALS.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field-row">
                <NumField label="Launch angle (°)" value={angle} onChange={setAngle} step={1} min={0} max={85} />
                <NumField label="Release height (in)" value={release} onChange={setRelease} step={1} min={0} />
                <NumField label="Wheel diameter (in)" value={wheelIn} onChange={setWheelIn} step={0.5} min={1} />
                <NumField label="Exit factor (estimate)" value={factor} onChange={setFactor} step={0.01} min={0.05} max={1} />
              </div>
              <p className="calc-hint">One wheel and a fixed hood, solved with the same model as the RPM and spin map.</p>
            </>
          ) : (
            <>
              <div className="field-row">
                <NumField label="Near shot distance (ft)" value={nearFt} onChange={setNearFt} step={0.5} min={1} />
                <NumField label="Near flight time (s)" value={nearS} onChange={setNearS} step={0.01} min={0} />
                <NumField label="Near wheel RPM" value={nearRpm} onChange={setNearRpm} step={50} min={0} />
              </div>
              <div className="field-row">
                <NumField label="Far shot distance (ft)" value={farFt} onChange={setFarFt} step={0.5} min={1} />
                <NumField label="Far flight time (s)" value={farS} onChange={setFarS} step={0.01} min={0} />
                <NumField label="Far wheel RPM" value={farRpm} onChange={setFarRpm} step={50} min={0} />
              </div>
              <p className="calc-hint">
                A straight line is drawn through the two shots. The starting numbers are rounded from team 6328's 2026 table for a drum shooter; yours will differ. Film your shots in slow motion to get flight
                time.
              </p>
            </>
          )}
        </div>

        <div className="slab-out">
          {map.error && solving && <Notice tone="bad">{map.error}</Notice>}
          {result ? (
            <>
              <div className="card">
                <div className="slab-big">
                  <Stat label="Lead angle" value={`${Math.abs(result.leadDeg).toFixed(1)}°`} sub={side(result.leadDeg)} tone="accent" />
                  <Stat label="Wheel RPM" value={result.rpm.toFixed(0)} sub={`standing still: ${result.rpmUncorrected.toFixed(0)}`} tone="accent" />
                  <Stat label="Miss if not corrected" value={`${result.missIn.toFixed(0)} in`} tone={result.missIn > 6 ? "bad" : "good"} />
                </div>
                <TopView result={result} headingDeg={heading} />
              </div>
              <Warnings list={warnings} />
              <div className="card">
                <div className="calc-stats">
                  <Stat label="Turret angle from robot front" value={`${result.turretDeg.toFixed(1)}°`} sub="positive = left" />
                  <Stat label="Field aim direction" value={`${result.aimDeg.toFixed(1)}°`} />
                  <Stat label="Turret feedforward rate" value={`${result.turretRateDps.toFixed(1)}°/s`} sub={`${((result.turretRateDps * Math.PI) / 180).toFixed(2)} rad/s`} />
                  <Stat label="Look up at this distance" value={`${(result.virtualDistanceIn / 12).toFixed(2)} ft`} sub={`real goal: ${(result.realDistanceIn / 12).toFixed(2)} ft`} />
                  <Stat label="Flight time" value={`${result.timeS.toFixed(2)} s`} sub={`lead uses ${result.effectiveTimeS.toFixed(2)} s`} />
                  <Stat
                    label="Miss, if not corrected"
                    value={`${Math.abs(result.missLongIn).toFixed(0)} in ${result.missLongIn >= 0 ? "long" : "short"}`}
                    sub={`${Math.abs(result.missLeftIn).toFixed(0)} in ${result.missLeftIn >= 0 ? "left" : "right"}`}
                  />
                </div>
              </div>
            </>
          ) : (
            <div className="card">
              {map.busy ? <p className="muted">Working out the standing shots…</p> : <Notice tone="bad">Fewer than two distances have a shot at this hood angle and release height. Change the launch angle.</Notice>}
            </div>
          )}
        </div>
      </div>

      <HowWorked>
        <pre>{`shooter velocity = robot velocity + turn rate × shooter offset
pose at release  = pose now moved forward by the system delay
lead time        = (1 − e^(−k × flight time)) ÷ k
virtual goal     = real goal − shooter velocity × lead time
repeat with the flight time for the virtual distance until it stops moving
aim at the virtual goal, take RPM (and hood angle) from the virtual distance
turret rate      = change in (aim − heading) a few milliseconds apart`}</pre>
        <Assumptions>
          <li>Velocity and turn rate stay the same during the delay and the flight. Hold fire while the robot is speeding up or braking hard.</li>
          <li>The drag correction and the delay are team 6328's 2026 values (team knowledge base, shooter chapter 6.5). Find your own by testing.</li>
          <li>Turret angle limits, turret speed and how far off the aim can be are not checked.</li>
        </Assumptions>
      </HowWorked>
    </div>
  );
}
