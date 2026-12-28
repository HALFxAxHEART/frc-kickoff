import { useDeferredValue, useMemo, useState } from "react";
import {
  entryStart,
  fitStraightener,
  outlineExtent,
  ROLLER_SURFACES,
  simulateStraightener,
  STRAIGHTENER_PRESETS,
  straightenerPairs,
  straightLies,
  straightMisfit,
  straightShape,
  sweepGrid,
  type GamePiece,
  type StraightGoal,
  type StraightResult,
  type StraightShape,
} from "@frckickoff/shared";
import { Num } from "../intake-lab/Num";
import { N_TO_LBF } from "../intake-lab/labState";
import { PlayBar, Tile } from "./PlayBar";
import { useLabState, usePlayback } from "./labHooks";
import { StraightCanvas, type StraightTarget } from "./StraightCanvas";
import { PieceFields, PieceSelect } from "../pieces/PiecePicker";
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

/** The goals that make sense for this shape, first one the usual. */
function goalsFor(piece: GamePiece, period: StraightShape["period"]): { id: StraightGoal; name: string }[] {
  if (period === 0) return [];
  if (period === 90) return [{ id: "nose", name: "square" }];
  if (period === 360)
    return [
      { id: "nose", name: "tip first" },
      { id: "tail", name: "base first" },
      { id: "side", name: "sideways" },
    ];
  return [
    { id: "nose", name: piece.kind === "football" ? "nose-first" : "long way first" },
    { id: "side", name: "sideways" },
  ];
}

const goalName = (piece: GamePiece, period: StraightShape["period"], goal: StraightGoal) => {
  const all = goalsFor(piece, period);
  return (all.find((g) => g.id === goal) ?? all[0])?.name ?? "";
};

