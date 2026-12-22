import { useEffect, useRef, useState } from "react";
import { MIN_BIN_SHOTS, fitSlipFactor, shotWindows, type FitContext, type ShotLog, type WindowBin } from "@frckickoff/shared";
import { Num } from "../intake-lab/Num";
import { Notice, NumField } from "../sim/calcs/parts";
import { MAX_NOTE, MAX_SHOTS, shotsCsv } from "./shots";

export function TestLog({
  shots,
  onChange,
  pieceSizeIn,
  current,
  fit,
  slip,
  onUseSlip,
}: {
  shots: ShotLog[];
  onChange: (next: ShotLog[]) => void;
  pieceSizeIn: number;
  current: { gapIn: number; rpm: number; distFt: number; angleDeg: number };
  fit: FitContext;
  slip: number;
  onUseSlip: (v: number) => void;
}) {
  const [gapIn, setGap] = useState(current.gapIn);
  const [rpm, setRpm] = useState(current.rpm);
  const [distFt, setDist] = useState(current.distFt);
  const [angleDeg, setAngle] = useState(current.angleDeg);
  const [measured, setMeasured] = useState(0);
  const [notes, setNotes] = useState("");
  const [distFilter, setDistFilter] = useState<number | null>(null);

  const add = (scored: boolean) => {
    onChange([...shots, { gapIn, rpm, distFt, angleDeg, scored, measuredFps: measured, notes: notes.trim() }]);
    setNotes("");
    setMeasured(0);
  };

  const distances = [...new Set(shots.map((s) => Math.round(s.distFt)))].sort((a, b) => a - b);
  const filter = distFilter !== null && distances.includes(distFilter) ? distFilter : null;
  const shown = filter === null ? shots : shots.filter((s) => Math.round(s.distFt) === filter);
  const windows = shotWindows(shown, pieceSizeIn);
  const slipFit = fitSlipFactor(shots, fit);
  const pct = (g: number) => ((pieceSizeIn - g) / pieceSizeIn) * 100;

  const download = () => {
    const url = URL.createObjectURL(new Blob([shotsCsv(shots, pieceSizeIn)], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "shooter-test-log.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <h2>Test log</h2>
      <div className="card">
        <p className="muted">
          Enter each real prototype shot. The log is part of the setup: press <strong>Save as new</strong> or <strong>Save changes</strong> at the top so the rest of the team
          sees it. Until then it is kept only in this browser.
        </p>
        <div className="field-row">
          <NumField label="Gap (in)" value={gapIn} onChange={setGap} step={0.05} min={0} hint={`${pct(gapIn).toFixed(0)} % compression`} />
          <NumField label="Wheel RPM" value={rpm} onChange={setRpm} step={100} min={0} />
          <NumField label="Distance (ft)" value={distFt} onChange={setDist} step={0.5} min={0} />
          <NumField label="Launch angle (°)" value={angleDeg} onChange={setAngle} step={1} min={0} max={89} />
          <NumField label="Measured speed (ft/s)" value={measured} onChange={setMeasured} step={0.5} min={0} hint="Optional, from slow-motion video. 0 = not measured." />
        </div>
        <div className="field">
          <label htmlFor="shot-notes">Notes</label>
          <input id="shot-notes" type="text" maxLength={MAX_NOTE} value={notes} placeholder="e.g. new ball, hit the rim" onChange={(e) => setNotes(e.target.value)} />
        </div>
        <div className="calc-linkrow">
          <button className="primary" disabled={shots.length >= MAX_SHOTS} onClick={() => add(true)}>
            Add: scored
          </button>
          <button disabled={shots.length >= MAX_SHOTS} onClick={() => add(false)}>
            Add: missed
          </button>
          <button disabled={shots.length === 0} onClick={download}>
            Download CSV
          </button>
        </div>
        {shots.length >= MAX_SHOTS && <Notice tone="warn">The log is full ({MAX_SHOTS} shots). Duplicate the setup and start a fresh log.</Notice>}
      </div>

      {shots.length > 0 && (
        <>
          <div className="card">
            <div className="field" style={{ maxWidth: 260 }}>
              <label>Show shots from</label>
              <select value={filter ?? ""} onChange={(e) => setDistFilter(e.target.value === "" ? null : Number(e.target.value))}>
                <option value="">All distances</option>
                {distances.map((d) => (
                  <option key={d} value={d}>
                    About {d} ft
                  </option>
                ))}
              </select>
            </div>
            <ShotPlot shots={shown} pieceSizeIn={pieceSizeIn} best={windows[0] ?? null} />
          </div>

          <div className="two-col">
            <div className="card">
              <h3>Best window so far</h3>
              {windows.length === 0 ? (
                <p className="muted">
                  Not enough data yet: at least {MIN_BIN_SHOTS} shots with nearly the same compression and RPM. Shoot the same setting several times.
                </p>
              ) : (
                <>
                  <Notice tone={windows[0]!.scored / windows[0]!.shots >= 0.7 ? "good" : "warn"}>
                    {windows[0]!.pctLo} to {windows[0]!.pctHi} % compression at {windows[0]!.rpmLo} to {windows[0]!.rpmHi} RPM: {windows[0]!.scored} of {windows[0]!.shots} scored.
                  </Notice>
                  <div className="calc-table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Compression</th>
                          <th>RPM</th>
                          <th>Scored</th>
                        </tr>
                      </thead>
                      <tbody>
                        {windows.slice(0, 6).map((w) => (
                          <tr key={`${w.pctLo}-${w.rpmLo}`}>
                            <td>
                              {w.pctLo} to {w.pctHi} %
                            </td>
                            <td>
                              {w.rpmLo} to {w.rpmHi}
                            </td>
                            <td>
                              {w.scored}/{w.shots}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="muted">Ranked with small groups marked down, so 9 of 10 beats 3 of 3. {filter === null && distances.length > 1 ? "Different distances need different RPM: pick one distance above for a fair comparison." : ""}</p>
                </>
              )}
            </div>
            <div className="card">
              <h3>Calibrate the exit-speed factor</h3>
              {slipFit === null ? (
                <p className="muted">
                  Needs at least 3 usable shots: ones with a measured speed, or ones that scored (the tool works out the speed that reaches the target at that angle and distance;
                  check the release and target heights above).
                </p>
              ) : (
                <>
                  <p>
                    Your shots fit a factor of <strong>{slipFit.factor.toFixed(2)}</strong> (most between {slipFit.low.toFixed(2)} and {slipFit.high.toFixed(2)}), from {slipFit.used} shots,{" "}
                    {slipFit.fromVideo} of them measured on video. The page is using {slip.toFixed(2)}.
                  </p>
                  {slipFit.high - slipFit.low > 0.12 && <Notice tone="warn">The shots disagree a lot. Check the angle and distances, or measure speed on video.</Notice>}
                  <button onClick={() => onUseSlip(Number(slipFit.factor.toFixed(3)))}>Use {slipFit.factor.toFixed(2)}</button>
                  <p className="muted">Scored-shot estimates ignore air drag and assume the shot went through the middle of the target, so treat the factor as rough.</p>
                </>
              )}
            </div>
          </div>

          <div className="card calc-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Gap</th>
                  <th>Comp.</th>
                  <th>RPM</th>
                  <th>ft</th>
                  <th>Angle</th>
                  <th>Result</th>
                  <th>Notes</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {shots
                  .map((s, i) => ({ s, i }))
                  .reverse()
                  .map(({ s, i }) => (
                    <tr key={i}>
                      <td>{i + 1}</td>
                      <td>
                        <Num value={s.gapIn} onChange={(v) => onChange(shots.map((x, j) => (j === i ? { ...x, gapIn: v } : x)))} step={0.05} width="72px" />
                      </td>
                      <td>{pct(s.gapIn).toFixed(0)} %</td>
                      <td>{s.rpm}</td>
                      <td>{s.distFt}</td>
                      <td>{s.angleDeg}°</td>
                      <td>
                        <button onClick={() => onChange(shots.map((x, j) => (j === i ? { ...x, scored: !x.scored } : x)))} title="Tap to change">
                          {s.scored ? "✔ scored" : "✘ missed"}
                        </button>
                      </td>
                      <td>{s.notes}</td>
                      <td>
                        <button aria-label={`Delete shot ${i + 1}`} onClick={() => { if (window.confirm(`Delete shot ${i + 1} from the log?`)) onChange(shots.filter((_, j) => j !== i)); }}>
                          ✕
                        </button>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}

/** Compression against wheel speed: filled dot = scored, cross = missed. */
function ShotPlot({ shots, pieceSizeIn, best }: { shots: ShotLog[]; pieceSizeIn: number; best: WindowBin | null }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => setWidth(Math.max(240, entries[0]?.contentRect.width ?? 600)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const pts = shots.map((s) => ({ x: ((pieceSizeIn - s.gapIn) / pieceSizeIn) * 100, y: s.rpm, s }));
  const pad = (lo: number, hi: number, by: number) => [lo - by, hi + by] as const;
  const [x0, x1] = pad(Math.min(...pts.map((p) => p.x)), Math.max(...pts.map((p) => p.x)), 3);
  const [y0, y1] = pad(Math.min(...pts.map((p) => p.y)), Math.max(...pts.map((p) => p.y)), 250);
  const H = 280;
  const L = 50;
  const R = 10;
  const T = 10;
  const B = 34;
  const px = (x: number) => L + ((x - x0) / (x1 - x0)) * (width - L - R);
  const py = (y: number) => T + (1 - (y - y0) / (y1 - y0)) * (H - T - B);
  const ticks = (lo: number, hi: number) => Array.from({ length: 5 }, (_, i) => lo + ((hi - lo) * i) / 4);
  const rpmStep = 250 * Math.max(1, Math.ceil((y1 - y0) / 1500));
  const rpmTicks = Array.from({ length: Math.floor(y1 / rpmStep) - Math.ceil(y0 / rpmStep) + 1 }, (_, i) => (Math.ceil(y0 / rpmStep) + i) * rpmStep);
  return (
    <div className="xy" ref={box}>
      {shots.length === 0 ? (
        <p className="muted">No shots at this distance.</p>
      ) : (
        <>
          <div className="xy-legend">
            <span>● scored</span>
            <span>✕ missed</span>
            {best && <span>□ best window</span>}
          </div>
          <svg height={H} viewBox={`0 0 ${width} ${H}`} role="img" aria-label="Shots by compression and wheel RPM">
            {rpmTicks.map((v) => (
              <g key={`y${v}`}>
                <line className="grid" x1={L} x2={width - R} y1={py(v)} y2={py(v)} />
                <text x={L - 6} y={py(v) + 4} textAnchor="end">
                  {v.toFixed(0)}
                </text>
              </g>
            ))}
            {ticks(x0, x1).map((v) => (
              <text key={`x${v}`} x={px(v)} y={H - 18} textAnchor="middle">
                {v.toFixed(0)}%
              </text>
            ))}
            <text x={(L + width - R) / 2} y={H - 3} textAnchor="middle">
              compression
            </text>
            {best && (
              <rect
                x={px(Math.max(best.pctLo, x0))}
                width={Math.max(0, px(Math.min(best.pctHi, x1)) - px(Math.max(best.pctLo, x0)))}
                y={py(Math.min(best.rpmHi, y1))}
                height={Math.max(0, py(Math.max(best.rpmLo, y0)) - py(Math.min(best.rpmHi, y1)))}
                fill="var(--series-1)"
                fillOpacity={0.12}
                stroke="var(--series-1)"
              />
            )}
            {pts.map((p, i) =>
              p.s.scored ? (
                <circle key={i} cx={px(p.x)} cy={py(p.y)} r={5} fill="var(--status-good)" stroke="var(--surface)" strokeWidth={1.5}>
                  <title>{`${p.x.toFixed(0)} %, ${p.y} RPM, ${p.s.distFt} ft: scored`}</title>
                </circle>
              ) : (
                <path key={i} d={`M${px(p.x) - 4} ${py(p.y) - 4}l8 8m0 -8l-8 8`} stroke="var(--status-critical)" strokeWidth={2}>
                  <title>{`${p.x.toFixed(0)} %, ${p.y} RPM, ${p.s.distFt} ft: missed`}</title>
                </path>
              ),
            )}
          </svg>
          <div className="xy-read">Vertical: wheel RPM</div>
        </>
      )}
    </div>
  );
}
