import { useMemo } from "react";
import { Link } from "react-router-dom";
import { armCalcResult, armSweep, type ArmCalcInput, type ArmMass, type Counterbalance } from "@frckickoff/shared";
import { useSetupField } from "../features/sim/setup/SetupScope";
import { Assumptions, NumField, Stat } from "../features/sim/calcs/parts";
import { Num } from "../features/intake-lab/Num";
import { CalcShell, HowWorked, MOTOR_SOURCE, MotorFields, Warnings, knownMotor } from "../features/calc/CalcShell";
import { XYChart } from "../features/calc/XYChart";
import { toArmMasses } from "../features/calc/armRows";

export function ArmCalcPage() {
  return (
    <CalcShell
      tool="armcalc"
      title="Arm and pivot calculator"
      lede={
        <>
          Gravity torque through the swing, holding current, how long a move takes and how fast the tip goes. Angles are from level: 0° points straight out, 90° straight up.
          For an arm that also extends, use <Link to="/simulate?tool=pinkarm">Pivot + Telescope</Link>.
        </>
      }
    >
      <Arm />
    </CalcShell>
  );
}

const DEFAULT_MASSES: ArmMass[] = [
  { name: "Arm tube", weightLb: 3, distIn: 12, lengthIn: 24 },
  { name: "Gripper + game piece", weightLb: 6, distIn: 24, lengthIn: 0 },
];

type CbKind = Counterbalance["kind"];

