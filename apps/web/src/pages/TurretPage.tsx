import { useMemo } from "react";
import {
  LBIN2_TO_KGM2,
  chooseAim,
  crtInfo,
  crtReadings,
  crtSolve,
  encoderStepDeg,
  inertiaFromWeight,
  missIn,
  trackingRateDegPerSec,
  travelInfo,
  turretRatio,
  turretTopSpeedDegPerSec,
  turretTurn,
  type TurretInput,
} from "@frckickoff/shared";
import { useSetupField } from "../features/sim/setup/SetupScope";
import { Assumptions, NumField, Stat } from "../features/sim/calcs/parts";
import { CalcShell, HowWorked, MOTOR_SOURCE, MotorFields, Warnings, knownMotor } from "../features/calc/CalcShell";
import { XYChart } from "../features/calc/XYChart";
import { TurretDrawing } from "../features/power-labs/TurretDrawing";
import { DataTable } from "../features/power-labs/DataTable";
import { AIM_TRADES, REAL_TURRETS } from "../features/power-labs/turret-data";
import "../features/power-labs/power-labs.css";

export function TurretPage() {
  return (
    <CalcShell tool="turret" title="Turret" lede="How fast a turret turns, whether it keeps up while you drive, how far a shot can miss from backlash, and how to know its angle. Seen from above, 0° is the front of the robot and positive angles turn counter-clockwise.">
      <Turret />
    </CalcShell>
  );
}

