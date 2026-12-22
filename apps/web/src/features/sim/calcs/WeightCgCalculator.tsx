import { useMemo } from "react";
import { weightResult, type WeightRow } from "@frckickoff/shared";
import { useSetupField } from "../setup/SetupScope";
import { Assumptions, Notice, NumField, Stat } from "./parts";

const EXAMPLE_ROWS: WeightRow[] = [
  { id: "w1", name: "Frame + bumpers (example)", weightLb: 27, xIn: 0, yIn: 0, zIn: 4 },
  { id: "w2", name: "Drivetrain modules (example)", weightLb: 28, xIn: 0, yIn: 0, zIn: 3 },
  { id: "w3", name: "Battery (example)", weightLb: 13, xIn: -6, yIn: 0, zIn: 3 },
  { id: "w4", name: "Intake (example)", weightLb: 12, xIn: 16, yIn: 0, zIn: 8 },
  { id: "w5", name: "Shooter (example)", weightLb: 18, xIn: -4, yIn: 0, zIn: 20 },
  { id: "w6", name: "Elevator / climber (example)", weightLb: 15, xIn: -8, yIn: 0, zIn: 18 },
];

function newRow(): WeightRow {
  return { id: crypto.randomUUID(), name: "New part", weightLb: 5, xIn: 0, yIn: 0, zIn: 6 };
}