function Arm() {
  const [motor, setMotor] = useSetupField("motorId", "kraken-x60");
  const [numMotors, setNumMotors] = useSetupField("numMotors", 1);
  const [ratio, setRatio] = useSetupField("ratio", 100);
  const [rawMasses, setMasses] = useSetupField<ArmMass[]>("masses", DEFAULT_MASSES);
  const [length, setLength] = useSetupField("armLengthIn", 26);
  const [startDeg, setStart] = useSetupField("startDeg", -30);
  const [endDeg, setEnd] = useSetupField("endDeg", 90);
  const [limit, setLimit] = useSetupField("limitA", 40);
  const [effPct, setEffPct] = useSetupField("effPct", 80);
  const [volts, setVolts] = useSetupField("volts", 12);
  const [cbKind, setCbKind] = useSetupField<CbKind>("cb", "none");
  const [cbLbIn, setCbLbIn] = useSetupField("cbLbIn", 100);
  const [gasLb, setGasLb] = useSetupField("gasLb", 40);
  const [anchorX, setAnchorX] = useSetupField("gasAnchorX", 0);
  const [anchorY, setAnchorY] = useSetupField("gasAnchorY", -6);
  const [attach, setAttach] = useSetupField("gasAttach", 6);
  const [offset, setOffset] = useSetupField("gasOffset", 0);

  const motorId = knownMotor(motor, "kraken-x60");
  const masses = toArmMasses(rawMasses);
  const counterbalance: Counterbalance =
    cbKind === "torque"
      ? { kind: "torque", lbIn: cbLbIn }
      : cbKind === "gas"
        ? { kind: "gas", forceLb: gasLb, anchorXIn: anchorX, anchorYIn: anchorY, armAttachIn: attach, armOffsetIn: offset }
        : { kind: "none" };
  const input: ArmCalcInput = {
    motorId,
    numMotors,
    ratio,
    masses,
    armLengthIn: length,
    startDeg,
    endDeg,
    currentLimitA: limit,
    efficiency: effPct / 100,
    voltage: volts,
    counterbalance,
  };
  const key = JSON.stringify(input);
  const r = useMemo(() => armCalcResult(input), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const sweep = useMemo(() => armSweep(input), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const lbIn = (nm: number) => nm / (4.4482216152605 * 0.0254);
  const secs = (ok: boolean, t: number) => (ok ? `${t.toFixed(2)} s` : "cannot");
  const ff = r.feedforward;
  const slow = Math.max(r.forward.timeS, r.back.timeS);
  const marks = [
    ...(sweep.best ? [{ x: sweep.best.ratio, y: sweep.best.timeS as number, label: `best ${sweep.best.ratio}:1`, color: "var(--series-3)" }] : []),
    ...(r.forward.reaches && r.back.reaches ? [{ x: ratio, y: slow, label: `yours ${ratio}:1`, color: "var(--series-2)" }] : []),
  ];
  const setRow = (i: number, patch: Partial<ArmMass>) => setMasses(masses.map((m, j) => (j === i ? { ...m, ...patch } : m)));

  return (
    <div>
      <div className="two-col">
        <div className="card">
          <h3>What is on the arm</h3>
          <div className="calc-table-wrap">
            <table className="calc-table stack stack4">
              <thead>
                <tr>
                  <th>Part</th>
                  <th>Weight (lb)</th>
                  <th>Centre from pivot (in)</th>
                  <th>Length along arm (in)</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {masses.map((m, i) => (
                  <tr key={i}>
                    <td data-label="Part">
                      <input type="text" maxLength={60} value={m.name} onChange={(e) => setRow(i, { name: e.target.value })} aria-label="Part name" />
                    </td>
                    <td data-label="lb">
                      <Num value={m.weightLb} onChange={(v) => setRow(i, { weightLb: v })} step={0.5} min={0} />
                    </td>
                    <td data-label="From pivot">
                      <Num value={m.distIn} onChange={(v) => setRow(i, { distIn: v })} step={0.5} />
                    </td>
                    <td data-label="Length">
                      <Num value={m.lengthIn} onChange={(v) => setRow(i, { lengthIn: v })} step={1} min={0} />
                    </td>
                    <td className="row-remove no-label">
                      <button aria-label={`Remove ${m.name}`} onClick={() => setMasses(masses.filter((_, j) => j !== i))}>
                        ✕
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button disabled={masses.length >= 12} onClick={() => setMasses([...masses, { name: "Part", weightLb: 1, distIn: 10, lengthIn: 0 }])}>
            Add a part
          </button>
          <p className="calc-hint">A negative distance is weight behind the pivot (a counterweight). Length 0 means a lump.</p>
          <div className="field-row">
            <NumField label="Pivot to furthest tip (in)" value={length} onChange={setLength} step={0.5} min={1} />
            <NumField label="Start angle (°)" value={startDeg} onChange={setStart} step={5} min={-180} max={270} />
            <NumField label="End angle (°)" value={endDeg} onChange={setEnd} step={5} min={-180} max={270} />
          </div>
          <h3>Motors</h3>
          <MotorFields motorId={motorId} numMotors={numMotors} onMotor={setMotor} onCount={setNumMotors} />
          <div className="field-row">
            <NumField label="Total gear ratio" value={ratio} onChange={setRatio} step={1} min={1} />
            <NumField label="Stator current limit per motor (A)" value={limit} onChange={setLimit} step={5} min={5} />
          </div>
          <div className="field-row">
            <NumField label="Efficiency (%)" value={effPct} onChange={setEffPct} step={1} min={20} max={100} />
            <NumField label="Voltage (V)" value={volts} onChange={setVolts} step={0.5} min={6} max={12} />
          </div>
          <h3>Counterbalance</h3>
          <div className="field">
            <label>Type</label>
            <select value={cbKind} onChange={(e) => setCbKind(e.target.value === "gas" ? "gas" : e.target.value === "torque" ? "torque" : "none")}>
              <option value="none">None</option>
              <option value="torque">Steady helping torque (spring on a drum or cam)</option>
              <option value="gas">Gas spring (frame to arm)</option>
            </select>
          </div>
          {cbKind === "torque" && <NumField label="Helping torque (lbf·in)" value={cbLbIn} onChange={setCbLbIn} step={10} min={0} />}
          {cbKind === "gas" && (
            <>
              <div className="field-row">
                <NumField label="Gas spring force (lb)" value={gasLb} onChange={setGasLb} step={5} min={0} />
                <NumField label="Frame end, forward of pivot (in)" value={anchorX} onChange={setAnchorX} step={0.5} />
                <NumField label="Frame end, above pivot (in)" value={anchorY} onChange={setAnchorY} step={0.5} />
              </div>
              <div className="field-row">
                <NumField label="Arm end, along the arm (in)" value={attach} onChange={setAttach} step={0.5} />
                <NumField label="Arm end, above the arm (in)" value={offset} onChange={setOffset} step={0.5} />
              </div>
              <p className="calc-hint">Push-type gas spring with the same force over its stroke. Check the real stroke and closed length fit your two points.</p>
            </>
          )}
        </div>

        <div className="card">
          <h3>Result (estimate)</h3>
          <Warnings list={r.warnings} ok="Moves with at least 2× to spare and holds under 20 A." />
          <div className="calc-stats">
            <Stat label={`${startDeg}° to ${endDeg}°`} value={secs(r.forward.reaches, r.forward.timeS)} tone="accent" />
            <Stat label={`${endDeg}° to ${startDeg}°`} value={secs(r.back.reaches, r.back.timeS)} />
            <Stat label="With the code profile below" value={r.forward.trapezoid ? `${r.forward.trapezoid.timeS.toFixed(2)} s` : "n/a"} sub="80 % of what is available" />
            <Stat label="Holding current, worst angle" value={`${r.holdCurrentA.toFixed(1)} A`} tone={r.holdCurrentA > 20 ? "warn" : "good"} sub={`at ${r.worst.angleDeg.toFixed(0)}°, per motor`} />
            <Stat label="Worst torque to hold" value={`${lbIn(Math.abs(r.worst.netNm)).toFixed(0)} lbf·in`} sub={`${Math.abs(r.worst.netNm).toFixed(1)} N·m`} />
            <Stat label="Stall margin" value={r.safetyMargin === null ? "balanced" : `${r.safetyMargin.toFixed(1)}×`} tone={r.safetyMargin !== null && r.safetyMargin < 2 ? "warn" : "good"} sub={`motors give ${lbIn(r.maxTorqueNm).toFixed(0)} lbf·in`} />
            <Stat label="Top speed" value={`${r.maxSpeedDegPerSec.toFixed(0)}°/s`} />
            <Stat label="Tip speed" value={`${r.tipSpeedFtPerSec.toFixed(1)} ft/s`} tone={r.tipSpeedFtPerSec > 15 ? "bad" : r.tipSpeedFtPerSec > 8 ? "warn" : undefined} sub={`${r.energyJ.toFixed(0)} J in the moving arm`} />
          </div>
          <ArmDrawing masses={masses} length={length} startDeg={startDeg} endDeg={endDeg} />
        </div>
      </div>

      <h2>Torque through the swing</h2>
      <div className="card">
        <XYChart
          series={[
            { label: "Gravity", color: "var(--series-1)", points: r.samples.map((s) => ({ x: s.angleDeg, y: lbIn(s.gravityNm) })) },
            ...(cbKind === "none"
              ? []
              : [
                  { label: "Counterbalance", color: "var(--series-3)", dashed: true, points: r.samples.map((s) => ({ x: s.angleDeg, y: lbIn(s.helpNm) })) },
                  { label: "Left for the motor", color: "var(--series-2)", points: r.samples.map((s) => ({ x: s.angleDeg, y: lbIn(s.netNm) })) },
                ]),
          ]}
          xLabel="Angle (°)"
          yLabel="torque (lbf·in)"
        />
      </div>

      <h2>Code starting values</h2>
      <div className="card">
        <p className="muted">
          Starting points only; measure kS and tune on the real arm. These kG values are without the counterbalance: the holding voltage with it, at the worst angle, is {r.holdVoltage.toFixed(2)} V.
        </p>
        <div className="calc-stats">
          <Stat label="kG (arm level)" value={`${ff.kG.toFixed(3)} V`} />
          <Stat label="kV (radians)" value={`${ff.kV.toFixed(3)} V·s/rad`} />
          <Stat label="kA (radians)" value={`${ff.kA.toFixed(4)} V·s²/rad`} />
          <Stat label="kV (arm rotations)" value={`${ff.kVRot.toFixed(2)} V`} />
          <Stat label="kA (arm rotations)" value={`${ff.kARot.toFixed(3)} V`} />
        </div>
        {r.forward.trapezoid && (
          <p>
            Profile: cruise <strong>{((r.forward.trapezoid.cruiseVelocity * 180) / Math.PI).toFixed(0)}°/s</strong>, acceleration <strong>{((r.forward.trapezoid.acceleration * 180) / Math.PI).toFixed(0)}°/s²</strong>.
          </p>
        )}
      </div>

      <h2>Which ratio is fastest?</h2>
      <div className="card">
        <XYChart series={[{ label: "Slower direction", color: "var(--series-1)", points: sweep.points.map((p) => ({ x: p.ratio, y: p.timeS })) }]} marks={marks} xLabel="Gear ratio" yLabel="seconds (slower direction)" logX />
        <p className="muted">
          Ratios without 1.5× stall margin are left blank. The fastest ratio often gives a violent arm: check the tip speed after picking it.
        </p>
        {sweep.best && <button onClick={() => setRatio(sweep.best!.ratio)}>Use {sweep.best.ratio}:1</button>}
      </div>

      <HowWorked>
        <pre>{`gravity torque(angle) = g × cos(angle) × Σ (mass × distance from pivot)
inertia               = Σ mass × (distance² + length²/12)                    = ${r.inertiaKgM2.toFixed(3)} kg·m²
motor torque to hold  = (gravity − counterbalance) ÷ (ratio × motors × efficiency)
holding current       = that ÷ Kt                                            = ${r.holdCurrentA.toFixed(1)} A
stall margin          = torque at the current limit ÷ worst torque to hold
kG = level-arm holding current × winding resistance                          = ${ff.kG.toFixed(3)} V
kV = ratio ÷ motor speed per volt                                            = ${ff.kV.toFixed(3)} V per rad/s
tip speed             = top angular speed × arm length                       = ${r.tipSpeedFtPerSec.toFixed(1)} ft/s
energy                = ½ × inertia × speed²                                 = ${r.energyJ.toFixed(1)} J`}</pre>
        <Assumptions>
          <li>{MOTOR_SOURCE}</li>
          <li>Gear and belt losses slow the lift and help the braking. Motor rotor inertia, backlash and arm flex are ignored.</li>
          <li>Each part's centre sits on the arm line. A part held well off the line shifts where gravity torque is largest.</li>
          <li>The tip-speed warnings (above 8 and 15 ft/s) are this site's shop caution, not a published limit. Any moving arm can hurt someone.</li>
        </Assumptions>
      </HowWorked>
    </div>
  );
}

function ArmDrawing({ masses, length, startDeg, endDeg }: { masses: ArmMass[]; length: number; startDeg: number; endDeg: number }) {
  const R = Math.max(length, ...masses.map((m) => Math.abs(m.distIn)), 1);
  const s = 130 / R;
  const pt = (deg: number, d: number) => ({ x: 160 + d * s * Math.cos((deg * Math.PI) / 180), y: 150 - d * s * Math.sin((deg * Math.PI) / 180) });
  const arc = Array.from({ length: 61 }, (_, i) => pt(startDeg + ((endDeg - startDeg) * i) / 60, length));
  const s0 = pt(startDeg, length);
  const s1 = pt(endDeg, length);
  return (
    <svg className="calc-draw" viewBox="0 0 320 300" role="img" aria-label="Arm at the start and end of its swing">
      <line x1={20} x2={300} y1={150} y2={150} stroke="var(--gridline)" strokeDasharray="4 4" />
      <path d={arc.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ")} fill="none" stroke="var(--text-muted)" strokeDasharray="3 3" />
      <line x1={160} y1={150} x2={s0.x} y2={s0.y} stroke="var(--text-muted)" strokeWidth={5} strokeLinecap="round" />
      <line x1={160} y1={150} x2={s1.x} y2={s1.y} stroke="var(--series-1)" strokeWidth={5} strokeLinecap="round" />
      {masses.map((m, i) => {
        const p = pt(endDeg, m.distIn);
        return <circle key={i} cx={p.x} cy={p.y} r={Math.min(12, 3 + Math.sqrt(Math.max(0, m.weightLb)) * 2)} fill="var(--series-2)" />;
      })}
      <circle cx={160} cy={150} r={5} fill="var(--text-primary)" />
      <text x={s0.x} y={s0.y + 16} textAnchor="middle">start</text>
      <text x={s1.x} y={s1.y - 8} textAnchor="middle">end</text>
    </svg>
  );
}