function Turret() {
  const [mode, setMode] = useSetupField("inertiaMode", "weight");
  const [weightLb, setWeight] = useSetupField("weightLb", 13.2);
  const [radiusIn, setRadius] = useSetupField("radiusIn", 4.7);
  const [lbIn2, setLbIn2] = useSetupField("lbIn2", 300);
  const [motor, setMotor] = useSetupField("motorId", "kraken-x44");
  const [numMotors, setNumMotors] = useSetupField("numMotors", 1);
  const [gearbox, setGearbox] = useSetupField("gearbox", 5);
  const [pinion, setPinion] = useSetupField("pinion", 10);
  const [ring, setRing] = useSetupField("ring", 100);
  const [limit, setLimit] = useSetupField("limitA", 40);
  const [frictionLbIn, setFriction] = useSetupField("frictionLbIn", 15);
  const [effPct, setEff] = useSetupField("effPct", 90);
  const [volts, setVolts] = useSetupField("volts", 12);
  const [rotorE4, setRotor] = useSetupField("rotorE4", 0.5);
  const [minDeg, setMin] = useSetupField("minDeg", -200);
  const [maxDeg, setMax] = useSetupField("maxDeg", 200);
  const [currentDeg, setCurrent] = useSetupField("currentDeg", 170);
  const [targetDeg, setTarget] = useSetupField("targetDeg", -140);
  const [spin, setSpin] = useSetupField("spinDps", 180);
  const [drive, setDrive] = useSetupField("driveFtps", 10);
  const [dist, setDist] = useSetupField("distFt", 12);
  const [counts, setCounts] = useSetupField("counts", 2048);
  const [backlash, setBacklash] = useSetupField("backlashDeg", 0.5);
  const [teethA, setTeethA] = useSetupField("teethA", 19);
  const [teethB, setTeethB] = useSetupField("teethB", 21);
  const [teethN, setTeethN] = useSetupField("teethN", 100);

  const motorId = knownMotor(motor, "kraken-x44");
  const inertia = mode === "typed" ? lbIn2 * LBIN2_TO_KGM2 : inertiaFromWeight(weightLb, radiusIn);
  const input: TurretInput = {
    inertiaKgM2: inertia,
    motorId,
    numMotors,
    gearboxRatio: gearbox,
    pinionTeeth: pinion,
    ringTeeth: ring,
    currentLimitA: limit,
    frictionNm: frictionLbIn * 0.112985,
    efficiency: Math.min(1, Math.max(0.2, effPct / 100)),
    volts,
    rotorKgM2: rotorE4 * 1e-4,
  };
  const ratio = turretRatio(input);
  const lo = Math.min(minDeg, maxDeg);
  const hi = Math.max(minDeg, maxDeg);
  const travel = travelInfo(lo, hi);
  const now = Math.min(hi, Math.max(lo, currentDeg));
  const choice = chooseAim(targetDeg, now, lo, hi);
  const ok = inertia > 0 && ratio > 0 && limit > 0;

  const key = JSON.stringify(input);
  const t90 = useMemo(() => turretTurn(input, 90), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const t180 = useMemo(() => turretTurn(input, 180), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const unwrap = useMemo(() => turretTurn(input, travel.unwrapDeg), [key, travel.unwrapDeg]); // eslint-disable-line react-hooks/exhaustive-deps
  const sweep = useMemo(
    () =>
      Array.from({ length: 40 }, (_, i) => {
        const total = 10 * 20 ** (i / 39);
        const r = turretTurn({ ...input, gearboxRatio: (total * pinion) / Math.max(1, ring) }, 180);
        return { x: total, y: r.reaches ? r.timeS : null };
      }),
    [key], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const top = turretTopSpeedDegPerSec(input);
  const need = trackingRateDegPerSec(spin, drive, dist);
  const spare = need > 0 ? top / need : Infinity;
  const step = encoderStepDeg(counts, ratio);
  const aimError = backlash + step / 2;
  const crt = crtInfo(Math.round(teethA), Math.round(teethB), Math.round(teethN));
  const turnsNow = (now - lo) / 360;
  const readings = crt ? crtReadings(turnsNow, teethA, teethB, teethN) : null;
  const solved = readings ? crtSolve(readings.a, readings.b, teethA, teethB, teethN) : null;
  const secs = (r: { reaches: boolean; timeS: number }) => (r.reaches ? `${r.timeS.toFixed(2)} s` : "cannot");
  const distances = Array.from({ length: 40 }, (_, i) => 3 + i * 0.75);

  const warnings: string[] = [];
  if (!ok) warnings.push("Enter a weight, ratio and current limit above zero.");
  else if (top === 0) warnings.push("The turret cannot move: friction is more than the motors give at this current limit.");
  else {
    if (!t180.reaches) warnings.push("The turret cannot finish a 180° turn with these inputs.");
    if (spare < 1) warnings.push("It cannot keep up with this spin and drive case. Gear it faster or raise the limit.");
    else if (spare < 1.5) warnings.push("It keeps up, but with less than 1.5× to spare (our rule of thumb, an estimate).");
  }
  if (travel.deadDeg > 0) warnings.push(`There is a ${travel.deadDeg.toFixed(0)}° dead zone: the drivebase has to help there.`);
  if (crt && crt.rangeTurns * 360 < travel.spanDeg) warnings.push("The two encoder tooth counts repeat before the end of travel, so the angle would be ambiguous.");

  return (
    <div>
      <div className="two-col">
        <div className="pl-inputs">
          <div className="card">
            <h3>What turns</h3>
            <div className="field">
              <label>How to give the inertia</label>
              <select value={mode} onChange={(e) => setMode(e.target.value)}>
                <option value="weight">Weight and radius of gyration</option>
                <option value="typed">Type the inertia from CAD</option>
              </select>
            </div>
            {mode === "typed" ? (
              <NumField label="Inertia about the turret axis (lb·in²)" value={lbIn2} onChange={setLbIn2} step={10} min={0} />
            ) : (
              <div className="field-row">
                <NumField label="Weight that turns (lb)" value={weightLb} onChange={setWeight} step={0.5} min={0} />
                <NumField label="Radius of gyration (in)" value={radiusIn} onChange={setRadius} step={0.1} min={0} hint="Roughly how far the weight sits from the axis." />
              </div>
            )}
          </div>
          <div className="card">
            <h3>Drive</h3>
            <MotorFields motorId={motorId} numMotors={numMotors} onMotor={setMotor} onCount={setNumMotors} />
            <div className="field-row">
              <NumField label="Gearbox ratio (before pinion)" value={gearbox} onChange={setGearbox} step={0.5} min={0.1} />
              <NumField label="Pinion or pulley teeth" value={pinion} onChange={setPinion} step={1} min={1} />
              <NumField label="Turret ring teeth" value={ring} onChange={setRing} step={5} min={1} />
            </div>
            <p className="calc-hint">Total ratio {ratio.toFixed(1)}:1.</p>
            <div className="field-row">
              <NumField label="Stator current limit (A)" value={limit} onChange={setLimit} step={5} min={1} />
              <NumField label="Friction at turret (lbf·in)" value={frictionLbIn} onChange={setFriction} step={1} min={0} hint="Bearing plus cable chain. Placeholder: measure yours." />
              <NumField label="Efficiency (%)" value={effPct} onChange={setEff} step={1} min={20} max={100} />
              <NumField label="Voltage (V)" value={volts} onChange={setVolts} step={0.5} min={6} max={12.8} />
              <NumField label="Rotor inertia (×10⁻⁴ kg·m²)" value={rotorE4} onChange={setRotor} step={0.1} min={0} hint="Estimate. No vendor publishes it." />
            </div>
          </div>
          <div className="card">
            <h3>Travel and aim</h3>
            <div className="field-row">
              <NumField label="Soft limit, clockwise end (°)" value={minDeg} onChange={setMin} step={5} min={-720} max={0} />
              <NumField label="Soft limit, other end (°)" value={maxDeg} onChange={setMax} step={5} min={0} max={720} />
            </div>
            <div className="field">
              <label htmlFor="pl-now">Turret is at {now.toFixed(0)}°</label>
              <input id="pl-now" className="pl-slider" type="range" min={lo} max={hi} value={now} onChange={(e) => setCurrent(Number(e.target.value))} />
            </div>
            <div className="field">
              <label htmlFor="pl-want">Goal is in direction {targetDeg}°</label>
              <input id="pl-want" className="pl-slider" type="range" min={-180} max={180} value={targetDeg} onChange={(e) => setTarget(Number(e.target.value))} />
            </div>
          </div>
          <div className="card">
            <h3>While driving</h3>
            <div className="field-row">
              <NumField label="Robot spin (°/s)" value={spin} onChange={setSpin} step={15} min={0} />
              <NumField label="Drive speed across the goal (ft/s)" value={drive} onChange={setDrive} step={1} min={0} />
              <NumField label="Distance to goal (ft)" value={dist} onChange={setDist} step={1} min={1} />
            </div>
          </div>
        </div>

        <div>
          <div className="card">
            <h3>Results (estimate)</h3>
            <Warnings list={warnings} ok="Turns, keeps up and can point every way." />
            <div className="calc-stats">
              <Stat label="Turn 90°" value={ok ? secs(t90) : "n/a"} tone="accent" />
              <Stat label="Turn 180°" value={ok ? secs(t180) : "n/a"} tone="accent" />
              <Stat label="Top speed" value={`${top.toFixed(0)}°/s`} />
              <Stat label="Needed to track" value={`${need.toFixed(0)}°/s`} tone={spare < 1 ? "bad" : spare < 1.5 ? "warn" : "good"} sub={`${Number.isFinite(spare) ? spare.toFixed(1) : "∞"}× to spare`} />
              <Stat label={`Unwind (${travel.unwrapDeg.toFixed(0)}°)`} value={ok ? secs(unwrap) : "n/a"} sub="when the goal passes an end" />
              <Stat label={`Possible miss at ${dist} ft`} value={`${missIn(aimError, dist).toFixed(1)} in`} sub={`${aimError.toFixed(2)}° of slop`} />
            </div>
            <TurretDrawing minDeg={lo} maxDeg={hi} currentDeg={now} targetDeg={targetDeg} choice={choice} />
            <p role="status">
              {!choice.reachable
                ? "The goal is in the dead zone. The turret waits at the nearest end."
                : Math.abs(choice.moveDeg) < 0.5
                  ? "On target."
                  : `Turn ${Math.abs(choice.moveDeg).toFixed(0)}° ${choice.moveDeg > 0 ? "counter-clockwise" : "clockwise"} to ${choice.angleDeg.toFixed(0)}°${choice.unwraps ? ". That is the long way round: the short way passes the end of travel, so stop feeding while it unwinds." : "."}`}
            </p>
            {choice.reachable && Math.abs(choice.moveDeg) >= 0.5 && <button onClick={() => setCurrent(choice.angleDeg)}>Turn it</button>}
          </div>
        </div>
      </div>

      <h2>Keeping up while you drive</h2>
      <div className="card">
        <XYChart
          series={[
            { label: "Needed", color: "var(--series-2)", points: distances.map((d) => ({ x: d, y: trackingRateDegPerSec(spin, drive, d) })) },
            { label: "Turret top speed", color: "var(--series-1)", dashed: true, points: distances.map((d) => ({ x: d, y: top })) },
          ]}
          xLabel="Distance to goal (ft)"
          yLabel="turret speed (°/s)"
        />
        <p className="muted">Worst case: the spin and the driving past add together. Closer to the goal, the direction to it changes faster. Feed the robot's gyro rate to the turret as velocity feedforward, or it lags behind.</p>
      </div>

      <h2>Which ratio?</h2>
      <div className="card">
        <XYChart
          series={[{ label: "180° turn", color: "var(--series-1)", points: sweep }]}
          marks={ok && t180.reaches && ratio >= 10 && ratio <= 200 ? [{ x: ratio, y: t180.timeS, label: `yours ${ratio.toFixed(0)}:1`, color: "var(--series-2)" }] : []}
          xLabel="Total ratio"
          yLabel="seconds for 180°"
          logX
        />
        <p className="muted">The turret binders we read mostly use 45:1 to 56:1 on one motor (one, 971, used 102.4:1 with the climber on the turret). Cables, gear teeth at the hard stops and the feed path usually limit you before the motor does.</p>
      </div>

      <h2>Aim resolution and backlash</h2>
      <div className="card">
        <div className="field-row">
          <NumField label="Encoder counts per motor turn" value={counts} onChange={setCounts} step={1} min={1} hint="Talon FX 2048, NEO hall 42, Vortex with SPARK Flex 7168." />
          <NumField label="Backlash measured at the turret (°)" value={backlash} onChange={setBacklash} step={0.05} min={0} hint="Lock the motor, rock the turret, use a dial indicator. 0.5 is a placeholder." />
        </div>
        <div className="calc-stats">
          <Stat label="Smallest encoder step at turret" value={`${step.toFixed(4)}°`} />
          <Stat label={`Miss from encoder step at ${dist} ft`} value={`${missIn(step, dist).toFixed(3)} in`} />
          <Stat label={`Miss from backlash at ${dist} ft`} value={`${missIn(backlash, dist).toFixed(1)} in`} />
        </div>
        <p className="muted">Slop in the first stages hurts most: the pinion and a loose hex bore. The big ring gear matters less because its radius is large: 0.005 in of tooth clearance at a 6.5 in radius is only 0.044°.</p>
      </div>

      <h2>Absolute angle from two encoders</h2>
      <div className="card">
        <p>Put two absolute encoders on pinions with different tooth counts, both meshing with the same gear. Each one repeats quickly, but the pair of readings only repeats after many turns. This is the Chinese remainder trick.</p>
        <div className="field-row">
          <NumField label="Encoder A pinion teeth" value={teethA} onChange={(v) => setTeethA(Math.max(1, Math.round(v)))} step={1} min={1} />
          <NumField label="Encoder B pinion teeth" value={teethB} onChange={(v) => setTeethB(Math.max(1, Math.round(v)))} step={1} min={1} />
          <NumField label="Shared gear teeth" value={teethN} onChange={(v) => setTeethN(Math.max(1, Math.round(v)))} step={5} min={1} />
        </div>
        {crt && readings && (
          <>
            <div className="calc-stats">
              <Stat label="Unique range" value={`${(crt.rangeTurns * 360).toFixed(0)}°`} tone={crt.rangeTurns * 360 < travel.spanDeg ? "bad" : "good"} sub={`${crt.rangeTurns.toFixed(3)} turns, you need ${(travel.spanDeg / 360).toFixed(2)}`} />
              <Stat label="Error the pair can take" value={`${crt.errorBudgetDeg.toFixed(2)}°`} sub="at the turret, all sources together" />
              <Stat label={`Now (${(now - lo).toFixed(0)}° past the end), A reads`} value={`${readings.a.toFixed(3)} rev`} />
              <Stat label="B reads" value={`${readings.b.toFixed(3)} rev`} />
              <Stat label="Solved back" value={solved === null ? "out of range" : `${(solved * 360).toFixed(1)}°`} />
            </div>
            {crt.commonFactor > 1 && <p className="muted">These two tooth counts share a factor of {crt.commonFactor}, which shortens the range. Coprime counts give the longest.</p>}
            <p className="muted">Solve once at startup with the turret still, then run on the motor's own encoder. Backlash, loose pinions or loose magnets make it fail. A homing switch is the simpler option if the turret may move at enable.</p>
          </>
        )}
      </div>

      <h2>Turret, or aim with the drivebase?</h2>
      <div className="card">
        <DataTable head={["Question", "Turret", "Swerve aims the robot"]} rows={AIM_TRADES} />
        <p>
          <strong>For a team with limited resources:</strong> build a turret only if your swerve and intake already work by week 3, you have built or can buy a turret, and the game rewards shooting on the move more than raw volume. A fixed shooter that is finished and tuned beats a turret that is still being debugged at your first event.
        </p>
      </div>

      <h2>Real turrets</h2>
      <div className="card">
        <DataTable
          head={["Robot", "Drive", "Travel", "Notes and caveats"]}
          rows={REAL_TURRETS.map((t) => [
            <a href={t.url} target="_blank" rel="noreferrer">{t.robot}</a>,
            t.drive,
            t.travel,
            t.note,
          ])}
        />
      </div>

      <HowWorked>
        <pre>{`total ratio     = gearbox × ring teeth ÷ pinion teeth                 = ${ratio.toFixed(1)}
inertia         = mass × radius of gyration²                          = ${inertia.toFixed(3)} kg·m²
turn time       = speed up as hard as the current limit allows, then brake, stepped along the move
top speed       = motor speed left after friction and free current, ÷ ratio = ${top.toFixed(0)}°/s
needed rate     = robot spin + drive speed ÷ distance (radians)        = ${need.toFixed(0)}°/s
miss            = distance × tan(backlash + half an encoder step)`}</pre>
        <Assumptions>
          <li>{MOTOR_SOURCE}</li>
          <li>Friction is one steady torque. Cable chain drag really changes with direction and position.</li>
          <li>Tracking assumes the robot drives square across the line to the goal. Robot spin-up acceleration is not included.</li>
          <li>Put soft limits 5 to 10° inside real, padded hard stops.</li>
        </Assumptions>
      </HowWorked>
    </div>
  );
}
