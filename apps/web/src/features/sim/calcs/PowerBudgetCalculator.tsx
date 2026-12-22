import { useMemo } from "react";
import { MOTOR_SPECS, powerResult, type PowerRow } from "@frckickoff/shared";
import { useSetupField } from "../setup/SetupScope";
import { Assumptions, Notice, NumField, Stat } from "./parts";

const EXAMPLE_ROWS: PowerRow[] = [
  { id: "r1", name: "Drive (example)", motorId: "kraken-x60", count: 4, limitA: 60, loadPct: 50, dutyPct: 60, atPeak: true },
  { id: "r2", name: "Shooter (example)", motorId: "neo-vortex", count: 2, limitA: 40, loadPct: 60, dutyPct: 25, atPeak: true },
  { id: "r3", name: "Intake (example)", motorId: "neo-550", count: 1, limitA: 30, loadPct: 60, dutyPct: 35, atPeak: true },
  { id: "r4", name: "Elevator (example)", motorId: "neo", count: 2, limitA: 40, loadPct: 70, dutyPct: 15, atPeak: false },
];

function newRow(): PowerRow {
  return { id: crypto.randomUUID(), name: "New mechanism", motorId: "neo", count: 1, limitA: 40, loadPct: 100, dutyPct: 25, atPeak: true };
}