function resultText(r: StraightResult, goal: string): string {
  if (r.outcome === "jammed") return "Jammed";
  if (r.outcome === "rejected") return "Pushed back out";
  return goal ? `Out ${r.errorDeg.toFixed(0)}° from ${goal}` : "Got through";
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
  const shape = straightShape(state.piece, state.lie);
  const lies = straightLies(state.piece);
  // round from above: no long way round, so its angle means nothing
  const round = shape.period === 0;
  const goals = goalsFor(state.piece, shape.period);
  const maxAngle = shape.period === 90 ? 90 : shape.period === 360 ? 360 : 180;
  const goalNow = goalName(state.piece, shape.period, state.goal);
  const slowGoal = goalName(slow.piece, straightShape(slow.piece, slow.lie).period, slow.goal);
  const misfit = straightMisfit(config);

  /** A new piece or way of lying: keep the layout, drop settings that mean nothing for it. */
  const setPiece = (piece: GamePiece, lie: string = state.lie) => {
    const next = straightShape(piece, lie);
    setState((s) => ({
      ...s,
      piece,
      lie: next.id,
      goal: goalsFor(piece, next.period).some((g) => g.id === s.goal) ? s.goal : "nose",
      entryAngleDeg: Math.min(s.entryAngleDeg, next.period || 180),
    }));
  };
  const good = sim.outcome === "through" && (round || sim.errorDeg <= 5);

  function drag(target: StraightTarget, x: number, y: number) {
    if (target.kind === "piece") {
      set({ entryOffsetIn: clamp(y, -6, 6) });
      return;
    }
    setState((s) => {
      const spot = { x: clamp(x, -12, 40), y: clamp(y, -24, 24) };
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
  const jobRound = job ? straightShape(job.cfg.piece, job.cfg.lie).period === 0 : false;
  const goalLabel = job ? goalName(job.cfg.piece, straightShape(job.cfg.piece, job.cfg.lie).period, job.cfg.goal) : goalNow;
  const spacing = pairSpacingIn(state.pairs);
  // half the width the wheels see when the piece goes in long way first
  const halfAcross = outlineExtent(shape.outline, 0).up;

  return (
    <div className="preview-page">
      <p className="lede">
        A game piece seen from above, arriving at any angle. Side wheels and walls try to turn it. This is a flat 2D estimate, not a prototype result: the
        piece never tips, rolls over or bends, and holes, thickness, wheel height and motors slowing down are ignored.
      </p>
      {round && <p className="il-callout">This piece is round from above, so it has no direction to straighten. Only "got through or not" and where it ends up mean anything.</p>}
      <SetupBar tool="straightlab" />

      <div className="card il-stage">
        <div className="pv-controls">
          <PieceSelect piece={state.piece} onChange={(piece) => setPiece(piece, piece.kind === state.piece.kind ? state.lie : "")} />
          {lies.length > 1 && (
            <div className="field">
              <label htmlFor="pv-lie">How it lies</label>
              <select id="pv-lie" value={shape.id} onChange={(e) => setPiece(state.piece, e.target.value)}>
                {lies.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.label}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
        {misfit && (
          <div className="il-callout" role="status">
            <p>{misfit}</p>
            <button className="primary" onClick={() => set({ ...fitStraightener(config), mirrored: true })}>
              Fit the layout to this piece
            </button>
          </div>
        )}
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
            {goals.length > 1 && (
              <select aria-label="Goal" value={state.goal} onChange={(e) => set({ goal: goals.find((g) => g.id === e.target.value)?.id ?? "nose" })}>
                {goals.map((g) => (
                  <option key={g.id} value={g.id}>
                    Goal: {g.name} out
                  </option>
                ))}
              </select>
            )}
            <button onClick={() => replace({})}>Reset to the starting layout</button>
          </div>
          <span className={"badge " + (good ? "good" : "bad")} role="status">
            {resultText(sim, slowGoal)}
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
          {!round && (
            <div className="field">
              <label htmlFor="pv-angle">Entry angle: {state.entryAngleDeg}°</label>
              <input id="pv-angle" type="range" min={0} max={maxAngle} step={5} value={state.entryAngleDeg} onChange={(e) => set({ entryAngleDeg: Number(e.target.value) })} />
            </div>
          )}
          <div className="field">
            <label htmlFor="pv-offset">Offset: {state.entryOffsetIn} in</label>
            <input id="pv-offset" type="range" min={-6} max={6} step={0.5} value={state.entryOffsetIn} onChange={(e) => set({ entryOffsetIn: Number(e.target.value) })} />
          </div>
        </div>
        <div className="il-tiles">
          <Tile k="Result" v={sim.outcome === "through" ? "Got through" : resultText(sim, slowGoal)} tone={sim.outcome === "through" ? "good" : "bad"} />
          {slowGoal && <Tile k={`Angle from ${slowGoal}`} v={`${sim.errorDeg.toFixed(0)}°`} tone={good ? "good" : "bad"} />}
          <Tile k="Off centre at the end" v={`${sim.offsetIn.toFixed(1)} in`} />
          <Tile k="Time" v={`${sim.timeS.toFixed(2)} s`} />
          <Tile k="Hardest wheel push" v={`${(sim.peakWheelForceN * N_TO_LBF).toFixed(0)} lbf`} />
        </div>
        <p className="hint">
          {!round && `Entry angle 0° is ${goals[0]?.name}${shape.period === 180 ? ", 90° is sideways" : shape.period === 360 ? ", 180° is base first" : ", 45° is corner first"}. `}
          Drag a wheel, or drag the dashed piece sideways. The blue area is where the feed still pushes it.
        </p>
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
            {!sweep.running && through.length > 0 && !jobRound && (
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
            <p className="muted">Numbers are degrees from the goal where the piece is measured. ✗ means jammed or pushed back out.</p>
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
              value={compressionIn(state.pairs, state.wheelDiaIn, halfAcross)}
              step={0.1}
              onChange={(v) => setState((s) => ({ ...s, pairs: withCompression(s.pairs, s.wheelDiaIn, halfAcross, clamp(v, -2, 2.5)) }))}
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
            <Num value={state.laneWidthIn} min={8} step={0.25} onChange={(v) => set({ laneWidthIn: clamp(v, 8, 45) })} />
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
        <h3>Game piece: {state.piece.name}</h3>
        <PieceFields piece={state.piece} onChange={(piece) => setPiece(piece)} />
      </div>
    </div>
  );
}
