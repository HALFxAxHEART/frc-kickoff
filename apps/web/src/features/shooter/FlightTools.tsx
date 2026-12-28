import { useEffect, useRef, useState } from "react";
import { findShot, repeatShots, type FindShot, type FlightResultKind, type SpreadRun } from "@frckickoff/shared";
import { Num } from "../intake-lab/Num";
import type { FlightState } from "./flightState";
import { toShot } from "./flightState";
import { RESULT_TEXT, resultColor, resultText } from "./FlightViews";
import type { MapJob, MapRow } from "./flight.worker";

type Change = (patch: Partial<FlightState>) => void;

/** Motor RPM for a wheel shot that should leave at `speed` instead of `from`. */
const rpmFor = (rpm: number, speed: number, from: number) => (from > 0 ? Math.round((rpm * speed) / from) : rpm);

export function FindTool({ state, change }: { state: FlightState; change: Change }) {
  const { input, wheel } = toShot(state);
  const key = JSON.stringify(input);
  const [found, setFound] = useState<{ key: string; solve: "angle" | "speed"; result: FindShot } | null>(null);
  const run = (solve: "angle" | "speed") => setFound({ key, solve, result: findShot(input, solve, state.power === "wheels") });
  return (
    <div className="card">
      <h3>Find the shot</h3>
      <p className="muted">Aims the middle of the piece at the middle of the {state.goal.inner && state.goal.shape !== "top" ? "inner goal (the outer opening if the piece cannot pass it)" : "goal"} and corrects the aim for drift.</p>
      <div className="fl-buttons">
        <button onClick={() => run("angle")}>Find the angle for this speed</button>
        <button onClick={() => run("speed")}>Find the speed for this angle</button>
      </div>
      {found && found.key !== key && <p className="fl-notes">The settings changed since this was worked out. Press again.</p>}
      {found && found.key === key && found.result.why && <p className="il-bad">{found.result.why}</p>}
      {found && found.key === key && (
        <ul>
          {found.result.shots.map((s, i) => {
            const motor = wheel ? rpmFor(state.wheels.motorRpm, s.speedFps, wheel.speedFps) : null;
            return (
              <li key={i}>
                {found.solve === "angle" ? `${s.angleDeg.toFixed(1)}° up` : `${s.speedFps.toFixed(1)} ft/s`}
                {motor !== null && found.solve === "speed" ? ` (motor about ${motor} RPM)` : ""}
                {Math.abs(s.aimDeg) > 0.05 ? `, aim ${Math.abs(s.aimDeg).toFixed(1)}° ${s.aimDeg > 0 ? "left" : "right"}` : ""}: <strong style={{ color: resultColor(s.result) }}>{resultText(s.result, state.goal)}</strong>{" "}
                <button
                  onClick={() => {
                    const patch: Partial<FlightState> = { aimDeg: Number(s.aimDeg.toFixed(2)) };
                    if (found.solve === "angle") patch.angleDeg = Number(s.angleDeg.toFixed(2));
                    else if (wheel) {
                      patch.wheels = {
                        ...state.wheels,
                        motorRpm: rpmFor(state.wheels.motorRpm, s.speedFps, wheel.speedFps),
                        motorRpm2: rpmFor(state.wheels.motorRpm2, s.speedFps, wheel.speedFps),
                      };
                    } else patch.speedFps = Number(s.speedFps.toFixed(2));
                    change(patch);
                    setFound(null);
                  }}
                >
                  Use it
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function SpreadTool({ state, change, onRun, run }: { state: FlightState; change: Change; onRun: (run: SpreadRun) => void; run: SpreadRun | null }) {
  const { input } = toShot(state);
  const spread = state.spread;
  const set = (patch: Partial<FlightState["spread"]>) => change({ spread: { ...spread, ...patch } });
  return (
    <div className="card">
      <h3>100 shots with some error</h3>
      <p className="muted">Each number is the typical error (one standard deviation). They are guesses until you measure your shooter.</p>
      <div className="fl-fields">
        <label>
          Speed error (%)
          <Num value={spread.speedPct} min={0} max={30} step={0.5} onChange={(v) => set({ speedPct: Math.max(0, Math.min(30, v)) })} />
        </label>
        <label>
          Angle error (°)
          <Num value={spread.angleDeg} min={0} max={20} step={0.25} onChange={(v) => set({ angleDeg: Math.max(0, Math.min(20, v)) })} />
        </label>
        <label>
          Aim error (°)
          <Num value={spread.aimDeg} min={0} max={20} step={0.25} onChange={(v) => set({ aimDeg: Math.max(0, Math.min(20, v)) })} />
        </label>
        <label>
          Spin error (%)
          <Num value={spread.spinPct} min={0} max={60} step={1} onChange={(v) => set({ spinPct: Math.max(0, Math.min(60, v)) })} />
        </label>
        {state.goal.inner && (
          <label>
            Points, inner
            <Num value={state.innerPoints} min={0} max={100} step={1} onChange={(v) => change({ innerPoints: Math.max(0, Math.min(100, v)) })} />
          </label>
        )}
        <label>
          Points, {state.goal.inner ? "outer" : "scored"}
          <Num value={state.outerPoints} min={0} max={100} step={1} onChange={(v) => change({ outerPoints: Math.max(0, Math.min(100, v)) })} />
        </label>
        <label>
          Random seed
          <Num value={state.seed} min={0} max={1000000} step={1} onChange={(v) => change({ seed: Math.max(0, Math.min(1000000, Math.round(v))) })} />
        </label>
      </div>
      <div className="fl-buttons">
        <button className="primary" onClick={() => onRun(repeatShots(input, spread, state.seed, 100, { inner: state.innerPoints, outer: state.outerPoints }))}>
          Shoot 100
        </button>
      </div>
      {run && (
        <div className="il-stats" role="status">
          {state.goal.inner ? (
            <p>
              <strong style={{ color: resultColor("inner") }}>{run.inner}% inner</strong>, <strong style={{ color: resultColor("outer") }}>{run.outer}% outer</strong>, {run.miss}% miss. Average{" "}
              <strong>{run.averagePoints.toFixed(2)} points</strong> a shot.
            </p>
          ) : (
            <p>
              <strong style={{ color: resultColor("outer") }}>{run.outer}% in</strong>, {run.miss}% miss. Average <strong>{run.averagePoints.toFixed(2)} points</strong> a shot.
            </p>
          )}
          <p className="fl-notes">The dots are on the goal picture above. A rim hit counts as a miss.</p>
        </div>
      )}
    </div>
  );
}

const COLS = 40;
const ROWS = 30;
const range = (lo: number, hi: number, n: number) => Array.from({ length: n }, (_, i) => Number((lo + ((hi - lo) * i) / (n - 1)).toFixed(2)));
const cellColor = (k: FlightResultKind) => (k === "inner" || k === "outer" ? resultColor(k) : k === "rim" ? resultColor("rim") : "var(--gridline)");

export function MapTool({ state, change }: { state: FlightState; change: Change }) {
  const { input, wheel } = toShot(state);
  const worker = useRef<Worker | null>(null);
  const [job, setJob] = useState<MapJob | null>(null);
  const [rows, setRows] = useState<(FlightResultKind[] | undefined)[]>([]);
  const [error, setError] = useState("");
  useEffect(() => () => worker.current?.terminate(), []);

  const start = () => {
    worker.current?.terminate();
    const v = input.launch.speedFps;
    const next: MapJob = { input, angles: range(5, 80, COLS), speeds: range(Math.max(5, v * 0.65), Math.max(12, v * 1.35), ROWS), spinFollows: state.power === "wheels" };
    const w = new Worker(new URL("./flight.worker.ts", import.meta.url), { type: "module" });
    worker.current = w;
    setJob(next);
    setRows([]);
    setError("");
    w.onmessage = (event: MessageEvent<MapRow>) =>
      setRows((prev) => {
        const list = [...prev];
        list[event.data.row] = event.data.cells;
        return list;
      });
    w.onerror = (event) => setError(event.message || "The map stopped with an error.");
    w.postMessage(next);
  };

  const done = rows.filter(Boolean).length;
  const running = job !== null && done < ROWS && !error;
  // the angle and speed being shot do not change the map; anything else does
  const same = (i: MapJob["input"]) => JSON.stringify({ ...i, launch: { ...i.launch, angleDeg: 0, speedFps: 0, ...(state.power === "wheels" ? { backRpm: 0, sideRpm: 0, axisRpm: 0 } : {}) } });
  const stale = job !== null && same(job.input) !== same(input);

  const W = 400;
  const H = 260;
  const cw = (W - 44) / COLS;
  const ch = (H - 34) / ROWS;

  const pick = (angle: number, speed: number) => {
    if (wheel) {
      change({
        angleDeg: angle,
        wheels: { ...state.wheels, motorRpm: rpmFor(state.wheels.motorRpm, speed, wheel.speedFps), motorRpm2: rpmFor(state.wheels.motorRpm2, speed, wheel.speedFps) },
      });
    } else change({ angleDeg: angle, speedFps: speed });
  };

  return (
    <div className="card">
      <h3>How forgiving is it?</h3>
      <p className="muted">Tries 1200 angle and speed pairs. A wide patch of colour is a shot that still works when the shooter is a bit off. Click a square to shoot it.</p>
      <div className="fl-buttons">
        <button onClick={start} disabled={running}>
          {job ? "Draw it again" : "Draw the map"}
        </button>
        {running && (
          <span className="muted" role="status">
            {Math.round((done / ROWS) * 100)}%
          </span>
        )}
        {stale && !running && <span className="fl-notes">The settings changed since this map was drawn.</span>}
      </div>
      {error && <p className="il-bad">{error}</p>}
      {job && (
        <>
          <svg className="fl-map" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Map of launch angle against speed, coloured by where the shot goes" style={{ fontSize: 10 }}>
            {rows.map((cells, r) =>
              cells?.map((k, c) => (
                <rect key={`${r}-${c}`} x={44 + c * cw} y={(ROWS - 1 - r) * ch} width={cw + 0.3} height={ch + 0.3} fill={cellColor(k)} onClick={() => pick(job.angles[c]!, job.speeds[r]!)}>
                  <title>{`${job.angles[c]!.toFixed(0)}°, ${job.speeds[r]!.toFixed(1)} ft/s: ${resultText(k, job.input.goal)}`}</title>
                </rect>
              )),
            )}
            {(() => {
              const [a0, a1] = [job.angles[0]!, job.angles[COLS - 1]!];
              const [s0, s1] = [job.speeds[0]!, job.speeds[ROWS - 1]!];
              const a = input.launch.angleDeg;
              const s = input.launch.speedFps;
              if (a < a0 || a > a1 || s < s0 || s > s1) return null;
              return <circle cx={44 + ((a - a0) / (a1 - a0)) * (COLS - 1) * cw + cw / 2} cy={(1 - (s - s0) / (s1 - s0)) * (ROWS - 1) * ch + ch / 2} r={5} fill="none" stroke="var(--text-primary)" strokeWidth={2} />;
            })()}
            {[0, 0.25, 0.5, 0.75, 1].map((f) => (
              <g key={f} fill="var(--text-muted)">
                <text x={44 + f * (W - 44)} y={H - 20} textAnchor={f === 0 ? "start" : f === 1 ? "end" : "middle"}>{`${(job.angles[0]! + f * (job.angles[COLS - 1]! - job.angles[0]!)).toFixed(0)}°`}</text>
                <text x={40} y={Math.max(9, (1 - f) * (H - 34) + 3)} textAnchor="end">
                  {(job.speeds[0]! + f * (job.speeds[ROWS - 1]! - job.speeds[0]!)).toFixed(0)}
                </text>
              </g>
            ))}
            <text x={W / 2 + 20} y={H - 4} textAnchor="middle" fill="var(--text-secondary)">
              launch angle (speed up the side, ft/s)
            </text>
          </svg>
          <div className="fl-legend">
            {(job.input.goal.inner ? (["inner", "outer", "rim"] as const) : (["outer", "rim"] as const)).map((k) => (
              <span key={k}>
                <i style={{ background: resultColor(k) }} />
                {k === "rim" ? RESULT_TEXT.rim : resultText(k, job.input.goal)}
              </span>
            ))}
            <span>
              <i style={{ background: "var(--gridline)" }} />
              Miss
            </span>
          </div>
        </>
      )}
    </div>
  );
}