export function PowerBudgetCalculator() {
  const [rows, setRows] = useSetupField<PowerRow[]>("rows", EXAMPLE_ROWS);
  const [idleA, setIdleA] = useSetupField("idleA", 3);
  const [openV, setOpenV] = useSetupField("openV", 12.6);
  const [milliOhm, setMilliOhm] = useSetupField("milliOhm", 20);
  const [brownV, setBrownV] = useSetupField("brownV", 6.8);
  const [matchS, setMatchS] = useSetupField("matchS", 150);
  const [batteryAh, setBatteryAh] = useSetupField("batteryAh", 18);

  const res = useMemo(
    () => powerResult({ rows, idleA, batteryOpenVolts: openV, circuitOhms: Math.max(0.0001, milliOhm / 1000), brownoutVolts: brownV, matchSeconds: matchS, batteryAh }),
    [rows, idleA, openV, milliOhm, brownV, matchS, batteryAh],
  );
  const update = (id: string, patch: Partial<PowerRow>) => setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const num = (v: string, fallback: number) => (v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : fallback);
  const pctUsed = Math.min(100, res.matchPctOfBattery);

  return (
    <div>
      <p className="lede">
        Add up what every mechanism draws, see how far the battery voltage sags, whether the robot browns out, and how much of a battery one match uses.
        The example rows are placeholders: replace them with your own mechanisms.
      </p>
      <div className="card">
        <div className="calc-table-wrap">
          <table className="calc-table stack">
            <thead>
              <tr>
                <th>Mechanism</th>
                <th>Motor</th>
                <th>Count</th>
                <th>Limit (A each)</th>
                <th>Load when running (%)</th>
                <th>Running (% of match)</th>
                <th>In worst case</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const rr = res.rows[i];
                return (
                  <tr key={r.id}>
                    <td data-label="Mechanism" className="no-label">
                      <input type="text" maxLength={60} value={r.name} aria-label="Mechanism name" onChange={(e) => update(r.id, { name: e.target.value })} />
                      {rr?.limitAboveStall && <div className="calc-hint" style={{ color: "var(--status-warning)" }}>Limit is above this motor's stall current.</div>}
                    </td>
                    <td data-label="Motor" className="span-2">
                      <select value={r.motorId} aria-label="Motor" onChange={(e) => update(r.id, { motorId: e.target.value })}>
                        {MOTOR_SPECS.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td data-label="Motors"><input type="number" min={1} max={20} value={r.count} aria-label="Motor count" onChange={(e) => update(r.id, { count: Math.max(1, num(e.target.value, r.count)) })} /></td>
                    <td data-label="Current limit (A each)"><input type="number" min={1} value={r.limitA} aria-label="Current limit" onChange={(e) => update(r.id, { limitA: Math.max(1, num(e.target.value, r.limitA)) })} /></td>
                    <td data-label="Load when running (%)"><input type="number" min={0} max={100} value={r.loadPct} aria-label="Load percent" onChange={(e) => update(r.id, { loadPct: Math.min(100, Math.max(0, num(e.target.value, r.loadPct))) })} /></td>
                    <td data-label="Running (% of match)"><input type="number" min={0} max={100} value={r.dutyPct} aria-label="Percent of match running" onChange={(e) => update(r.id, { dutyPct: Math.min(100, Math.max(0, num(e.target.value, r.dutyPct))) })} /></td>
                    <td data-label="In worst case"><input type="checkbox" checked={r.atPeak} aria-label="Counts in worst case" onChange={(e) => update(r.id, { atPeak: e.target.checked })} style={{ width: "auto" }} /></td>
                    <td className="span-2 no-label"><button className="danger" aria-label={`Remove ${r.name}`} onClick={() => setRows((prev) => prev.filter((x) => x.id !== r.id))}>×</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <button onClick={() => setRows((prev) => [...prev, newRow()])} disabled={rows.length >= 40}>+ Add mechanism</button>
      </div>

      <div className="calc-two" style={{ marginTop: 16 }}>
        <div className="card">
          <h3>Battery and limits</h3>
          <div className="field-row">
            <NumField label="Always-on draw (A)" value={idleA} onChange={setIdleA} step={0.5} min={0} hint="roboRIO, radio, sensors, controllers. Measure yours." />
            <NumField label="Battery voltage, no load (V)" value={openV} onChange={setOpenV} step={0.1} min={9} max={14} />
          </div>
          <div className="field-row">
            <NumField label="Battery + wiring resistance (mΩ)" value={milliOhm} onChange={setMilliOhm} step={1} min={1} hint="Internal resistance of the battery plus cables and the main breaker. Use your battery tester's number if you have one." />
            <NumField label="Brownout voltage (V)" value={brownV} onChange={setBrownV} step={0.1} min={4} max={11} hint="Set it to the brownout level of your controller (see the WPILib docs for your roboRIO)." />
          </div>
          <div className="field-row">
            <NumField label="Match length (s)" value={matchS} onChange={setMatchS} step={5} min={1} />
            <NumField label="Battery capacity (Ah)" value={batteryAh} onChange={setBatteryAh} step={0.5} min={1} hint="A typical FRC battery is 18 Ah." />
          </div>
        </div>
        <div className="card">
          <h3>Result</h3>
          <Notice tone={res.status === "ok" ? "good" : res.status === "caution" ? "warn" : "bad"}>
            {res.status === "brownout"
              ? `Brownout risk: with every ticked mechanism at its limit the battery sags to ${res.voltsAtPeak.toFixed(1)} V, under ${brownV} V. Lower current limits, or stop mechanisms running at the same time.`
              : res.status === "caution"
                ? `Close to brownout: worst case sags to ${res.voltsAtPeak.toFixed(1)} V, within 1 V of ${brownV} V.`
                : `Worst case sags to ${res.voltsAtPeak.toFixed(1)} V. Above the ${brownV} V brownout level.`}
          </Notice>
          <div className="calc-stats">
            <Stat label="Average draw" value={`${res.averageA.toFixed(0)} A`} sub={`${res.voltsAtAverage.toFixed(1)} V at the battery`} tone="accent" />
            <Stat label="Worst-case peak" value={`${res.peakA.toFixed(0)} A`} sub={`${res.voltsAtPeak.toFixed(1)} V at the battery`} tone={res.status === "ok" ? undefined : res.status === "caution" ? "warn" : "bad"} />
            <Stat label="Used in one match" value={`${res.matchAh.toFixed(2)} Ah`} sub={`${res.matchWh.toFixed(0)} Wh`} />
            <Stat label={`Share of ${batteryAh} Ah battery`} value={`${res.matchPctOfBattery.toFixed(0)}%`} />
            <Stat label="Current that reaches brownout" value={`${res.brownoutCurrentA.toFixed(0)} A`} sub="total draw" />
          </div>
          <div className="calc-meter" aria-hidden="true"><div className={pctUsed > 80 ? "bad" : pctUsed > 60 ? "warn" : ""} style={{ width: `${pctUsed}%` }} /></div>
          {res.matchPctOfBattery > 60 && <Notice tone="warn">One match uses a large share of the battery. A tired battery has higher resistance and sags more.</Notice>}
        </div>
      </div>
      <Assumptions>
        <li>Each mechanism draws (count × current limit × load %) while it runs. This is a worst-case style estimate: real motors often draw less than their limit.</li>
        <li>Average draw = always-on draw + each mechanism's running current × its share of the match.</li>
        <li>Worst-case peak = always-on draw + every ticked mechanism running at once. Unticked ones are left out of the peak.</li>
        <li>Battery voltage = no-load voltage − total current × (battery + wiring resistance). The resistance you type is an assumption; a worn battery is higher.</li>
        <li>The match uses average current × time, over a {batteryAh} Ah battery. It ignores that real capacity falls at high current.</li>
        <li>Stator current is treated as battery current. Brushless controllers actually draw less from the battery than the motor current at low speed, so this is on the safe side.</li>
      </Assumptions>
    </div>
  );
}
