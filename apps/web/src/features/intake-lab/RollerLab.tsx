import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  analyzeArm,
  analyzeIntake,
  barContact,
  editPiece,
  fitRollers,
  rollerLies,
  simulateArmMove,
  MOTOR_SPECS,
  ROLLER_SURFACES,
  simulateIntake,
  type GamePiece,
  type IntakeArmDrive,
  type IntakeBar,
  type IntakeLinkage,
  type IntakeOutcome,
  type RollerSurfaceId,
  type RollerSurfaceSpec,
} from "@frckickoff/shared";
import { IntakeCanvas } from "./IntakeCanvas";
import { IntakeMath } from "./IntakeMath";
import { ArmPanel } from "./ArmPanel";
import { Num } from "./Num";
import { PieceFields, PieceSelect } from "../pieces/PiecePicker";
import { FrameHeight } from "./FrameHeight";
import { DrawingExport } from "../drawing/DrawingExport";
import { rollerDrawing } from "../drawing/specs";
import {
  defaultLabState,
  loadLabState,
  intakeHeights,
  liftedLab,
  storedBar,
  storedBumper,
  storedLinkage,
  N_TO_LBF,
  nextBarId,
  NPM_TO_LB_PER_IN,
  saveLabState,
  toConfig,
  type LabState,
} from "./labState";

const TUBE_SURFACES = ROLLER_SURFACES.filter((s) => s.kind === "tube");
const WHEEL_SURFACES = ROLLER_SURFACES.filter((s) => s.kind === "wheel");
const MAX_BARS = 8;
const SHORT_LABELS: Record<RollerSurfaceId, string> = {
  "poly-bare": "Bare poly",
  "poly-grip": "Poly + grip tape",
  "poly-silicone": "Poly + silicone",
  "compliant-wheel": "Compliant",
  "flex-wheel": "Flex",
  "stealth-wheel": "Stealth",
  "star-flex-30a": "WCP Star 30A",
  "star-flex-45a": "WCP Star 45A",
  "star-flex-60a": "WCP Star 60A",
};
function outcomeText(o: IntakeOutcome): { text: string; good: boolean } {
  switch (o.kind) {
    case "in":
      return { text: `Pulled in! ${o.timeS.toFixed(2)} s from start`, good: true };
    case "stuck":
      return { text: `Stuck${o.nearBarId ? ` at ${o.nearBarId}` : ""}: the piece stopped moving in`, good: false };
    case "missed":
      return { text: "Never touched a roller: the piece just jammed against the bumper", good: false };
    case "thrown":
      return { text: "Thrown out: the rollers flung the piece away", good: false };
    case "timeout":
      return { text: "Didn't get in within 3 seconds", good: false };
  }
}

