import { useMemo } from "react";
import { MOTOR_SPECS, bestRatioForJob, getMotor, motorCurve, motorSummary, type CurvePoint } from "@frckickoff/shared";
import { useSetupField } from "../features/sim/setup/SetupScope";
import { Assumptions, Notice, NumField } from "../features/sim/calcs/parts";
import { CalcShell, HowWorked, MOTOR_SOURCE } from "../features/calc/CalcShell";
import { XYChart, type Mark } from "../features/calc/XYChart";
import { DataTable } from "../features/power-labs/DataTable";
import { JOB_PICKS, MOTOR_EXTRA } from "../features/power-labs/motor-data";
import "../features/power-labs/power-labs.css";

export function MotorsPage() {
  return (
    <CalcShell tool="motorcompare" title="Motors" lede="Put up to four motors side by side under the same voltage and current limit, then see which one does your job with the least heat.">
      <Motors />
    </CalcShell>
  );
}

const COLORS = ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)"];
const NM_TO_LBIN = 1 / 0.112985;
const DEFAULT_PICKS = ["kraken-x60", "kraken-x44", "neo-vortex", "minion"];

function Motors() {
  const [picks, setPicks] = useSetupField<string[]>("motors", DEFAULT_PICKS);
  const [volts, setVolts] = useSetupField("volts", 12);
  const [limit, setLimit] = useSetupField("limitA", 40);
  const [current, setCurrent] = useSetupField("currentKind", "stator");
  const [loadLbIn, setLoad] = useSetupField("loadLbIn", 200);
  const [loadRpm, setRpm] = useSetupField("loadRpm", 100);
  const [count, setCount] = useSetupField("numMotors", 1);
  const [effPct, setEff] = useSetupField("effPct", 85);

  const slots = [0, 1, 2, 3].map((i) => (MOTOR_SPECS.some((m) => m.id === picks[i]) ? picks[i]! : ""));
  // the slot number is the label on the charts, so it stays with its motor when another slot is emptied
  const chosen = slots.map((id, slot) => ({ id, slot })).filter((c) => c.id !== "");
  const okLimits = volts > 0 && limit > 0;
  const key = JSON.stringify([slots, volts, limit]);
  const data = useMemo(() => {
    const summaries = chosen.map((c) => ({ ...c, spec: getMotor(c.id), s: motorSummary(c.id, volts, limit) }));
    const maxRpm = Math.max(1000, ...summaries.map((x) => x.s.freeRpm));
    return { summaries, curves: summaries.map((x) => motorCurve(x.id, volts, limit, maxRpm)), maxRpm };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const chart = (pick: (p: CurvePoint) => number) => {
    const series = data.summaries.map((m, i) => ({
      label: `${m.slot + 1}. ${m.spec.label}`,
      color: COLORS[m.slot]!,
      dashed: m.slot % 2 === 1,
      points: data.curves[i]!.map((p, k) => ({ x: (data.maxRpm * k) / (data.curves[i]!.length - 1), y: p ? pick(p) : null })),
    }));
    // a number on each line, so colour is not the only way to tell them apart
    const marks: Mark[] = series.flatMap((s, i) => {
      const slot = data.summaries[i]!.slot;
      const valid = s.points.filter((p): p is { x: number; y: number } => p.y !== null);
      const at = valid[Math.floor((valid.length - 1) * (0.2 + slot * 0.18))];
      return at ? [{ x: at.x, y: at.y, label: String(slot + 1), color: s.color }] : [];
    });
    return { series, marks };
  };

  const jobs = data.summaries.map((m) => ({
    ...m,
    job: okLimits ? bestRatioForJob({ motorId: m.id, numMotors: count, loadNm: loadLbIn / NM_TO_LBIN, loadRpm, efficiency: Math.min(1, effPct / 100), volts, limitA: limit }) : null,
  }));
  const coolest = jobs.filter((j) => j.job && j.job.margin >= 1).sort((a, b) => a.job!.heatW - b.job!.heatW)[0];

  const rows: [string, (m: (typeof data.summaries)[number]) => string][] = [
    ["Free speed", (m) => `${m.s.freeRpm.toFixed(0)} rpm`],
    ["Torque at the limit", (m) => `${m.s.torqueAtLimitNm.toFixed(2)} N·m (${(m.s.torqueAtLimitNm * NM_TO_LBIN).toFixed(1)} lbf·in)`],
    ["Full torque holds up to", (m) => `${m.s.kneeRpm.toFixed(0)} rpm`],
    ["Peak power at this limit", (m) => `${m.s.peakPowerW.toFixed(0)} W`],
    ["Speed at peak power", (m) => `${m.s.peakPowerRpm.toFixed(0)} rpm`],
    ["Peak efficiency", (m) => `${(m.s.peakEfficiency * 100).toFixed(0)} %`],
    ["Heat while at the limit", (m) => `${m.s.heatAtLimitW.toFixed(0)} W`],
    ["Weight", (m) => (MOTOR_EXTRA[m.id]?.weightLb ? `${MOTOR_EXTRA[m.id]!.weightLb} lb` : "not listed")],
    ["2027 (FIRST preview, not final)", (m) => MOTOR_EXTRA[m.id]?.preview ?? "no change announced"],
  ];

  return (
    <div>
      <div className="two-col">
        <div className="card">
          <h3>Motors and limits</h3>
          <div className="field-row">
            {slots.map((id, i) => (
              <div className="field" key={i}>
                <label htmlFor={`pl-motor-${i}`}>Motor {i + 1}</label>
                <select id={`pl-motor-${i}`} value={id} onChange={(e) => setPicks(slots.map((x, j) => (j === i ? e.target.value : x)))}>
                  <option value="">none</option>
                  {MOTOR_SPECS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
          <div className="field-row">
            <NumField label="Voltage at the motor (V)" value={volts} onChange={setVolts} step={0.5} min={6} max={12.8} />
            <NumField label="Stator current limit (A)" value={limit} onChange={setLimit} step={5} min={5} />
          </div>
          <Notice tone="info">FOC versions need a Phoenix Pro licence, and give no extra power at a 40 A supply limit.</Notice>
        </div>
        <div className="card">
          <h3>Side by side (estimate)</h3>
          {data.summaries.length === 0 ? (
            <p className="muted">Pick at least one motor.</p>
          ) : (
            <div className="pl-wrap">
              <table className="pl-table pl-compare">
                <thead>
                  <tr>
                    <th />
                    {data.summaries.map((m) => (
                      <th key={m.slot}>
                        {m.slot + 1}. {m.spec.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map(([label, fn]) => (
                    <tr key={label}>
                      <th scope="row">{label}</th>
                      {data.summaries.map((m) => (
                        <td key={m.slot}>{fn(m)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <h2>Curves at this voltage and limit</h2>
      <div className="pl-charts">
        <div className="card">
          <h3>Torque</h3>
          <XYChart {...chart((p) => p.torqueNm)} xLabel="Motor speed (rpm)" yLabel="torque (N·m)" />
        </div>
        <div className="card">
          <h3>Output power</h3>
          <XYChart {...chart((p) => p.powerW)} xLabel="Motor speed (rpm)" yLabel="power (W)" />
        </div>
        <div className="card">
          <h3>Current</h3>
          <select aria-label="Which current to plot" value={current} onChange={(e) => setCurrent(e.target.value)}>
            <option value="stator">Stator (in the motor: torque and heat)</option>
            <option value="supply">Supply (from the battery)</option>
          </select>
          <XYChart {...chart((p) => (current === "supply" ? p.supplyA : p.statorA))} xLabel="Motor speed (rpm)" yLabel="current (A)" />
        </div>
        <div className="card">
          <h3>Efficiency</h3>
          <XYChart {...chart((p) => p.efficiency * 100)} xLabel="Motor speed (rpm)" yLabel="efficiency (%)" />
        </div>
      </div>

      <h2>Give them a job</h2>
      <div className="card">
        <p>Say what the mechanism needs at its own shaft. For each motor this finds the single gear ratio that leaves the most torque to spare.</p>
        <div className="field-row">
          <NumField label="Load torque at the mechanism (lbf·in)" value={loadLbIn} onChange={setLoad} step={10} min={0} />
          <NumField label="Speed it must hold (rpm)" value={loadRpm} onChange={setRpm} step={10} min={0} />
          <NumField label="Motors on the mechanism" value={count} onChange={(v) => setCount(Math.min(8, Math.max(1, Math.round(v))))} step={1} min={1} max={8} />
          <NumField label="Efficiency (%)" value={effPct} onChange={setEff} step={1} min={20} max={100} />
        </div>
        <p className="muted">
          That is {((loadLbIn / NM_TO_LBIN) * (loadRpm * Math.PI) / 30).toFixed(0)} W of work at the mechanism.
          {coolest && ` Least heat here: ${coolest.spec.label}.`}
        </p>
        <DataTable
          head={["Motor", "Best ratio", "Motor speed", "Current per motor", "Heat per motor", "Margin", "Verdict"]}
          rows={jobs.map((j) => {
            const x = j.job;
            const name = `${j.slot + 1}. ${j.spec.label}`;
            if (!x) return [name, "n/a", "n/a", "n/a", "n/a", "n/a", "Enter a load and speed above zero."];
            const verdict =
              x.margin < 1 ? "Cannot do it: add a motor, raise the limit or ask for less." : x.margin < 1.5 ? "Works, little to spare." : x.statorA > 40 ? "Works, but hot if it runs for long." : "Works with room to spare.";
            return [
              name,
              `${x.ratio.toFixed(1)}:1`,
              `${x.motorRpm.toFixed(0)} rpm (${(x.freeFraction * 100).toFixed(0)} % of free)`,
              `${x.statorA.toFixed(0)} A stator, ${x.supplyA.toFixed(0)} A supply`,
              `${x.heatW.toFixed(0)} W`,
              `${x.margin.toFixed(1)}×`,
              verdict,
            ];
          })}
        />
        <p className="muted">This is the most headroom, not the only good ratio. A faster mechanism wants a lower ratio; holding still wants a higher one or a spring.</p>
      </div>

      <h2>Which motor for which job</h2>
      <div className="card">
        <DataTable head={["Job", "Common choice", "Why and limits", "Knowledge base"]} rows={JOB_PICKS} />
        <p className="muted">These are worked examples and habits, not rules. Check the load for your own mechanism.</p>
      </div>

      <h2>How far to trust these numbers</h2>
      <div className="card">
        <ul>
          <li>Stall torque and stall current are lines extended from tests that stop near 65 A. Nobody has measured a Kraken X60 at 300 A. The range robots use (0 to 120 A) is fine.</li>
          <li>The motor table here mixes sources. The NEO, NEO 2.0, NEO Vortex and NEO 550 rows are REV's own figures. CTRE's dyno measured much higher stall numbers for NEO and Vortex (4.2 and 5.96 N·m against REV's 2.6 and 3.6). Compare across brands with care.</li>
          <li>REV's "smart limit" amps are not the same unit as CTRE stator amps. Expect roughly 20 to 40 % more torque, and more heat, than this page shows for a REV limit.</li>
          <li>Two tests of the Falcon 500 disagree (4.69 against 5.34 N·m).</li>
          <li>No vendor publishes rotor inertia. No stall or heat test is published for the Kraken X60, X44, Minion or Vortex.</li>
          <li>For FIRST's 2027 rules, the previews say a maximum of 18 motors, and VEX BAG and Mini CIM leave the named motor list (still usable behind a 20 A breaker). FIRST says these rules are not final. Read the manual at kickoff.</li>
        </ul>
      </div>

      <HowWorked>
        <pre>{`R  = 12 V ÷ stall current        Kt = stall torque ÷ stall current
Kv = free speed ÷ (12 V − free current × R)
current    = smaller of (the limit) and ((voltage − speed ÷ Kv) ÷ R)
torque     = Kt × (current − free current)
power      = torque × speed          heat = current² × R
efficiency = power ÷ (current × volts across the motor)
job margin = torque at that speed × ratio × motors × efficiency ÷ load torque`}</pre>
        <Assumptions>
          <li>{MOTOR_SOURCE}</li>
          <li>Stator limit only. A supply limit, battery sag, wiring drop and heating are not modelled.</li>
          <li>Supply current assumes a lossless motor controller.</li>
          <li>Because free current is taken off the torque, a few figures sit slightly below the vendor's stall torque.</li>
        </Assumptions>
      </HowWorked>
    </div>
  );
}
