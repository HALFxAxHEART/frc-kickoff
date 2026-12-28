import { useDeferredValue, useMemo, useState } from "react";
import {
  MOTOR_SPECS,
  ROLLER_SURFACES,
  simulateDeploy,
  simulateSlapdown,
  slapdownGeometry,
  rotateAbout,
  type BallLie,
  type Clearance,
  type SlapArm,
  type SlapRoller,
} from "@frckickoff/shared";
import { Num } from "../intake-lab/Num";
import { N_TO_LBF } from "../intake-lab/labState";
import { PlayBar, Tile } from "./PlayBar";
import { useLabState, usePlayback } from "./labHooks";
import { SlapCanvas } from "./SlapCanvas";
import { BallFields } from "./BallFields";
import { isRound } from "./labBall";
import { defaultSlapState, slapConfig, slapSchema, storedArm, storedBumper, storedRoller, surfaceSchema, type SlapState } from "./slapState";
import { FrameHeight } from "../intake-lab/FrameHeight";
import { DrawingExport } from "../drawing/DrawingExport";
import { slapDrawing } from "../drawing/specs";
import { useSweep } from "./useSweep";
import { SetupScope, useSetupScope } from "../sim/setup/SetupScope";
import { SetupBar } from "../sim/setup/SetupBar";
import "../sim/setup/setup.css";
import "./preview.css";

const SPEEDS = [1, 3, 5, 7, 9, 12];
const LIES: BallLie[] = ["side", "nose"];
const LIE_NAME: Record<BallLie, string> = { side: "Side-on", nose: "Nose-first" };
const RESULT = { got: "Got it", stuck: "Stuck", pushed: "Pushed away" } as const;
const isResult = (v: string): v is keyof typeof RESULT => v in RESULT;

export function SlapLab() {
  return (
    <SetupScope tool="slapdownlab" urlSync={false}>
      <Lab />
    </SetupScope>
  );
}

const gapText = (c: Clearance) => (c.gapIn < 0 ? `Hits by ${(-c.gapIn).toFixed(2)} in` : `${c.gapIn.toFixed(2)} in`);

function Lab() {
  const { replace } = useSetupScope();
  const [state, setState] = useLabState(slapSchema, defaultSlapState);
  const [mode, setMode] = useState<"pickup" | "deploy">("pickup");
  const [dragging, setDragging] = useState(false);

  // a string key, so a re-render with the same settings does not re-run the simulator
  const key = JSON.stringify(slapConfig(state));
  const config = useMemo(() => slapConfig(state), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const slow = useDeferredValue(config);
  const lie = useDeferredValue(state.lie);
  const sim = useMemo(() => simulateSlapdown(slow, lie), [slow, lie]);
  const deploy = useMemo(() => simulateDeploy(slow), [slow]);
  const geometry = useMemo(() => slapdownGeometry(slow), [slow]);
  // a round ball lies the same both ways, so one row is enough
  const sweep = useSweep(() => ({ kind: "slap", cfg: { ...config, driveFtPerSec: 0 }, speeds: SPEEDS, lies: isRound(state.ball) ? (["side"] as BallLie[]) : LIES }));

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

  const setArm = (patch: Partial<SlapArm>) => setState((s) => ({ ...s, arm: { ...s.arm, ...storedArm(s, patch) } }));
  const setRoller = (id: string, patch: Partial<SlapRoller>) => setState((s) => ({ ...s, rollers: s.rollers.map((r) => (r.id === id ? { ...r, ...storedRoller(s, patch) } : r)) }));
  const setBumper = (patch: Partial<SlapState["bumper"]>) => setState((s) => ({ ...s, bumper: storedBumper(s, { ...slapConfig(s).bumper, ...patch }) }));
  const round = isRound(state.ball);
  const heights = {
    downIn: Math.max(config.bumper.topIn, config.frame?.y1 ?? 0, ...config.rollers.map((r) => rotateAbout(config.arm.pivot, r, config.arm.deployDeg).y + r.r)),
    foldedIn: Math.max(config.bumper.topIn, config.frame?.y1 ?? 0, geometry.stowedTopIn),
  };
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

  return (
    <div className="preview-page">
      <p className="lede">
        A one-pivot slap-down intake and a ball, seen from the side. Drag the pivot or any roller. The starting layout is from a concept CAD. This is a 2D
        estimate, not a prototype result.
      </p>
      <SetupBar tool="slapdownlab" />

      <div className="card il-stage">
        <div className="row-between il-toolbar">
          <div className="il-modes">
            <button className={mode === "pickup" ? "active" : ""} onClick={() => setMode("pickup")}>
              Pick up
            </button>
            <button className={mode === "deploy" ? "active" : ""} onClick={() => setMode("deploy")}>
              Deploy
            </button>
            {mode === "pickup" && !round && (
              <select aria-label="How the ball lies" value={state.lie} onChange={(e) => setState((s) => ({ ...s, lie: e.target.value === "nose" ? "nose" : "side" }))}>
                <option value="side">Ball side-on</option>
                <option value="nose">Ball nose-first</option>
              </select>
            )}
            <button onClick={() => replace({})}>Reset to the starting layout</button>
          </div>
          <span className={"badge " + (badge.good ? "good" : "bad")} role="status">
            {badge.text}
          </span>
        </div>
        <SlapCanvas
          cfg={config}
          lie={round ? "side" : state.lie}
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
        <FrameHeight
          heightIn={state.frameHeightIn}
          bumpersMove={state.bumpersMove}
          onHeight={(frameHeightIn) => setState((s) => ({ ...s, frameHeightIn }))}
          onBumpersMove={(bumpersMove) => setState((s) => ({ ...s, bumpersMove }))}
          downIn={heights.downIn}
          foldedIn={heights.foldedIn}
        />
        <DrawingExport spec={() => slapDrawing(config)} />
      </div>

      <div className="card">
        <div className="row-between">
          <h2>Test sweep</h2>
          <button className="primary" onClick={sweep.start} disabled={sweep.running}>
            {sweep.running ? `Running ${sweep.cells.length} of ${sweep.total}…` : "Run sweep"}
          </button>
        </div>
        <p className="muted">{round ? "Every drive speed" : "Every drive speed with the ball lying each way"}, using the layout above.</p>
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
                {(sweep.job.kind === "slap" ? sweep.job.lies : []).map((l, row) => (
                  <tr key={l}>
                    <th>{sweep.job?.kind === "slap" && sweep.job.lies.length === 1 ? "Round ball" : LIE_NAME[l]}</th>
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
            <Num value={config.bumper.depthIn} min={0.5} step={0.25} onChange={(v) => setBumper({ depthIn: clamp(v, 0.5, 8) })} />
          </div>
          <div className="field">
            <label>Bumper bottom (in)</label>
            <Num value={config.bumper.bottomIn} min={0} step={0.25} onChange={(v) => setBumper({ bottomIn: clamp(v, 0, 15) })} />
          </div>
          <div className="field">
            <label>Bumper top (in)</label>
            <Num value={config.bumper.topIn} min={1} step={0.25} onChange={(v) => setBumper({ topIn: clamp(v, 1, 20) })} />
          </div>
        </div>
        <h3>Ball</h3>
        <BallFields size={state.ball} tune={state.tune} onChange={(ball, tune) => setState((s) => ({ ...s, ball, tune }))} />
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
              {config.rollers.map((r) => (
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