/** The free-form roller bar and 4-bar lab (the first tab of the Intake Lab). */
export function RollerLab() {
  const [state, setState] = useState<LabState>(loadLabState);
  const [focusBarId, setFocusBarId] = useState<string | null>(state.bars[0]?.id ?? null);
  const [dragging, setDragging] = useState(false);
  const [playing, setPlaying] = useState(true);
  const [slowMo, setSlowMo] = useState(0.5);
  const [frameIndex, setFrameIndex] = useState(0);
  const [mode, setMode] = useState<"pickup" | "arm">("pickup");
  const [armDir, setArmDir] = useState<"deploy" | "stow">("deploy");

  useEffect(() => saveLabState(state), [state]);

  // heights as on the real robot; everything below reads `view`, edits are written back to `state`
  const view = useMemo(() => liftedLab(state), [state]);
  const config = useMemo(() => toConfig(view), [view]);
  const deferredConfig = useDeferredValue(config);
  const analysis = useMemo(() => analyzeIntake(config), [config]);
  const sim = useMemo(() => simulateIntake(deferredConfig), [deferredConfig]);
  const piece = state.piece;
  const lies = rollerLies(piece);
  const [fitting, setFitting] = useState(false);
  const [fitNote, setFitNote] = useState<{ key: string; good: boolean; text: string; undo?: Pick<LabState, "bars" | "pieceStartXIn" | "linkage"> } | null>(null);
  const pieceKey = JSON.stringify([piece, state.lie]);
  const outcome = outcomeText(sim.outcome);
  const armAnalysis = useMemo(
    () => analyzeArm(view.linkage, view.armDrive, view.bars, view.bumper, view.surfaces),
    [view.linkage, view.armDrive, view.bars, view.bumper, view.surfaces],
  );
  const deployMove = useMemo(() => simulateArmMove(armAnalysis, state.armDrive, "deploy"), [armAnalysis, state.armDrive]);
  const stowMove = useMemo(() => simulateArmMove(armAnalysis, state.armDrive, "stow"), [armAnalysis, state.armDrive]);
  const armMove = armDir === "deploy" ? deployMove : stowMove;
  // what the playback bar is animating right now
  const frameTimes = mode === "pickup" ? sim.frames.map((f) => f.t) : armMove.frames.map((f) => f.t);
  const frameCount = Math.max(1, frameTimes.length);

  // Restart the animation whenever the result changes (but hold still while dragging).
  useEffect(() => {
    setFrameIndex(0);
    setPlaying(!dragging);
  }, [sim, armMove, mode, dragging]);

  // Play back the recorded frames in (slowed-down) real time.
  const frameRef = useRef(0);
  frameRef.current = frameIndex;
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let acc = 0;
    let last: number | null = null;
    const lastIndex = frameCount - 1;
    const tick = (now: number) => {
      if (last !== null) acc += ((now - last) / 1000) * slowMo * 120; // frames are recorded at 120 per sim-second
      last = now;
      const steps = Math.floor(acc);
      if (steps > 0) {
        acc -= steps;
        const next = Math.min(frameRef.current + steps, lastIndex);
        frameRef.current = next;
        setFrameIndex(next);
        if (next >= lastIndex) {
          setPlaying(false);
          return;
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, slowMo, frameCount]);

  const update = (patch: Partial<LabState>) => setState((s) => ({ ...s, ...patch }));
  const updateBar = (id: string, patch: Partial<IntakeBar>) => setState((s) => ({ ...s, bars: s.bars.map((b) => (b.id === id ? { ...b, ...storedBar(s, patch) } : b)) }));
  const updateBumper = (patch: Partial<LabState["bumper"]>) => setState((s) => ({ ...s, bumper: storedBumper(s, { ...liftedLab(s).bumper, ...patch }) }));
  const setPiece = (next: GamePiece) => setState((s) => ({ ...s, piece: next, lie: rollerLies(next).some((q) => q.id === s.lie) ? s.lie : rollerLies(next)[0]!.id }));
  const savedIndex = state.myPieces.findIndex((p) => JSON.stringify(p) === JSON.stringify(piece));

  function fit() {
    setFitting(true);
    // let the button repaint before the search, which can take a few seconds
    setTimeout(() => {
      const result = fitRollers(config, piece.squeezeIn);
      setFitting(false);
      if (!result.ok) return setFitNote({ key: pieceKey, good: false, text: result.reason });
      const undo = { bars: state.bars, pieceStartXIn: state.pieceStartXIn, linkage: state.linkage };
      setState((s) => ({
        ...s,
        bars: result.bars.map((b) => ({ ...b, ...storedBar(s, b) })),
        pieceStartXIn: result.pieceStartXIn,
        linkage: { ...s.linkage, barsFixed: ["B5"] },
      }));
      setFocusBarId("B1");
      setFitNote({ key: pieceKey, good: true, text: "New rollers placed for this piece. The 4-bar joints were left alone: check Deploy / stow.", undo });
    }, 30);
  }
  const updateLinkage = (patch: Partial<IntakeLinkage>) => setState((s) => ({ ...s, linkage: { ...s.linkage, ...storedLinkage(s, patch) } }));
  const updateArmDrive = (patch: Partial<IntakeArmDrive>) => setState((s) => ({ ...s, armDrive: { ...s.armDrive, ...patch } }));
  const updateSurface = (id: RollerSurfaceId, patch: Partial<RollerSurfaceSpec>) =>
    setState((s) => ({ ...s, surfaces: s.surfaces.map((x) => (x.id === id ? { ...x, ...patch } : x)) }));

  function addBar() {
    if (state.bars.length >= MAX_BARS) return;
    const id = nextBarId(state.bars);
    const newBar: IntakeBar = { id, xIn: 8, yIn: 9, tubeOdIn: 2, tubeSurface: "poly-grip", wheelOdIn: 0, wheelSurface: "flex-wheel", ratio: 2, passes: "under" };
    setState((s) => ({ ...s, bars: [...s.bars, newBar] }));
    setFocusBarId(id);
  }

  function resetAll() {
    if (!window.confirm("Reset the Intake Lab to the default coral intake? Your bars, pieces and surface numbers will be replaced.")) return;
    const fresh = defaultLabState();
    setState(fresh);
    setFocusBarId(fresh.bars[0]?.id ?? null);
  }

  const shownTime = frameTimes[Math.min(frameIndex, frameCount - 1)] ?? 0;
  const armPose = mode === "arm" ? (armMove.frames[Math.min(frameIndex, armMove.frames.length - 1)]?.pose ?? null) : null;
  const armBadge = !armAnalysis.feasible
    ? { text: "This linkage can't make the whole move", good: false }
    : armMove.reached
      ? { text: `${armDir === "deploy" ? "Deploys" : "Stows"} in ${armMove.timeS.toFixed(2)} s · hits the stop at ${armMove.impactDegPerSec.toFixed(0)}°/s`, good: true }
      : { text: `Can't ${armDir}: the motor can't beat gravity`, good: false };
  const badge = mode === "pickup" ? outcome : armBadge;
  const heights = intakeHeights(view, armAnalysis);

  return (
    <div>
      <p className="lede">
        Build a roller intake in 2D and watch it try to pick up a game piece. Drag the bars and the piece around, change roller sizes, covers and
        speeds, and see right away whether the piece comes in, gets shoved away, or jams. Everything is saved in this browser. Pair it with the 5090
        guide <i>Build a 4-Bar Coral Intake</i>, and size the deploy linkage on{" "}
        <Link to="/simulate?tool=arm">Simulate › 4-Bar / Arm</Link>. For just the numbers (roller speed, pull, squeeze, deploy time) use the <Link to="/intake-calc">Intake calculator</Link>.
      </p>

      <div className="card il-stage">
        <div className="row-between il-toolbar">
          <div className="il-modes">
            <button className={mode === "pickup" ? "active" : ""} onClick={() => setMode("pickup")}>
              Pick up (rollers)
            </button>
            <button className={mode === "arm" ? "active" : ""} onClick={() => setMode("arm")}>
              Deploy / stow (arm)
            </button>
            {mode === "pickup" && lies.length > 1 && (
              <select value={state.lie} onChange={(e) => update({ lie: e.target.value })} aria-label="How the piece lies" style={{ width: "auto", maxWidth: "100%" }}>
                {lies.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.label}
                  </option>
                ))}
              </select>
            )}
            {mode === "arm" && (
              <select value={armDir} onChange={(e) => setArmDir(e.target.value === "stow" ? "stow" : "deploy")} aria-label="Arm move" style={{ width: "auto" }}>
                <option value="deploy">play: deploy</option>
                <option value="stow">play: stow</option>
              </select>
            )}
          </div>
          <span className={"badge " + (badge.good ? "good" : "bad")}>{badge.text}</span>
        </div>
        {mode === "pickup" ? (
          <p className="muted il-stats">
            roller motor peak {(sim.peakMotorLoadFraction * 100).toFixed(0)}% of stall · slowest roller {(sim.minRollerSpeedFraction * 100).toFixed(0)}% speed ·
            biggest squeeze {(sim.peakBarForceN * N_TO_LBF).toFixed(0)} lbf
          </p>
        ) : (
          <p className="muted il-stats">
            dashed colored lines = the path each roller takes from stowed to deployed · dashed gray = stowed · peak current {armMove.peakCurrentA.toFixed(0)} A
          </p>
        )}
        {mode === "pickup" && (sim.outcome.kind !== "in" || fitNote?.key === pieceKey) && (
          <div className="il-fit" role="status">
            {sim.outcome.kind !== "in" && (
              <>
                <p>
                  {analysis.frontBarId === null
                    ? `These rollers miss the ${piece.name}: every one is above it.`
                    : analysis.bars.some((b) => b.floorSquishIn > analysis.pieceHeightIn * 0.6 && b.firstTouchAngleDeg !== null && b.firstTouchAngleDeg < 1)
                      ? `The ${piece.name} is too big for these rollers: it runs into them square on.`
                      : `This layout does not pick up the ${piece.name} like this.`}
                </p>
                <button className="primary" onClick={fit} disabled={fitting}>
                  {fitting ? "Trying layouts…" : "Fit the layout to this piece"}
                </button>
                <span className="muted"> Replaces your rollers.</span>
              </>
            )}
            {fitNote?.key === pieceKey && (
              <p className={fitNote.good ? "il-ok" : "il-bad"}>
                {fitNote.text}{" "}
                {fitNote.undo && (
                  <button
                    onClick={() => {
                      update(fitNote.undo!);
                      setFitNote(null);
                    }}
                  >
                    Undo
                  </button>
                )}
              </p>
            )}
          </div>
        )}
        <IntakeCanvas
          config={config}
          analysis={analysis}
          frames={sim.frames}
          frameIndex={frameIndex}
          focusBarId={focusBarId}
          onMoveBar={(id, xIn, yIn) => updateBar(id, { xIn, yIn })}
          onMovePieceStart={(xIn) => update({ pieceStartXIn: xIn })}
          onDragStateChange={setDragging}
          mode={mode}
          frameHeightIn={view.frameHeightIn}
          arm={{
            linkage: view.linkage,
            analysis: armAnalysis,
            pose: armPose,
            onMoveJoint: (key, xIn, yIn) => updateLinkage({ [key]: { x: xIn, y: yIn } }),
          }}
        />
        <div className="il-playback">
          <button className="primary" onClick={() => (frameIndex >= frameCount - 1 ? (setFrameIndex(0), setPlaying(true)) : setPlaying(!playing))}>
            {playing ? "Pause" : frameIndex >= frameCount - 1 ? "Replay" : "Play"}
          </button>
          <input
            type="range"
            min={0}
            max={Math.max(0, frameCount - 1)}
            value={Math.min(frameIndex, frameCount - 1)}
            onChange={(e) => {
              setPlaying(false);
              setFrameIndex(Number(e.target.value));
            }}
          />
          <span className="muted il-time">{shownTime.toFixed(2)} s</span>
          <select value={slowMo} onChange={(e) => setSlowMo(Number(e.target.value))} aria-label="Playback speed">
            <option value={0.1}>0.1× (super slow)</option>
            <option value={0.25}>0.25×</option>
            <option value={0.5}>0.5×</option>
            <option value={1}>1× real time</option>
          </select>
        </div>
        <p className="hint">
          {mode === "arm"
            ? "Drag the square handles A, B, C, D to reshape the linkage: the rollers stay where they are when deployed, only the way the intake gets there changes. Colored dashed lines are each roller's path; gray dashed is the stowed pose. To move rollers, switch back to Pick up."
            : "Drag a bar to move it. Drag the faint circle on the carpet to change where the piece starts. Red arrows are the forces on the piece. The dashed circle and θ show where the selected bar first touches a piece on the carpet: green dot = it can grab, red dot = it will shove the piece away."}
        </p>
        <FrameHeight
          heightIn={state.frameHeightIn}
          bumpersMove={state.bumpersMove}
          onHeight={(frameHeightIn) => update({ frameHeightIn })}
          onBumpersMove={(bumpersMove) => update({ bumpersMove })}
          downIn={heights.downIn}
          foldedIn={heights.foldedIn}
        />
        <DrawingExport spec={() => rollerDrawing(view, armAnalysis)} />
      </div>

      {mode === "arm" && (
        <ArmPanel
          linkage={view.linkage}
          drive={state.armDrive}
          bars={view.bars}
          analysis={armAnalysis}
          deploy={deployMove}
          stow={stowMove}
          onLinkage={updateLinkage}
          onDrive={updateArmDrive}
        />
      )}

      <div className="card">
        <div className="row-between">
          <h2>Bars (rollers)</h2>
          <div className="il-buttons">
            <button onClick={addBar} disabled={state.bars.length >= MAX_BARS}>
              + Add bar
            </button>
            <button className="danger" onClick={resetAll}>
              Reset everything
            </button>
          </div>
        </div>
        <p className="muted">
          Each bar is a polycarbonate tube. You can slide wheels onto it: whichever is bigger touches the piece. "Under" = the piece goes under the bar (its
          bottom spins toward the robot). "Over" = the piece rides over it (its top spins toward the robot). WCP Star Flex
          wheels come in 1.625, 2, 3 and 4 in (plus 5 in) on 1/2 in hex, in 30A, 45A or 60A silicone. x is inches in front of the frame perimeter
          (negative = inside the robot), y is inches above the carpet. Click a row to see its math below.
        </p>
        <div className="il-table-wrap">
          <table className="il-table">
            <thead>
              <tr>
                <th>Bar</th>
                <th>x (in)</th>
                <th>y (in)</th>
                <th>Tube OD</th>
                <th>Tube cover</th>
                <th title="0 = no wheels">Wheels OD</th>
                <th>Wheel type</th>
                <th>Ratio</th>
                <th>Piece goes</th>
                <th>Surface speed</th>
                <th>First touch</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {view.bars.map((b) => {
                const a = analysis.bars.find((x) => x.id === b.id);
                const th = a?.firstTouchAngleDeg ?? null;
                const grabs = a && th !== null && th >= a.minGrabAngleDeg;
                return (
                  <tr key={b.id} className={b.id === focusBarId ? "selected" : ""} onClick={() => setFocusBarId(b.id)}>
                    <td>
                      <b>{b.id}</b>
                    </td>
                    <td>
                      <Num value={b.xIn} onChange={(v) => updateBar(b.id, { xIn: v })} width="4.6em" />
                    </td>
                    <td>
                      <Num value={b.yIn} onChange={(v) => updateBar(b.id, { yIn: v })} min={0} width="4.6em" />
                    </td>
                    <td>
                      <select value={b.tubeOdIn} onChange={(e) => updateBar(b.id, { tubeOdIn: Number(e.target.value) })}>
                        {[1.125, 1.5, 1.875, 2, 2.5].map((d) => (
                          <option key={d} value={d}>
                            {d} in
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <select value={b.tubeSurface} onChange={(e) => updateBar(b.id, { tubeSurface: e.target.value as RollerSurfaceId })}>
                        {TUBE_SURFACES.map((s) => (
                          <option key={s.id} value={s.id}>
                            {SHORT_LABELS[s.id]}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <Num value={b.wheelOdIn} onChange={(v) => updateBar(b.id, { wheelOdIn: Math.max(0, v) })} min={0} step={0.5} width="4.4em" />
                    </td>
                    <td>
                      <select value={b.wheelSurface} disabled={b.wheelOdIn <= 0} onChange={(e) => updateBar(b.id, { wheelSurface: e.target.value as RollerSurfaceId })}>
                        {WHEEL_SURFACES.map((s) => (
                          <option key={s.id} value={s.id}>
                            {SHORT_LABELS[s.id]}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <Num value={b.ratio} onChange={(v) => updateBar(b.id, { ratio: Math.max(0.1, v) })} min={0.1} step={0.25} width="4.2em" />
                    </td>
                    <td>
                      <select value={b.passes} onChange={(e) => updateBar(b.id, { passes: e.target.value === "over" ? "over" : "under" })}>
                        <option value="under">under</option>
                        <option value="over">over</option>
                      </select>
                    </td>
                    <td className="il-num">
                      {a ? `${a.surfaceSpeedFtPerSec.toFixed(1)} ft/s · ${a.speedRatioToDrive.toFixed(1)}×` : ""}
                    </td>
                    <td className="il-num">
                      {th === null ? (
                        <span className="muted">doesn't touch</span>
                      ) : b.passes === "over" ? (
                        <span className="muted">{th.toFixed(0)}° (lifts)</span>
                      ) : (
                        <span className={grabs ? "il-ok" : "il-bad"}>
                          {th.toFixed(0)}° {grabs ? "grabs" : `< ${a?.minGrabAngleDeg.toFixed(0)}° shoves`}
                        </span>
                      )}
                    </td>
                    <td>
                      <button
                        className="icon-btn"
                        title={`Remove ${b.id}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setState((s) => ({ ...s, bars: s.bars.filter((x) => x.id !== b.id) }));
                        }}
                      >
                        ✕
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {analysis.gaps.length > 0 && (
          <p className="muted">
            Pinch points:{" "}
            {analysis.gaps
              .map((g) => `${g.fromId}↔${g.toId} gap ${g.gapIn.toFixed(2)} in (${g.squishIn > 0 ? `squish ${g.squishIn.toFixed(2)} in` : "doesn't squeeze"})`)
              .join(" · ")}
          </p>
        )}
      </div>

      {mode === "pickup" && (
        <>
      <div className="two-col">
        <div className="card">
          <h2>Game piece</h2>
          <PieceSelect piece={piece} onChange={setPiece} />
          {lies.length > 1 && (
            <div className="field">
              <label htmlFor="il-lie">How it lies</label>
              <select id="il-lie" value={state.lie} onChange={(e) => update({ lie: e.target.value })}>
                {lies.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.label}
                  </option>
                ))}
              </select>
            </div>
          )}
          <PieceFields piece={piece} onChange={setPiece} feel={false} />
          <div className="field-row">
            <label className="field">
              <span>Floor friction (estimate)</span>
              <Num value={piece.carpetMu} onChange={(v) => setPiece(editPiece(piece, { carpetMu: Math.min(3, Math.max(0, v)) }))} min={0} step={0.05} />
            </label>
            <label className="field">
              <span>Stiffness, lb per in (estimate)</span>
              <Num value={Math.round(piece.stiffnessNPerM * NPM_TO_LB_PER_IN)} onChange={(v) => setPiece(editPiece(piece, { stiffnessNPerM: Math.min(400000, Math.max(500, v / NPM_TO_LB_PER_IN)) }))} min={3} step={5} />
            </label>
          </div>
          <p className="muted">
            Grip comes from the roller surface table below. This tab is a flat side view: rollers touch the outline and cannot hook into a hole
            {piece.bends ? ", and a soft ring is treated as stiff here (the Roller path tab bends it)" : ""}
            {piece.kind === "cone" ? ", and a cone's weight sits at the middle of its shape" : ""}.
          </p>
          {piece.id === "own" && (
            <div className="field">
              <label>Name</label>
              <input value={piece.name} maxLength={80} onChange={(e) => setPiece({ ...piece, name: e.target.value })} />
            </div>
          )}
          <div className="il-buttons">
            {piece.id === "own" && savedIndex < 0 && (
              <button onClick={() => update({ myPieces: [...state.myPieces.filter((p) => p.name !== piece.name), piece] })}>Save this piece</button>
            )}
            {savedIndex >= 0 && (
              <button className="danger" onClick={() => update({ myPieces: state.myPieces.filter((_, i) => i !== savedIndex) })}>
                Delete from my pieces
              </button>
            )}
          </div>
          {state.myPieces.length > 0 && (
            <div className="field">
              <label htmlFor="il-saved">My saved pieces</label>
              <select
                id="il-saved"
                value={savedIndex}
                onChange={(e) => {
                  const next = state.myPieces[Number(e.target.value)];
                  if (next) setPiece(next);
                }}
              >
                <option value={-1}>Pick one…</option>
                {state.myPieces.map((p, i) => (
                  <option key={i} value={i}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="card">
          <h2>Robot and roller motor</h2>
          <div className="field-row">
            <div className="field">
              <label>Driving speed into the piece (ft/s)</label>
              <Num value={state.driveSpeedFtPerSec} onChange={(v) => update({ driveSpeedFtPerSec: Math.max(0, v) })} min={0} step={0.5} />
            </div>
            <div className="field">
              <label>Piece starts at x (in)</label>
              <Num value={state.pieceStartXIn} onChange={(v) => update({ pieceStartXIn: v })} step={0.5} />
            </div>
          </div>
          <div className="field-row">
            <div className="field">
              <label>Roller motor (all bars are belted to it)</label>
              <select value={state.rollerMotorId} onChange={(e) => update({ rollerMotorId: e.target.value })}>
                {MOTOR_SPECS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Roller output (%)</label>
              <Num value={Math.round(state.rollerOutput * 100)} onChange={(v) => update({ rollerOutput: Math.min(1, Math.max(0, v / 100)) })} min={0} max={100} step={5} />
            </div>
          </div>
          <div className="field-row">
            <div className="field">
              <label>Bumper depth (in)</label>
              <Num value={view.bumper.depthIn} onChange={(v) => updateBumper({ depthIn: Math.max(0.5, v) })} min={0.5} step={0.25} />
            </div>
            <div className="field">
              <label>Bumper bottom (in)</label>
              <Num value={view.bumper.bottomIn} onChange={(v) => updateBumper({ bottomIn: Math.max(0, v) })} min={0} step={0.25} />
            </div>
            <div className="field">
              <label>Bumper top (in)</label>
              <Num value={view.bumper.topIn} onChange={(v) => updateBumper({ topIn: Math.max(view.bumper.bottomIn + 0.5, v) })} step={0.25} />
            </div>
          </div>
          <p className="muted">Check bumper heights in the current year's game manual. The robot drives forward; in the picture the carpet slides toward the robot instead (same physics).</p>
        </div>
      </div>

      <IntakeMath config={config} analysis={analysis} sim={sim} focusBarId={focusBarId} />

      <div className="card">
        <div className="row-between">
          <h2>Surfaces (roller covers and wheels)</h2>
          <button onClick={() => update({ surfaces: ROLLER_SURFACES.map((s) => ({ ...s })) })}>Reset to estimates</button>
        </div>
        <p className="muted">
          These grip (μ) and stiffness numbers are <b>estimates</b> against smooth plastic pieces. Measure your own μ with the tilt test (section 6 above)
          and type it in. Stiffness is how hard it pushes back per inch of squish.
        </p>
        <div className="il-table-wrap">
          <table className="il-table">
            <thead>
              <tr>
                <th>Surface</th>
                <th>Grip μ</th>
                <th>Min grab angle</th>
                <th>Stiffness (lb per in of squish)</th>
                <th>Notes</th>
              </tr>
            </thead>
            <tbody>
              {state.surfaces.map((s) => (
                <tr key={s.id}>
                  <td>{s.label}</td>
                  <td>
                    <Num value={s.mu} onChange={(v) => updateSurface(s.id, { mu: Math.min(3, Math.max(0.05, v)) })} min={0.05} step={0.05} width="5em" />
                  </td>
                  <td className="il-num">{((Math.atan(1 / s.mu) * 180) / Math.PI).toFixed(0)}°</td>
                  <td>
                    <Num
                      value={Math.round(s.stiffnessNPerM * NPM_TO_LB_PER_IN)}
                      onChange={(v) => updateSurface(s.id, { stiffnessNPerM: Math.max(1, v) / NPM_TO_LB_PER_IN })}
                      min={1}
                      step={1}
                      width="6em"
                    />
                  </td>
                  <td className="muted">{s.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

        </>
      )}

      <p className="source-note">
        How the simulator works: the piece is its side-view outline, with mass, spin and gravity. Where it overlaps the carpet, the bumper or a bar, a stiff spring pushes
        it back out (the squish), and friction up to μ × that push drags its surface toward the other surface's speed. The roller motor slows down along its
        torque-speed line as the load goes up. It's a teaching model: real pieces are 3D, wheels deflect unevenly, and grip changes with wear and dust.
        Use it to understand <i>why</i> a layout works, then prove it with a wood prototype. Contact radius per bar = the bigger of tube and wheels (
        {config.bars.map((b) => `${b.id} ${(barContact(b, config.surfaces).radiusIn * 2).toFixed(2)} in`).join(", ")}).
      </p>
    </div>
  );
}
