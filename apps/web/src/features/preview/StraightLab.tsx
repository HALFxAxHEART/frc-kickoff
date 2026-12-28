import { useDeferredValue, useMemo, useState } from "react";
import {
  entryStart,
  ROLLER_SURFACES,
  simulateStraightener,
  STRAIGHTENER_PRESETS,
  straightenerPairs,
  sweepGrid,
  type StraightResult,
} from "@frckickoff/shared";
import { Num } from "../intake-lab/Num";
import { N_TO_LBF } from "../intake-lab/labState";
import { PlayBar, Tile } from "./PlayBar";
import { useLabState, usePlayback } from "./labHooks";
import { StraightCanvas, type StraightTarget } from "./StraightCanvas";
import { BallFields } from "./BallFields";
import { isRound } from "./labBall";
import { DrawingExport } from "../drawing/DrawingExport";
import { straightDrawing } from "../drawing/specs";
import { surfaceSchema } from "./slapState";
import {
  compressionIn,
  defaultStraightState,
  pairSpacingIn,
  straightConfig,
  straightSchema,
  withCompression,
  withSpacing,
  type StraightState,
} from "./straightState";
import { useSweep } from "./useSweep";
import { SetupScope, useSetupScope } from "../sim/setup/SetupScope";
import { SetupBar } from "../sim/setup/SetupBar";
import "../sim/setup/setup.css";
import "./preview.css";

export function StraightLab() {
  return (
    <SetupScope tool="straightlab" urlSync={false}>
      <Lab />
    </SetupScope>
  );
}

const goalName = (goal: "nose" | "side") => (goal === "nose" ? "nose-first" : "sideways");