export function WeightCgCalculator() {
  const [rows, setRows] = useSetupField<WeightRow[]>("rows", EXAMPLE_ROWS);
  const [limitLb, setLimitLb] = useSetupField("limitLb", 115);
  const [wheelbaseIn, setWheelbaseIn] = useSetupField("wheelbaseIn", 22);
  const [trackIn, setTrackIn] = useSetupField("trackIn", 22);
  const [mu, setMu] = useSetupField("mu", 1.1);

  const res = useMemo(() => weightResult({ rows, limitLb, wheelbaseIn, trackIn, frictionCoeff: mu }), [rows, limitLb, wheelbaseIn, trackIn, mu]);
  const update = (id: string, patch: Partial<WeightRow>) => setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const num = (v: string, fallback: number) => (v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : fallback);
  const fmt = (n: number) => n.toFixed(1);

  return (
    <div className="calc-weight">
      <p className="lede">
        List every subsystem with its weight and where it sits on the robot. You get the total against your limit, where the centre of gravity (CG) is, and how far the robot can tilt or how hard it can accelerate before it tips.
        Measure positions from the middle of the frame footprint on the floor. The example rows are placeholders.
      </p>
      <div className="card">
        <p className="muted" style={{ fontSize: "0.82rem", marginTop: 0 }}>
          x: + is toward the front of the robot. y: + is toward the left. z: height above the floor. All positions in inches.
        </p>
        <div className="calc-table-wrap">
          <table className="calc-table stack stack4">
            <thead>
              <tr>
                <th>Subsystem</th>
                <th>Weight (lb)</th>
                <th>x (in)</th>
                <th>y (in)</th>
                <th>z (in)</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td data-label="Subsystem" className="no-label"><input type="text" maxLength={60} value={r.name} aria-label="Subsystem name" onChange={(e) => update(r.id, { name: e.target.value })} /></td>
                  <td data-label="Weight (lb)"><input type="number" min={0} step={0.1} value={r.weightLb} aria-label="Weight" onChange={(e) => update(r.id, { weightLb: Math.max(0, num(e.target.value, r.weightLb)) })} /></td>
                  <td data-label="x (in)"><input type="number" step={0.25} value={r.xIn} aria-label="x" onChange={(e) => update(r.id, { xIn: num(e.target.value, r.xIn) })} /></td>
                  <td data-label="y (in)"><input type="number" step={0.25} value={r.yIn} aria-label="y" onChange={(e) => update(r.id, { yIn: num(e.target.value, r.yIn) })} /></td>
                  <td data-label="z (in)"><input type="number" min={0} step={0.25} value={r.zIn} aria-label="z" onChange={(e) => update(r.id, { zIn: Math.max(0, num(e.target.value, r.zIn)) })} /></td>
                  <td className="no-label row-remove"><button className="danger" aria-label={`Remove ${r.name}`} onClick={() => setRows((prev) => prev.filter((x) => x.id !== r.id))}>×</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button onClick={() => setRows((prev) => [...prev, newRow()])} disabled={rows.length >= 60}>+ Add subsystem</button>
      </div>

      <div className="calc-two w-summary" style={{ marginTop: 16 }}>
        <div className="card">
          <h3>Limits and wheel spread</h3>
          <div className="field-row">
            <NumField label="Weight limit (lb)" value={limitLb} onChange={setLimitLb} step={0.5} min={1} hint="Type the limit from this year's manual. It is not built in." />
            <NumField label="Friction (μ)" value={mu} onChange={setMu} step={0.05} min={0.1} />
          </div>
          <div className="field-row">
            <NumField label="Wheelbase: front to back wheel contacts (in)" value={wheelbaseIn} onChange={setWheelbaseIn} step={0.5} min={4} />
            <NumField label="Track: side to side wheel contacts (in)" value={trackIn} onChange={setTrackIn} step={0.5} min={4} />
          </div>
        </div>
        <div className="card w-result">
          <h3>Result</h3>
          <Notice tone={res.overLimit ? "bad" : res.remainingLb < 3 ? "warn" : "good"}>
            {res.overLimit ? `${(-res.remainingLb).toFixed(1)} lb over the ${limitLb} lb limit.` : `${res.remainingLb.toFixed(1)} lb under the ${limitLb} lb limit.`}
          </Notice>
          <div className="calc-stats">
            <Stat label="Total weight" value={`${res.totalLb.toFixed(1)} lb`} tone="accent" />
            <Stat label="CG (x, y, z)" value={`${fmt(res.cgXIn)}, ${fmt(res.cgYIn)}, ${fmt(res.cgZIn)} in`} />
            <Stat label="Tips first toward" value={res.worst.direction} sub={`at ${res.worst.angleDeg.toFixed(0)}° of tilt`} tone={res.worst.angleDeg < 35 ? "bad" : res.worst.angleDeg < 45 ? "warn" : undefined} />
            <Stat label="Acceleration that tips it" value={`${res.tipAccelG.toFixed(2)} g`} />
          </div>
          {res.slidesBeforeTipping ? (
            <Notice tone="good">With μ = {mu} the wheels slip before it tips, so a hard stop slides rather than flips.</Notice>
          ) : (
            <Notice tone="bad">With μ = {mu} the wheels grip harder than the tipping limit ({res.tipAccelG.toFixed(2)} g). A hard stop or a bump can tip it. Lower the CG or widen the wheelbase.</Notice>
          )}
          <table style={{ fontSize: "0.82rem" }}>
            <tbody>
              {(["forward", "backward", "left", "right"] as const).map((d) => (
                <tr key={d}>
                  <td>Tips {d} at</td>
                  <td>{res.tipAngleDeg[d].toFixed(1)}°</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <h2>Where the weight sits</h2>
      <div className="calc-two">
        <CgView title="Side view (front to the right)" rows={rows} cgH={res.cgXIn} cgV={res.cgZIn} span={wheelbaseIn} hKey="xIn" vKey="zIn" vertical />
        <CgView title="Top view (front to the right)" rows={rows} cgH={res.cgXIn} cgV={res.cgYIn} span={wheelbaseIn} spanV={trackIn} hKey="xIn" vKey="yIn" />
      </div>
      <Assumptions>
        <li>CG = sum(weight × position) ÷ total weight, one axis at a time. Add every part: wires, fasteners, bumpers and the battery weigh more than you think.</li>
        <li>Tip angle about an edge = atan(horizontal distance from CG to that edge ÷ CG height). Edges are the outermost wheel contact points you entered.</li>
        <li>Tip acceleration = tan(tip angle) × g, a stiff-robot estimate that ignores suspension, flex, and extended mechanisms (raise them and recheck).</li>
        <li>Parts are points. Their own size and spread are not counted.</li>
      </Assumptions>
    </div>
  );
}

function CgView({
  title,
  rows,
  cgH,
  cgV,
  span,
  spanV,
  hKey,
  vKey,
  vertical,
}: {
  title: string;
  rows: WeightRow[];
  cgH: number;
  cgV: number;
  span: number;
  spanV?: number;
  hKey: "xIn";
  vKey: "yIn" | "zIn";
  vertical?: boolean;
}) {
  const W = 360;
  const H = vertical ? 260 : 260;
  const maxH = Math.max(span / 2, ...rows.map((r) => Math.abs(r[hKey])), Math.abs(cgH)) * 1.25 + 2;
  const vals = rows.map((r) => (vertical ? r[vKey] : Math.abs(r[vKey])));
  const maxV = vertical ? Math.max(...vals, cgV, 30) * 1.15 : Math.max((spanV ?? span) / 2, ...vals, Math.abs(cgV)) * 1.25 + 2;
  const scale = vertical ? Math.min((W - 30) / (2 * maxH), (H - 40) / maxV) : Math.min((W - 30) / (2 * maxH), (H - 30) / (2 * maxV));
  const cx = W / 2;
  const sx = (x: number) => cx + x * scale;
  const floorY = H - 24;
  const cyMid = H / 2;
  const sy = (v: number) => (vertical ? floorY - v * scale : cyMid - v * scale);
  const totalW = Math.max(1, rows.reduce((s, r) => s + r.weightLb, 0));
  return (
    <div>
      <h3>{title}</h3>
      <svg className="calc-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title}>
        {vertical ? (
          <>
            <line className="ax" x1={10} x2={W - 10} y1={floorY} y2={floorY} />
            <rect className="base" x={sx(-span / 2)} y={floorY - 3} width={span * scale} height={6} />
            <text x={sx(-span / 2)} y={floorY + 16} textAnchor="middle">back wheel</text>
            <text x={sx(span / 2)} y={floorY + 16} textAnchor="middle">front wheel</text>
          </>
        ) : (
          <>
            <rect className="base" x={sx(-span / 2)} y={sy((spanV ?? span) / 2)} width={span * scale} height={(spanV ?? span) * scale} />
            <line className="grid" x1={cx} x2={cx} y1={10} y2={H - 10} />
            <line className="grid" x1={10} x2={W - 10} y1={cyMid} y2={cyMid} />
          </>
        )}
        {rows.map((r) => (
          <circle key={r.id} className="mass" cx={sx(r[hKey])} cy={sy(r[vKey])} r={Math.max(3, Math.sqrt(r.weightLb / totalW) * 22)}>
            <title>{`${r.name}: ${r.weightLb} lb`}</title>
          </circle>
        ))}
        <circle className="cg" cx={sx(cgH)} cy={sy(cgV)} r={6} />
        <text x={sx(cgH) + 9} y={sy(cgV) - 8}>CG</text>
      </svg>
    </div>
  );
}
