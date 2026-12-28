import { useDeferredValue, useMemo, useState } from "react";
import {
  MOTOR_SPECS,
  ROLLER_SURFACES,
  simulateDeploy,
  simulateSlapdown,
  slapdownGeometry,
  type BallLie,
  type Clearance,
  type SlapArm,
  type SlapRoller,
} from "@frckickoff/shared";
import { Num } from "../features/intake-lab/Num";
import { N_TO_LBF } from "../features/intake-lab/labState";
import type { PreviewPiece } from "../features/preview/access";
import { PreviewGate } from "../features/preview/PreviewGate";
import { PlayBar, Tile } from "../features/preview/PlayBar";
import { useLabState, usePlayback } from "../features/preview/labHooks";
import { SlapCanvas } from "../features/preview/SlapCanvas";
import { TuneFields } from "../features/preview/TuneFields";
import { defaultSlapState, slapConfig, slapSchema, surfaceSchema } from "../features/preview/slapState";
import { useSweep } from "../features/preview/useSweep";
import { SetupScope, useSetupScope } from "../features/sim/setup/SetupScope";
import { SetupBar } from "../features/sim/setup/SetupBar";
import "../features/sim/setup/setup.css";

const SPEEDS = [1, 3, 5, 7, 9, 12];
const LIES: BallLie[] = ["side", "nose"];
const LIE_NAME: Record<BallLie, string> = { side: "Side-on", nose: "Nose-first" };
const RESULT = { got: "Got it", stuck: "Stuck", pushed: "Pushed away" } as const;
const isResult = (v: string): v is keyof typeof RESULT => v in RESULT;

export function PreviewIntakePage() {
  return (
    <PreviewGate>
      {(piece) => (
        <SetupScope tool="previewintake" urlSync={false}>
          <Lab piece={piece} />
        </SetupScope>
      )}
    </PreviewGate>
  );
}

const gapText = (c: Clearance) => (c.gapIn < 0 ? `Hits by ${(-c.gapIn).toFixed(2)} in` : `${c.gapIn.toFixed(2)} in`);