function resultText(r: StraightResult, goal: "nose" | "side"): string {
  if (r.outcome === "jammed") return "Jammed";
  if (r.outcome === "rejected") return "Pushed back out";
  return `Out ${r.errorDeg.toFixed(0)}° from ${goalName(goal)}`;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function Lab() {
  const { replace } = useSetupScope();
  const [state, setState] = useLabState(straightSchema, defaultStraightState);
  const [dragging, setDragging] = useState(false);
  const set = (patch: Partial<StraightState>) => setState((s) => ({ ...s, ...patch }));

  // a string key, so a re-render with the same settings does not re-run the simulator
  const key = JSON.stringify(straightConfig(state));
  const config = useMemo(() => straightConfig(state), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const slow = useDeferredValue(config);
  const angle = useDeferredValue(state.entryAngleDeg);
  const offset = useDeferredValue(state.entryOffsetIn);
  const sim = useMemo(() => simulateStraightener(slow, angle, offset), [slow, angle, offset]);
  const sweep = useSweep(() => ({ kind: "straight", cfg: config, ...sweepGrid(config) }));
  const play = usePlayback(sim, sim.frames.length, dragging);
  const frame = sim.frames[play.index];
  const start = entryStart(config, state.entryAngleDeg, state.entryOffsetIn);
  const shown = dragging || !frame ? { xIn: start.xIn, yIn: start.yIn, angleRad: (start.angleDeg * Math.PI) / 180 } : frame;
  // a round ball has no long way round, so its angle means nothing
  const round = isRound(state.ball);
  const good = sim.outcome === "through" && (round || sim.errorDeg <= 5);

  function drag(target: StraightTarget, x: number, y: number) {
    if (target.kind === "ball") {
      set({ entryOffsetIn: clamp(y, -6, 6) });
      return;
    }
    setState((s) => {
      const spot = { x: clamp(x, -12, 25), y: clamp(y, -14, 14) };
      const other = target.side === "left" ? "right" : "left";
      return {
        ...s,
        pairs: s.pairs.map((pair, i) => {
          if (i !== target.pair) return pair;
          const next = { ...pair, [target.side]: spot };
          if (s.mirrored) next[other] = { x: spot.x, y: -spot.y };
          return next;
        }),
      };
    });
  }

  const through = sweep.cells.filter((c) => c !== undefined);
  const share = (test: (c: { outcome: string; value: number | null }) => boolean) => (through.length ? Math.round((100 * through.filter(test).length) / through.length) : 0);
  const job = sweep.job?.kind === "straight" ? sweep.job : null;
  const goalLabel = goalName(job?.cfg.goal ?? state.goal);
  const spacing = pairSpacingIn(state.pairs);

  return (
    <div className="preview-page">
      <p className="lede">
        A ball seen from above, arriving at any angle. Side wheels and walls try to turn it. This is a 2D estimate, not a prototype result: it ignores the
        ball rolling about its long axis, wheel height and motors slowing down.
      </p>
      {round && <p className="il-callout">This ball is round, so it has no direction to straighten. Only "got through or not" and where it ends up mean anything.</p>}
      <SetupBar tool="straightlab" />

      <div className="card il-stage">
        <div className="row-between il-toolbar">
          <div className="il-modes">
            <select
              aria-label="Layout preset"
              value=""
              onChange={(e) => {
                const preset = STRAIGHTENER_PRESETS.find((p) => p.id === e.target.value);
                if (preset) set({ pairs: straightenerPairs(preset.id), wheelDiaIn: 3, mirrored: true });
              }}
            >
              <option value="">Load a layout…</option>
              {STRAIGHTENER_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
            <select aria-label="Goal" value={state.goal} onChange={(e) => set({ goal: e.target.value === "side" ? "side" : "nose" })}>
              <option value="nose">Goal: nose-first out</option>
              <option value="side">Goal: sideways out</option>
            </select>
            <button onClick={() => replace({})}>Reset to the starting layout</button>
          </div>
          <span className={"badge " + (good ? "good" : "bad")} role="status">
            {round && sim.outcome === "through" ? "Got through" : resultText(sim, slow.goal)}
          </span>
        </div>
        <StraightCanvas
          cfg={config}
          ball={shown}
          entry={{ xIn: start.xIn, yIn: start.yIn, angleDeg: state.entryAngleDeg }}
          path={sim.frames}
          contacts={dragging ? [] : (frame?.contacts ?? [])}
          time={frame?.t ?? 0}
          onDrag={drag}
          onDragging={setDragging}
        />
        <PlayBar play={play} count={sim.frames.length} time={frame?.t ?? 0} />
        <div className="pv-controls">
          <div className="field">
            <label htmlFor="pv-angle">Entry angle: {state.entryAngleDeg}°</label>
            <input id="pv-angle" type="range" min={0} max={180} step={5} value={state.entryAngleDeg} onChange={(e) => set({ entryAngleDeg: Number(e.target.value) })} />
          </div>
          <div className="field">
            <label htmlFor="pv-offset">Offset: {state.entryOffsetIn} in</label>
            <input id="pv-offset" type="range" min={-6} max={6} step={0.5} value={state.entryOffsetIn} onChange={(e) => set({ entryOffsetIn: Number(e.target.value) })} />
          </div>
        </div>
        <div className="il-tiles">
          <Tile k="Result" v={sim.outcome === "through" ? "Got through" : resultText(sim, slow.goal)} tone={sim.outcome === "through" ? "good" : "bad"} />
          {!round && <Tile k={`Angle from ${goalName(slow.goal)}`} v={`${sim.errorDeg.toFixed(0)}°`} tone={good ? "good" : "bad"} />}
          <Tile k="Off centre at the end" v={`${sim.offsetIn.toFixed(1)} in`} />
          <Tile k="Time" v={`${sim.timeS.toFixed(2)} s`} />
          <Tile k="Hardest wheel push" v={`${(sim.peakWheelForceN * N_TO_LBF).toFixed(0)} lbf`} />
        </div>
        <p className="hint">Entry angle 0° is nose-first, 90° is sideways. Drag a wheel, or drag the dashed ball sideways. The blue area is where the feed still pushes the ball.</p>
        <DrawingExport spec={() => straightDrawing(config)} />
      </div>

      <div className="card">
        <div className="row-between">
          <h2>Test sweep</h2>
          <button className="primary" onClick={sweep.start} disabled={sweep.running}>
            {sweep.running ? `Running ${through.length} of ${sweep.total}…` : "Run sweep"}
          </button>
        </div>
        <p className="muted">Entry angle down the side, sideways offset (in) across. Tap a square to watch it above.</p>
        {job && (
          <>
            {!sweep.running && through.length > 0 && !round && (
              <p role="status">
                <b>
                  Straight within 5 degrees from {share((c) => c.value !== null && c.value <= 5)}% of entries ({goalLabel}).
                </b>{" "}
                Within 15 degrees from {share((c) => c.value !== null && c.value <= 15)}%. Jammed or pushed back: {share((c) => c.value === null)}%.
              </p>
            )}
            <div className="il-table-wrap">
              <table className="pv-grid">
                <thead>
                  <tr>
                    <th>Angle</th>
                    {job.offsets.map((o) => (
                      <th key={o}>{o}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {job.angles.map((a, row) => (
                    <tr key={a}>
                      <th>{a}°</th>
                      {job.offsets.map((o, col) => {
                        const cell = sweep.cells[row * job.offsets.length + col];
                        const tone = !cell ? "pv-wait" : cell.value === null ? "pv-jam" : cell.value <= 5 ? "pv-good" : cell.value <= 15 ? "pv-ok" : "pv-bad";
                        const text = !cell ? "…" : cell.value === null ? "✗" : cell.value.toFixed(0);
                        return (
                          <td key={o} className={tone}>
                            <button aria-label={`Entry ${a} degrees, offset ${o} inches: ${text}`} onClick={() => set({ entryAngleDeg: a, entryOffsetIn: o })}>
                              {text}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="muted">Numbers are degrees from the goal where the ball is measured. ✗ means jammed or pushed back out.</p>
          </>
        )}
        {sweep.stale && !sweep.running && <p className="muted">Settings changed since this run. Run it again.</p>}
        {sweep.error && <p className="error">{sweep.error}</p>}
      </div>

      <div className="card">
        <h2>Wheels</h2>
        <label className="pv-check">
          <input type="checkbox" checked={state.mirrored} onChange={(e) => setState((s) => ({ ...s, mirrored: e.target.checked, pairs: e.target.checked ? s.pairs.map((p) => ({ left: p.left, right: { x: p.left.x, y: -p.left.y } })) : s.pairs }))} />
          <span>Keep left and right mirrored</span>
        </label>
        <div className="pv-controls">
          <div className="field">
            <label>Wheel diameter (in)</label>
            <Num value={state.wheelDiaIn} min={1} step={0.25} onChange={(v) => set({ wheelDiaIn: clamp(v, 1, 8) })} />
          </div>
          <div className="field">
            <label>Squeeze, both sides together (in)</label>
            <Num
              value={compressionIn(state.pairs, state.wheelDiaIn, config.ball.halfWidthIn)}
              step={0.1}
              onChange={(v) => setState((s) => ({ ...s, pairs: withCompression(s.pairs, s.wheelDiaIn, config.ball.halfWidthIn, clamp(v, -2, 2.5)) }))}
            />
          </div>
          <div className="field">
            <label>Gap between pairs (in)</label>
            {state.pairs.length < 2 ? (
              <p className="muted">one pair only</p>
            ) : (
              <Num value={spacing} min={0} step={0.25} onChange={(v) => setState((s) => ({ ...s, pairs: withSpacing(s.pairs, clamp(v, 0, 8)) }))} />
            )}
          </div>
          <div className="field">
            <label>Wheel type</label>
            <select
              value={state.surface}
              onChange={(e) => {
                const next = surfaceSchema.safeParse(e.target.value);
                if (next.success) set({ surface: next.data });
              }}
            >
              {ROLLER_SURFACES.filter((s) => s.kind === "wheel").map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
          {(["left", "right"] as const).map((side) => (
            <div key={side} className="field">
              <label>{side === "left" ? "Left" : "Right"} wheel speed (ft/s)</label>
              <Num value={side === "left" ? state.leftSpeedFtPerSec : state.rightSpeedFtPerSec} min={0} step={1} onChange={(v) => set({ [side === "left" ? "leftSpeedFtPerSec" : "rightSpeedFtPerSec"]: clamp(v, 0, 60) })} />
              <select aria-label={`${side} wheel direction`} value={side === "left" ? state.leftDir : state.rightDir} onChange={(e) => set({ [side === "left" ? "leftDir" : "rightDir"]: e.target.value === "out" ? "out" : "in" })}>
                <option value="in">pulling in</option>
                <option value="out">pushing out</option>
              </select>
            </div>
          ))}
        </div>
        <h3>Lane and feed</h3>
        <div className="pv-controls">
          <div className="field">
            <label>Lane width (in)</label>
            <Num value={state.laneWidthIn} min={8} step={0.25} onChange={(v) => set({ laneWidthIn: clamp(v, 8, 26) })} />
          </div>
          <div className="field">
            <label>Funnel wall angle (°)</label>
            <Num value={state.funnelDeg} min={0} step={5} onChange={(v) => set({ funnelDeg: clamp(v, 0, 60) })} />
          </div>
          <div className="field">
            <label>Feed speed (ft/s)</label>
            <Num value={state.feedFtPerSec} min={0} step={0.5} onChange={(v) => set({ feedFtPerSec: clamp(v, 0, 20) })} />
          </div>
          <div className="field">
            <label>Feed reaches to (in past entrance)</label>
            <Num value={state.feedReachIn} step={0.5} onChange={(v) => set({ feedReachIn: clamp(v, -6, 20) })} />
          </div>
          <div className="field">
            <label>Feed grip (estimate)</label>
            <Num value={state.feedMu} min={0} step={0.05} onChange={(v) => set({ feedMu: clamp(v, 0, 2) })} />
          </div>
        </div>
        <h3>Ball</h3>
        <BallFields size={state.ball} tune={state.tune} onChange={(ball, tune) => set({ ball, tune })} />
      </div>
    </div>
  );
}