function Lab({ piece }: { piece: PreviewPiece }) {
  const { replace } = useSetupScope();
  const [state, setState] = useLabState(slapSchema, () => defaultSlapState(piece));
  const [mode, setMode] = useState<"pickup" | "deploy">("pickup");
  const [dragging, setDragging] = useState(false);

  // a string key, so a re-render with the same settings does not re-run the simulator
  const key = JSON.stringify(slapConfig(state, piece));
  const config = useMemo(() => slapConfig(state, piece), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const slow = useDeferredValue(config);
  const lie = useDeferredValue(state.lie);
  const sim = useMemo(() => simulateSlapdown(slow, lie), [slow, lie]);
  const deploy = useMemo(() => simulateDeploy(slow), [slow]);
  const geometry = useMemo(() => slapdownGeometry(slow), [slow]);
  const sweep = useSweep(() => ({ kind: "slap", cfg: { ...config, driveFtPerSec: 0 }, speeds: SPEEDS, lies: LIES }));

  const times = mode === "pickup" ? sim.frames : deploy.frames;
  const play = usePlayback(mode === "pickup" ? sim : deploy, times.length, dragging);
  const frame = mode === "pickup" ? sim.frames[play.index] : undefined;
  const armDeg = dragging ? config.arm.deployDeg : ((mode === "pickup" ? frame?.armDeg : deploy.frames[play.index]?.armDeg) ?? config.arm.deployDeg);

  const badge =
    mode === "pickup"
      ? {
          text: sim.outcome.kind === "got" ? `Got it in ${sim.pickupTimeS?.toFixed(2)} s` : RESULT[sim.outcome.kind],
          good: sim.outcome.kind === "got",
        }
      : { text: deploy.reached ? `Deploys in ${deploy.timeS.toFixed(2)} s` : "The motor cannot bring the arm down", good: deploy.reached };

  const setArm = (patch: Partial<SlapArm>) => setState((s) => ({ ...s, arm: { ...s.arm, ...patch } }));
  const setRoller = (id: string, patch: Partial<SlapRoller>) => setState((s) => ({ ...s, rollers: s.rollers.map((r) => (r.id === id ? { ...r, ...patch } : r)) }));
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

  return (
    <div className="intake-lab">
      <h1>Intake preview</h1>
      <p className="lede">
        A one-pivot slap-down intake and the {piece.name.toLowerCase()}, seen from the side. Drag the pivot or any roller. The starting layout is from the
        concept CAD. This is a 2D estimate, not a prototype result.
      </p>
      <SetupBar tool="previewintake" />

      <div className="card il-stage">
        <div className="row-between il-toolbar">
          <div className="il-modes">
            <button className={mode === "pickup" ? "active" : ""} onClick={() => setMode("pickup")}>
              Pick up
            </button>
            <button className={mode === "deploy" ? "active" : ""} onClick={() => setMode("deploy")}>
              Deploy
            </button>
            {mode === "pickup" && (
              <select aria-label="How the ball lies" value={state.lie} onChange={(e) => setState((s) => ({ ...s, lie: e.target.value === "nose" ? "nose" : "side" }))}>
                <option value="side">Ball side-on</option>
                <option value="nose">Ball nose-first</option>
              </select>
            )}
            <button onClick={() => replace({})}>Reset to CAD layout</button>
          </div>
          <span className={"badge " + (badge.good ? "good" : "bad")} role="status">
            {badge.text}
          </span>
        </div>
        <SlapCanvas
          cfg={config}
          lie={state.lie}
          armDeg={armDeg}
          ball={mode === "pickup" && frame ? frame : null}
          contacts={frame?.contacts ?? []}
          time={times[play.index]?.t ?? 0}
          onPivot={(x, y) => setArm({ pivot: { x: clamp(x, -30, 30), y: clamp(y, 0, 45) } })}
          onRoller={(id, x, y) => setRoller(id, { x: clamp(x, -30, 40), y: clamp(y, -5, 45) })}
          onDragging={setDragging}
        />
        <PlayBar play={play} count={times.length} time={times[play.index]?.t ?? 0} />

        {mode === "pickup" ? (
          <>
            <div className="il-tiles">
              <Tile k="Result" v={RESULT[sim.outcome.kind]} tone={sim.outcome.kind === "got" ? "good" : "bad"} />
              <Tile k="Time from first touch" v={sim.pickupTimeS === null ? "-" : `${sim.pickupTimeS.toFixed(2)} s`} />
              <Tile k="Peak roller motor load (of stall)" v={`${(sim.peakMotorLoadFraction * 100).toFixed(0)}%`} />
              <Tile k="Ball pushes the arm up" v={`${sim.peakArmLiftDeg.toFixed(0)}°`} />
            </div>
            <div className="il-table-wrap">
              <table className="il-table">
                <thead>
                  <tr>
                    <th>Squeeze</th>
                    {sim.rollerPeaks.map((p) => (
                      <th key={p.id}>{p.id}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>Squish (in)</td>
                    {sim.rollerPeaks.map((p) => (
                      <td key={p.id} className="il-num">
                        {p.forceN > 0 ? p.squishIn.toFixed(2) : "-"}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td>Force (lbf)</td>
                    {sim.rollerPeaks.map((p) => (
                      <td key={p.id} className="il-num">
                        {p.forceN > 0 ? (p.forceN * N_TO_LBF).toFixed(0) : "-"}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <div className="il-tiles">
            <Tile k="Time to deploy" v={deploy.reached ? `${deploy.timeS.toFixed(2)} s` : "never"} tone={deploy.reached ? undefined : "bad"} />
            <Tile k="Speed hitting the stop" v={`${deploy.impactDegPerSec.toFixed(0)}°/s (${deploy.impactTipFtPerSec.toFixed(0)} ft/s tip)`} />
            <Tile k={`Closest to bumper (${geometry.bumper.rollerId})`} v={gapText(geometry.bumper)} tone={geometry.bumper.gapIn < 0 ? "bad" : "good"} />
            <Tile k={`Closest to frame (${geometry.frame.rollerId})`} v={gapText(geometry.frame)} tone={geometry.frame.gapIn < 0 ? "bad" : "good"} />
            <Tile k="Reach past the bumper" v={`${geometry.reachPastBumperIn.toFixed(1)} in`} />
            <Tile k="Height when folded up" v={`${geometry.stowedTopIn.toFixed(1)} in`} />
            <Tile k="Folded, past the frame edge" v={geometry.stowedFrontIn <= 0 ? "inside" : `${geometry.stowedFrontIn.toFixed(1)} in`} />
            <Tile k="Peak arm current" v={`${deploy.peakCurrentA.toFixed(0)} A`} />
          </div>
        )}
        <p className="hint">
          Drag the square pivot or a roller. Dashed arcs are the path to folded up. Red lines are forces on the ball. Clearances check the rollers only, not
          the side plates.
        </p>
      </div>

      <div className="card">
        <div className="row-between">
          <h2>Test sweep</h2>
          <button className="primary" onClick={sweep.start} disabled={sweep.running}>
            {sweep.running ? `Running ${sweep.cells.length} of ${sweep.total}…` : "Run sweep"}
          </button>
        </div>
        <p className="muted">Every drive speed with the ball lying each way, using the layout above.</p>
        {sweep.job && (
          <div className="il-table-wrap">
            <table className="pv-grid">
              <thead>
                <tr>
                  <th>Drive speed (ft/s)</th>
                  {SPEEDS.map((v) => (
                    <th key={v}>{v}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {LIES.map((l, row) => (
                  <tr key={l}>
                    <th>{LIE_NAME[l]}</th>
                    {SPEEDS.map((v, col) => {
                      const cell = sweep.cells[row * SPEEDS.length + col];
                      const good = cell?.outcome === "got";
                      return (
                        <td key={v} className={!cell ? "pv-wait" : good ? "pv-good" : "pv-bad"}>
                          <span>
                            {!cell ? "…" : good ? `✓ ${cell.value?.toFixed(2)} s` : `✗ ${isResult(cell.outcome) ? RESULT[cell.outcome] : cell.outcome}`}
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {sweep.stale && !sweep.running && <p className="muted">Settings changed since this run. Run it again.</p>}
        {sweep.error && <p className="error">{sweep.error}</p>}
      </div>

      <div className="card">
        <h2>Settings</h2>
        <div className="pv-controls">
          <div className="field">
            <label>Drive speed into the ball (ft/s)</label>
            <Num value={state.driveFtPerSec} min={0} step={0.5} onChange={(v) => setState((s) => ({ ...s, driveFtPerSec: clamp(v, 0, 20) }))} />
          </div>
          <div className="field">
            <label>Arm motor</label>
            <select value={state.arm.motorId} onChange={(e) => setArm({ motorId: e.target.value })}>
              {MOTOR_SPECS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Arm gear ratio (: 1)</label>
            <Num value={state.arm.ratio} min={1} step={1} onChange={(v) => setArm({ ratio: clamp(v, 1, 500) })} />
          </div>
          <div className="field">
            <label>Current limit (A)</label>
            <Num value={state.arm.currentLimitA} min={1} step={5} onChange={(v) => setArm({ currentLimitA: clamp(v, 1, 200) })} />
          </div>
          <div className="field">
            <label>Hold-down current (A)</label>
            <Num value={state.arm.holdCurrentA} min={0} step={1} onChange={(v) => setArm({ holdCurrentA: clamp(v, 0, 100) })} />
          </div>
          <div className="field">
            <label>Arm weight (lb)</label>
            <Num value={state.arm.massLb} min={0.5} step={0.5} onChange={(v) => setArm({ massLb: clamp(v, 0.5, 40) })} />
          </div>
          <div className="field">
            <label>Down angle (°, 0 = as drawn)</label>
            <Num value={state.arm.deployDeg} step={1} onChange={(v) => setArm({ deployDeg: clamp(v, -45, 90) })} />
          </div>
          <div className="field">
            <label>Folded angle (°)</label>
            <Num value={state.arm.stowDeg} step={5} onChange={(v) => setArm({ stowDeg: clamp(v, 0, 200) })} />
          </div>
          <div className="field">
            <label>Roller motor</label>
            <select value={state.rollerMotorId} onChange={(e) => setState((s) => ({ ...s, rollerMotorId: e.target.value }))}>
              {MOTOR_SPECS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Roller output (%)</label>
            <Num value={Math.round(state.rollerOutput * 100)} min={0} max={100} step={5} onChange={(v) => setState((s) => ({ ...s, rollerOutput: clamp(v / 100, 0, 1) }))} />
          </div>
          <div className="field">
            <label>Bumper depth (in)</label>
            <Num value={state.bumper.depthIn} min={0.5} step={0.25} onChange={(v) => setState((s) => ({ ...s, bumper: { ...s.bumper, depthIn: clamp(v, 0.5, 8) } }))} />
          </div>
          <div className="field">
            <label>Bumper bottom (in)</label>
            <Num value={state.bumper.bottomIn} min={0} step={0.25} onChange={(v) => setState((s) => ({ ...s, bumper: { ...s.bumper, bottomIn: clamp(v, 0, 8) } }))} />
          </div>
          <div className="field">
            <label>Bumper top (in)</label>
            <Num value={state.bumper.topIn} min={1} step={0.25} onChange={(v) => setState((s) => ({ ...s, bumper: { ...s.bumper, topIn: clamp(v, 1, 12) } }))} />
          </div>
        </div>
        <h3>Ball</h3>
        <TuneFields ball={piece} tune={state.tune} onChange={(tune) => setState((s) => ({ ...s, tune }))} />
        <h3>Rollers</h3>
        <div className="il-table-wrap">
          <table className="il-table">
            <thead>
              <tr>
                <th>Roller</th>
                <th>x (in)</th>
                <th>y (in)</th>
                <th>Diameter</th>
                <th>Surface</th>
                <th>Motor turns per turn</th>
              </tr>
            </thead>
            <tbody>
              {state.rollers.map((r) => (
                <tr key={r.id}>
                  <td>
                    <b>{r.id}</b> {r.label}
                  </td>
                  <td>
                    <Num value={r.x} width="4.6em" onChange={(v) => setRoller(r.id, { x: clamp(v, -30, 40) })} />
                  </td>
                  <td>
                    <Num value={r.y} width="4.6em" onChange={(v) => setRoller(r.id, { y: clamp(v, -5, 45) })} />
                  </td>
                  <td>
                    <Num value={Math.round(r.r * 200) / 100} width="4.6em" min={0.4} onChange={(v) => setRoller(r.id, { r: clamp(v / 2, 0.2, 6) })} />
                  </td>
                  <td>
                    <select
                      value={r.surface}
                      onChange={(e) => {
                        const next = surfaceSchema.safeParse(e.target.value);
                        if (next.success) setRoller(r.id, { surface: next.data });
                      }}
                    >
                      {ROLLER_SURFACES.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <Num value={r.ratio} width="4.2em" min={0.1} step={0.25} onChange={(v) => setRoller(r.id, { ratio: clamp(v, 0.1, 20) })} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted">
          x is inches in front of the frame edge, y is inches above the carpet, both with the arm down. The arm weight is split evenly over the rollers that
          move. "Got it" means the ball is past the frame edge and up on the ramp.
        </p>
      </div>
    </div>
  );
}
