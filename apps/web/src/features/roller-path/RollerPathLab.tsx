import { useDeferredValue, useMemo, useState, type ReactNode } from "react";
import {
  analyzeRollerPath,
  autoBuild,
  BRANCH_LABEL,
  DRIVE_KINDS,
  fitPathLayout,
  groupMotors,
  MAX_ROLLERS,
  MOTOR_DEFAULTS,
  MOTOR_SPECS,
  nextMotorId,
  nextRollerId,
  pathAt,
  PATH_EXAMPLES,
  pathDrawingSpec,
  pathGame,
  pathLibraryPiece,
  pathPieceFrom,
  pieceLies,
  rollerName,
  ROLLER_MODES,
  runFrames,
  type Analysis,
  type BranchId,
  type GamePiece,
  type PathDesign,
  type PathPiece,
  type PathRoller,
  type Spin,
} from "@frckickoff/shared";
import { DrawingExport } from "../drawing/DrawingExport";
import { Num } from "../intake-lab/Num";
import { LieSelect, PieceFields, PieceSelect } from "../pieces/PiecePicker";
import { useLabState, usePlayback } from "../preview/labHooks";
import { PlayBar, Tile } from "../preview/PlayBar";
import { SetupBar } from "../sim/setup/SetupBar";
import { SetupScope, useSetupScope } from "../sim/setup/SetupScope";
import { PathCanvas, motorColour, type Lane, type Selection, type Tool } from "./PathCanvas";
import { pathSchema } from "./state";
import "../preview/preview.css";
import "./roller-path.css";

type View = BranchId | "spit";
const firstDesign = () => PATH_EXAMPLES[0]!.design();
const dirWord = (s: Spin): string => (s === 1 ? "↺ counter-clockwise" : s === -1 ? "↻ clockwise" : "not used");

export function RollerPathLab() {
  return (
    <SetupScope tool="rollerpath" urlSync={false}>
      <Lab />
    </SetupScope>
  );
}

/** Which way each roller turns in one phase of the playback (idle rollers coast the way the piece last pushed them). */
function phaseSpins(analysis: Analysis, label: string): Map<string, Spin> {
  return new Map(
    analysis.rows.map((r) => {
      if (label === "Backing up") return [r.id, r.shooter ? (-r.shooter as Spin) : 0];
      if (label === "Out to amp" || label === "To amp") return [r.id, r.amp || r.shooter];
      return [r.id, r.shooter || r.amp];
    }),
  );
}

/** Add a drawn point where it falls along a lane: between the two nearest points, or (branches only) on the end. */
function insertPoint(list: { x: number; y: number }[], anchor: { x: number; y: number } | null, p: { x: number; y: number }) {
  const chain = anchor ? [anchor, ...list] : list;
  let best = { d: Infinity, at: list.length };
  for (let i = 0; i + 1 < chain.length; i++) {
    const a = chain[i]!;
    const b = chain[i + 1]!;
    const l2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1;
    const k = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / l2;
    const c = Math.min(1, Math.max(0, k));
    const d = Math.hypot(p.x - a.x - (b.x - a.x) * c, p.y - a.y - (b.y - a.y) * c);
    // the last trunk point is the fork: a new trunk point always goes before it
    const past = anchor !== null && i + 2 === chain.length && k > 1;
    if (d < best.d) best = { d, at: past ? list.length : anchor ? i : i + 1 };
  }
  return { list: [...list.slice(0, best.at), p, ...list.slice(best.at)], index: best.at };
}

function Lab() {
  const [design, setDesign] = useLabState(pathSchema, firstDesign);
  const { values } = useSetupScope();
  const [selection, setSelection] = useState<Selection>(null);
  const [tool, setTool] = useState<Tool>("move");
  const [addTo, setAddTo] = useState<Lane>("trunk");
  const [view, setView] = useState<View>("shooter");
  const [allProblems, setAllProblems] = useState(false);
  const [history, setHistory] = useState<PathDesign[]>([]);
  const [busy, setBusy] = useState(false);

  // keyed on the saved value, so playback re-renders do not redo the analysis
  const saved = values["lab"];
  const stable = useMemo(() => design, [saved]); // eslint-disable-line react-hooks/exhaustive-deps
  const slow = useDeferredValue(stable);
  const analysis = useMemo(() => analyzeRollerPath(slow), [slow]);

  const branch: BranchId = view === "amp" && analysis.lanes.amp ? "amp" : "shooter";
  const run = useMemo(() => runFrames(slow, analysis, branch), [slow, analysis, branch]);
  const play = usePlayback(run, run.frames.length, false);
  const frame = run.frames[play.index];
  const phase = run.phases[frame?.phase ?? 0]!;
  const moving = view !== "spit";

  // degrees every roller has turned by each frame
  const angles = useMemo(() => {
    const now = new Map<string, number>(analysis.rows.map((r) => [r.id, 0]));
    const radius = new Map(slow.rollers.map((r) => [r.id, r.r]));
    return run.frames.map((f, i) => {
      const spins = phaseSpins(analysis, run.phases[f.phase]!.label);
      const dt = i ? f.t - run.frames[i - 1]!.t : 0;
      for (const row of analysis.rows) {
        const deg = ((row.speedInPerS / (radius.get(row.id) ?? 1)) * dt * 180) / Math.PI;
        now.set(row.id, now.get(row.id)! + (spins.get(row.id) ?? 0) * deg);
      }
      return new Map(now);
    });
  }, [slow, analysis, run]);

  const spins = view === "spit" ? new Map(analysis.rows.map((r) => [r.id, r.spit])) : phaseSpins(analysis, phase.label);
  const flagged = useMemo(() => new Set(analysis.problems.filter((p) => p.severity === "error").flatMap((p) => p.rollerIds)), [analysis]);

  const remember = () => setHistory((h) => [...h.slice(-30), design]);
  const change = (next: (d: PathDesign) => PathDesign) => {
    remember();
    setDesign(next);
  };
  const patch = (part: Partial<PathDesign>) => setDesign((d) => ({ ...d, ...part }));
  const patchRoller = (id: string, part: Partial<PathRoller>) => setDesign((d) => ({ ...d, rollers: d.rollers.map((r) => (r.id === id ? { ...r, ...part } : r)) }));
  const robot = (part: Partial<PathDesign["robot"]>) => setDesign((d) => ({ ...d, robot: { ...d.robot, ...part } }));
  const setPiece = (part: Partial<PathPiece>) => setDesign((d) => ({ ...d, piece: { ...d.piece, ...part } }));
  const { game, lie } = pathGame(design.piece);
  const [fitNote, setFitNote] = useState<{ key: string; good: boolean; text: string } | null>(null);
  const [fitting, setFitting] = useState(false);
  const pieceKey = JSON.stringify([game, lie]);
  /** Swaps in another piece (or way of lying). Picking from the list takes its own numbers. */
  const usePiece = (next: GamePiece, way: string) => change((d) => ({ ...d, piece: pathPieceFrom(next, pieceLies(next).some((q) => q.id === way) ? way : undefined) }));
  const fit = () => {
    setFitting(true);
    window.setTimeout(() => {
      const result = fitPathLayout(design);
      setFitting(false);
      if (!result.ok) return setFitNote({ key: pieceKey, good: false, text: result.reason });
      change(() => result.design);
      setSelection(null);
      setView("shooter");
      setFitNote({ key: pieceKey, good: true, text: `Fitted: ${result.notes.join(", ") || "new rollers on your path"}. Undo brings back your layout.` });
    }, 30);
  };
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

  const move = (target: NonNullable<Selection>, rawX: number, rawY: number) => {
    const x = clamp(rawX, -40, 40);
    const y = clamp(rawY, -2, 80);
    if (target.kind === "roller") patchRoller(target.id, { x, y });
    else setDesign((d) => ({ ...d, [target.lane]: d[target.lane].map((p, i) => (i === target.index ? { x, y } : p)) }));
  };

  const place = (rawX: number, rawY: number) => {
    const x = clamp(rawX, -40, 40);
    const y = clamp(rawY, -2, 80);
    if (tool === "roller") {
      if (design.rollers.length >= MAX_ROLLERS) return;
      const id = nextRollerId(design.rollers);
      change((d) => ({ ...d, rollers: [...d.rollers, { id, x, y, r: d.rollerDiaIn / 2, motorId: d.motors[0]?.id ?? null }] }));
      setSelection({ kind: "roller", id });
    } else {
      const lane = addTo === "amp" && !design.amp.length ? "shooter" : addTo;
      if (design[lane].length >= 20) return;
      const fork = design.trunk[design.trunk.length - 1]!;
      const added = insertPoint(design[lane], lane === "trunk" ? null : fork, { x, y });
      change((d) => ({ ...d, [lane]: added.list }));
      setSelection({ kind: "point", lane, index: added.index });
    }
    setTool("move");
  };

  /** Placing takes a moment, so let the button show it first. */
  const autoPlace = () => {
    setBusy(true);
    window.setTimeout(() => {
      change((d) => autoBuild(d));
      setSelection(null);
      setBusy(false);
    }, 30);
  };

  const chosen = selection?.kind === "roller" ? design.rollers.find((r) => r.id === selection.id) : undefined;
  const chosenRow = chosen ? analysis.rows.find((r) => r.id === chosen.id) : undefined;
  const chosenPoint = selection?.kind === "point" ? design[selection.lane][selection.index] : undefined;

  const flip = (roller: PathRoller) => {
    // mirror across the nearest bit of whichever lane is closest
    let best = { d: Infinity, x: roller.x, y: roller.y };
    for (const path of [analysis.lanes.shooter, analysis.lanes.amp]) {
      if (!path) continue;
      for (let s = 0; s <= path.length; s += 0.25) {
        const { p, t } = pathAt(path, s);
        const d = Math.hypot(p.x - roller.x, p.y - roller.y);
        if (d < best.d) {
          const along = (roller.x - p.x) * t.x + (roller.y - p.y) * t.y;
          best = { d, x: 2 * (p.x + t.x * along) - roller.x, y: 2 * (p.y + t.y * along) - roller.y };
        }
      }
    }
    change((d) => ({ ...d, rollers: d.rollers.map((r) => (r.id === roller.id ? { ...r, x: Math.round(best.x * 100) / 100, y: Math.round(best.y * 100) / 100 } : r)) }));
  };

  const removePoint = (lane: Lane, index: number) => {
    change((d) => ({ ...d, [lane]: d[lane].filter((_, i) => i !== index) }));
    setSelection(null);
  };
  const minPoints: Record<Lane, number> = { trunk: 2, shooter: 1, amp: 1 };

  const errors = analysis.problems.filter((p) => p.severity === "error").length;
  const shown = allProblems ? analysis.problems : analysis.problems.slice(0, 5);
  const report = analysis.branches.find((b) => b.branch === branch)!;
  const ft = (v: number) => (v / 12).toFixed(1);

  return (
    <div className="rp-page preview-page">
      <p className="lede">
        A side view of how a game piece gets from the intake to one of two exits, and which way every roller has to turn. This is geometry and speed
        maths, not a force simulation: it cannot tell you the piece will not slip, bounce or jam. Prototype it.
      </p>
      <SetupBar tool="rollerpath" />

      <div className="card il-stage">
        <div className="rp-bar">
          <div className="field">
            <label htmlFor="rp-example">Starting layout</label>
            <select
              id="rp-example"
              value=""
              onChange={(e) => {
                const ex = PATH_EXAMPLES.find((x) => x.id === e.target.value);
                if (!ex) return;
                change(() => ex.design());
                setSelection(null);
                setView("shooter");
              }}
            >
              <option value="">Load a practice layout…</option>
              {PATH_EXAMPLES.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.label}
                </option>
              ))}
            </select>
          </div>
          <PieceSelect piece={game} onChange={(next) => usePiece(next.id === game.id ? next : pathLibraryPiece(next), lie)} />
          <LieSelect piece={game} lie={lie} onChange={(way) => usePiece(game, way)} />
          <div className="field">
            <label htmlFor="rp-mode">Lane walls</label>
            <select id="rp-mode" value={design.mode} onChange={(e) => change((d) => ({ ...d, mode: ROLLER_MODES.find((m) => m.id === e.target.value)?.id ?? d.mode }))}>
              {ROLLER_MODES.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="rp-dia">Roller diameter (in)</label>
            <select id="rp-dia" value={design.rollerDiaIn} onChange={(e) => change((d) => ({ ...d, rollerDiaIn: Number(e.target.value) }))}>
              {[...new Set([1.625, 2, 2.25, 2.5, 3, 4, design.rollerDiaIn])].sort((a, b) => a - b).map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </div>
        </div>
        <details className="rp-piece-settings">
          <summary>
            Piece numbers: {design.piece.lengthIn.toFixed(1)} in along the path, {design.piece.thickIn.toFixed(1)} in thick
          </summary>
          <PieceFields piece={game} onChange={(next) => usePiece(next, lie)} feel={false} />
          <div className="rp-fields">
            <Field label="Roller squeeze (in)">
              <Num value={design.piece.squeezeIn} step={0.05} min={0} max={4} onChange={(v) => usePiece({ ...game, squeezeIn: clamp(v, 0, 4) }, lie)} />
            </Field>
            {design.piece.shape === "flex" && (
              <Field label="Tightest bend radius (in)">
                <Num value={design.piece.minRadiusIn} min={0} max={60} onChange={(v) => setPiece({ minRadiusIn: clamp(v, 0, 60) })} />
              </Field>
            )}
          </div>
          <p className="muted">
            This is a flat side view: rollers touch the outline and cannot reach into a hole{game.kind === "cone" ? "; a cone keeps its taper" : ""}
            {game.bends && design.piece.shape !== "flex" ? "; the ring only bends when it lies flat" : ""}. Weight, grip and stiffness are not used on this tab.
          </p>
        </details>
        <div className="rp-bar">
          <button className="primary" onClick={autoPlace} disabled={busy} title="Replaces the rollers and motors with new ones">
            {busy ? "Placing…" : "Place rollers for me"}
          </button>
          <button onClick={fit} disabled={fitting} title="Redraws the path if needed, then places rollers for this piece">
            {fitting ? "Trying paths…" : "Fit the layout to this piece"}
          </button>
          <button onClick={() => change((d) => ({ ...d, ...groupMotors(d) }))}>Group onto motors for me</button>
          <button aria-pressed={tool === "roller"} className={tool === "roller" ? "primary" : ""} onClick={() => setTool(tool === "roller" ? "move" : "roller")}>
            {tool === "roller" ? "Tap the drawing…" : "Add roller"}
          </button>
          <button aria-pressed={tool === "point"} className={tool === "point" ? "primary" : ""} onClick={() => setTool(tool === "point" ? "move" : "point")}>
            {tool === "point" ? "Tap the drawing…" : "Add path point"}
          </button>
          <select aria-label="Lane the new point goes on" value={addTo} onChange={(e) => setAddTo(e.target.value === "shooter" ? "shooter" : e.target.value === "amp" ? "amp" : "trunk")}>
            <option value="trunk">on the trunk</option>
            <option value="shooter">on the shooter branch</option>
            <option value="amp" disabled={!design.amp.length}>
              on the amp branch
            </option>
          </select>
          <button
            disabled={!history.length}
            onClick={() => {
              const last = history[history.length - 1];
              if (!last) return;
              setHistory(history.slice(0, -1));
              setDesign(() => last);
              setSelection(null);
            }}
          >
            Undo
          </button>
        </div>

        <div className="rp-bar">
          <div className="il-modes" role="group" aria-label="Which way the piece is going">
            {(["shooter", "amp", "spit"] as const).map((v) => (
              <button key={v} className={view === v ? "active" : ""} aria-pressed={view === v} disabled={v === "amp" && !analysis.lanes.amp} onClick={() => setView(v)}>
                {v === "shooter" ? "To shooter" : v === "amp" ? "To amp / place" : "Spit out"}
              </button>
            ))}
          </div>
          <span className={`badge ${errors ? "bad" : "good"}`} role="status">
            {errors ? `${errors} problem${errors > 1 ? "s" : ""} to fix` : "No blocking problems found"}
          </span>
        </div>

        {fitNote?.key === pieceKey && (
          <p className={fitNote.good ? "il-ok" : "il-bad"} role="status">
            {fitNote.text}
          </p>
        )}
        {errors > 0 && fitNote?.key !== pieceKey && <p className="hint">Problems with this piece? "Fit the layout to this piece" redraws the starting layout around it.</p>}

        <PathCanvas
          design={design}
          analysis={analysis}
          selection={selection}
          tool={tool}
          spins={spins}
          angles={angles[play.index] ?? new Map()}
          piece={moving && frame ? { branch: phase.path === analysis.lanes.amp ? "amp" : "shooter", s: frame.s, backwards: phase.motorDir < 0 } : null}
          touching={moving ? (frame?.touching ?? []) : []}
          flagged={flagged}
          onSelect={setSelection}
          onMove={move}
          onDragStart={remember}
          onPlace={place}
        />
        {moving ? (
          <>
            <PlayBar play={play} count={run.frames.length} time={frame?.t ?? 0} />
            <p className="hint" role="status">
              {phase.label}. Green rollers are touching the piece. Arrows show which way each roller turns.
            </p>
          </>
        ) : (
          <p className="hint">Spitting out: the trunk rollers run backwards. Arrows show which way.</p>
        )}
        <p className="hint">Drag the square points to shape the path (diamond = fork) and drag rollers to move them. Arrow keys move the selected one. Dashed belt = the two rollers turn opposite ways.</p>

        {chosen && (
          <div className="rp-selected">
            <h3>
              Roller {rollerName(chosen.id)}
              {chosenRow && <span className="muted"> · shooter {dirWord(chosenRow.shooter)}, amp {dirWord(chosenRow.amp)}</span>}
            </h3>
            <div className="rp-fields">
              <Field label="x, forward (in)">
                <Num value={chosen.x} step={0.25} onChange={(v) => patchRoller(chosen.id, { x: clamp(v, -40, 40) })} />
              </Field>
              <Field label="y, up (in)">
                <Num value={chosen.y} step={0.25} onChange={(v) => patchRoller(chosen.id, { y: clamp(v, -2, 80) })} />
              </Field>
              <Field label="Diameter (in)">
                <Num value={chosen.r * 2} step={0.125} min={0.5} max={12} onChange={(v) => patchRoller(chosen.id, { r: clamp(v / 2, 0.25, 6) })} />
              </Field>
              <Field label="Driven by">
                <select value={chosen.motorId ?? ""} onChange={(e) => change((d) => ({ ...d, rollers: d.rollers.map((r) => (r.id === chosen.id ? { ...r, motorId: e.target.value || null } : r)) }))}>
                  <option value="">Idle (not driven)</option>
                  {design.motors.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="rp-bar">
              <button onClick={() => flip(chosen)}>Flip to the other side</button>
              <button
                className="danger"
                onClick={() => {
                  change((d) => ({ ...d, rollers: d.rollers.filter((r) => r.id !== chosen.id) }));
                  setSelection(null);
                }}
              >
                Delete roller
              </button>
            </div>
          </div>
        )}
        {selection?.kind === "point" && chosenPoint && (
          <div className="rp-selected">
            <h3>{selection.lane === "trunk" && selection.index === design.trunk.length - 1 ? "Fork point" : `${selection.lane === "trunk" ? "Trunk" : selection.lane === "shooter" ? "Shooter" : "Amp"} point ${selection.index + 1}`}</h3>
            <div className="rp-fields">
              <Field label="x, forward (in)">
                <Num value={chosenPoint.x} step={0.25} onChange={(v) => move(selection, v, chosenPoint.y)} />
              </Field>
              <Field label="y, up (in)">
                <Num value={chosenPoint.y} step={0.25} onChange={(v) => move(selection, chosenPoint.x, v)} />
              </Field>
            </div>
            <button className="danger" disabled={design[selection.lane].length <= minPoints[selection.lane]} onClick={() => removePoint(selection.lane, selection.index)}>
              Delete point
            </button>
          </div>
        )}
      </div>

      <div className="card">
        <h2>What to fix first</h2>
        {analysis.problems.length === 0 && <p>Nothing found: the piece is always held, nothing clashes and no motor is asked to turn two ways.</p>}
        <ul className="rp-problems">
          {shown.map((p, i) => (
            <li key={i} className={p.severity}>
              <b>{p.severity === "error" ? "Problem: " : p.severity === "warn" ? "Check: " : "Note: "}</b>
              {p.text}
            </li>
          ))}
        </ul>
        {analysis.problems.length > 5 && <button onClick={() => setAllProblems(!allProblems)}>{allProblems ? "Show the top 5" : `Show all ${analysis.problems.length}`}</button>}
        <div className="il-tiles">
          <Tile k={`Time to ${branch === "amp" ? "amp" : "shooter"} (estimate)`} v={`${report.timeS.toFixed(2)} s`} />
          <Tile k="Path length" v={`${report.lengthIn.toFixed(1)} in`} />
          <Tile k="Fewest driven rollers touching" v={String(report.minCount)} tone={report.minCount > 0 ? "good" : "bad"} />
          <Tile k="Tightest bend radius" v={Number.isFinite(report.bendRadiusIn) && report.bendRadiusIn < 500 ? `${report.bendRadiusIn.toFixed(1)} in` : "straight"} />
        </div>
      </div>

      <div className="card">
        <h2>Which way each roller turns</h2>
        <p className="muted">As seen in this side view, front of the robot on the right.</p>
        <div className="il-table-wrap">
          <table className="il-table">
            <thead>
              <tr>
                <th>Roller</th>
                <th>Motor</th>
                <th>To shooter</th>
                {design.backUpIn > 0 && design.amp.length > 0 && <th>Backing up</th>}
                {design.amp.length > 0 && <th>To amp</th>}
                <th>Spit out</th>
                <th>Surface speed</th>
              </tr>
            </thead>
            <tbody>
              {analysis.rows.map((r) => (
                <tr key={r.id} className={selection?.kind === "roller" && selection.id === r.id ? "selected" : ""} onClick={() => setSelection({ kind: "roller", id: r.id })}>
                  <td>
                    <button onClick={() => setSelection({ kind: "roller", id: r.id })}>{r.name}</button>
                  </td>
                  <td>{r.motorName ?? "idle"}</td>
                  <td>{dirWord(r.shooter)}</td>
                  {design.backUpIn > 0 && design.amp.length > 0 && <td>{dirWord(r.backUp)}</td>}
                  {design.amp.length > 0 && <td className={r.reverses ? "il-bad" : ""}>{dirWord(r.amp)}{r.reverses ? " (reverses)" : ""}</td>}
                  <td>{dirWord(r.spit)}</td>
                  <td className="il-num">{r.speedInPerS ? `${ft(r.speedInPerS)} ft/s` : "free"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <div className="row-between">
          <h2>Motors</h2>
          <button
            disabled={design.motors.length >= 12}
            onClick={() => change((d) => ({ ...d, motors: [...d.motors, { id: nextMotorId(d.motors), name: `Motor ${d.motors.length + 1}`, ...MOTOR_DEFAULTS }] }))}
          >
            Add motor
          </button>
        </div>
        <p className="muted">Rollers on one motor are assumed to have equal pulleys, so they spin at the same rpm. Pick the motor for a roller by selecting it.</p>
        <div className="il-table-wrap">
          <table className="il-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Motor</th>
                <th>Reduction (to 1)</th>
                <th>Rollers</th>
                <th>
                  <span className="muted">Remove</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {design.motors.map((m) => {
                const set = (part: Partial<typeof m>) => setDesign((d) => ({ ...d, motors: d.motors.map((x) => (x.id === m.id ? { ...x, ...part } : x)) }));
                return (
                  <tr key={m.id}>
                    <td>
                      <span aria-hidden="true" style={{ color: motorColour(design, m.id) }}>● </span>
                      <input type="text" aria-label="Motor name" value={m.name} maxLength={30} size={12} onChange={(e) => set({ name: e.target.value })} />
                    </td>
                    <td>
                      <select aria-label={`Motor type for ${m.name}`} value={m.motor} onChange={(e) => set({ motor: e.target.value })}>
                        {MOTOR_SPECS.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td aria-label={`Reduction for ${m.name}`}>
                      <Num value={m.ratio} step={0.5} min={0.2} max={100} width="6em" onChange={(v) => set({ ratio: clamp(v, 0.2, 100) })} />
                    </td>
                    <td>{design.rollers.filter((r) => r.motorId === m.id).map((r) => rollerName(r.id)).join(", ") || "none"}</td>
                    <td>
                      <button aria-label={`Remove motor ${m.name}`} onClick={() => change((d) => ({ ...d, motors: d.motors.filter((x) => x.id !== m.id), rollers: d.rollers.map((r) => (r.motorId === m.id ? { ...r, motorId: null } : r)) }))}>
                        ✕
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <h3>Belt runs (suggested order)</h3>
        <div className="il-table-wrap">
          <table className="il-table">
            <thead>
              <tr>
                <th>Motor</th>
                <th>From, to</th>
                <th>How</th>
                <th>Centres</th>
                <th>Belt pitch length</th>
                <th>Nearest loop</th>
                <th>Centre change</th>
              </tr>
            </thead>
            <tbody>
              {analysis.belts.map((b, i) => (
                <tr key={i}>
                  <td>{b.motorName}</td>
                  <td>
                    {b.from} to {b.to}
                  </td>
                  <td>{b.method === "belt" ? "belt (same way)" : b.method === "gear pair" ? "gear pair, 20 DP (reverses)" : "back of double-sided belt + idler (reverses)"}</td>
                  <td className="il-num">{b.centreIn.toFixed(2)} in</td>
                  <td className="il-num">{b.method === "belt" ? `${b.pitchLengthIn.toFixed(2)} in` : "-"}</td>
                  <td className="il-num">{b.loopCount === null ? "-" : b.method === "gear pair" ? `two ${b.loopCount} tooth gears` : `${b.loopCount} ${design.belt.kind.startsWith("chain") ? "links" : "teeth"}`}</td>
                  <td className="il-num">{b.centreChangeIn === null ? "-" : `${b.centreChangeIn >= 0 ? "+" : ""}${b.centreChangeIn.toFixed(3)} in`}</td>
                </tr>
              ))}
              {!analysis.belts.length && (
                <tr>
                  <td colSpan={7}>No motor drives two or more rollers.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="hint">The motor to first roller belt is not included. Loop sizes are exact tooth counts: check your vendor stocks that length.</p>
        <div className="rp-fields">
          <Field label="Belt or chain">
            <select value={design.belt.kind} onChange={(e) => patch({ belt: { ...design.belt, kind: DRIVE_KINDS.find((k) => k.id === e.target.value)?.id ?? design.belt.kind } })}>
              {DRIVE_KINDS.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Pulley teeth">
            <Num value={design.belt.teeth} step={1} min={8} max={72} onChange={(v) => patch({ belt: { ...design.belt, teeth: Math.round(clamp(v, 8, 72)) } })} />
          </Field>
          <label className="rp-check">
            <input type="checkbox" checked={design.belt.insidePlates} onChange={(e) => patch({ belt: { ...design.belt, insidePlates: e.target.checked } })} />
            Belts run inside the side plates (same space as the piece)
          </label>
        </div>
      </div>

      <div className="card">
        <h2>Hold, bends and speed</h2>
        <div className="il-table-wrap">
          <table className="il-table">
            <thead>
              <tr>
                <th>Exit</th>
                <th>Time (estimate)</th>
                <th>Gaps with nothing driving</th>
                <th>Longest roller spacing vs piece</th>
                <th>Tightest radius</th>
                <th>Lane needed</th>
                <th>Speed changes</th>
              </tr>
            </thead>
            <tbody>
              {analysis.branches.map((b) => (
                <tr key={b.branch}>
                  <td>{BRANCH_LABEL[b.branch]}</td>
                  <td className="il-num">{b.timeS.toFixed(2)} s</td>
                  <td>{b.gaps.length ? b.gaps.map((g) => `${g.fromS.toFixed(1)} to ${g.toS.toFixed(1)} in`).join(", ") : "none"}</td>
                  <td className="il-num">
                    {b.longestSpacingIn.toFixed(1)} in vs {slow.piece.lengthIn} in
                  </td>
                  <td className="il-num">{b.bendRadiusIn < 500 ? `${b.bendRadiusIn.toFixed(1)} in` : "straight"}</td>
                  <td className="il-num">{b.lane ? `${b.lane.widthIn.toFixed(1)} in` : "will not fit"}</td>
                  <td>{b.speedSteps.length ? b.speedSteps.map((s) => `${rollerName(s.from)} to ${rollerName(s.to)} ×${s.ratio.toFixed(2)}`).join(", ") : "none"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="hint">
          The path is a smooth curve through your points (centripetal Catmull-Rom): it never loops, but can bulge slightly past a sharp corner. Stiff
          pieces are sized as a box with both ends on the centre line, which is on the safe side for rounded ones.
        </p>
      </div>

      <details className="card" open>
        <summary>Robot, second exit and speed settings</summary>
        <div className="rp-fields">
          <Field label="Frame length (in)">
            <Num value={design.robot.frameLengthIn} step={0.5} onChange={(v) => robot({ frameLengthIn: clamp(v, 10, 48) })} />
          </Field>
          <Field label="Frame height (in)">
            <Num value={design.robot.frameHeightIn} step={0.5} onChange={(v) => robot({ frameHeightIn: clamp(v, 2, 90) })} />
          </Field>
          <Field label="Height limit (in)">
            <Num value={design.robot.maxHeightIn} step={0.5} onChange={(v) => robot({ maxHeightIn: clamp(v, 5, 90) })} />
          </Field>
          <Field label="Frame rail underside (in)">
            <Num value={design.robot.railBottomIn} step={0.25} onChange={(v) => robot({ railBottomIn: clamp(v, 0, 20) })} />
          </Field>
          <Field label="Bumper bottom (in)">
            <Num value={design.robot.bumperBottomIn} step={0.25} onChange={(v) => robot({ bumperBottomIn: clamp(v, 0, 20) })} />
          </Field>
          <Field label="Bumper top (in)">
            <Num value={design.robot.bumperTopIn} step={0.25} onChange={(v) => robot({ bumperTopIn: clamp(v, 1, 30) })} />
          </Field>
          <Field label="Bumper depth (in)">
            <Num value={design.robot.bumperDepthIn} step={0.25} onChange={(v) => robot({ bumperDepthIn: clamp(v, 0, 8) })} />
          </Field>
          <label className="rp-check">
            <input type="checkbox" checked={design.robot.frontRailCut} onChange={(e) => robot({ frontRailCut: e.target.checked })} />
            Front rail is cut away for the intake
          </label>
          <Field label="Speed lost to load and slip (%)">
            <Num value={Math.round(design.slip * 100)} step={5} min={0} max={80} onChange={(v) => patch({ slip: clamp(v, 0, 80) / 100 })} />
          </Field>
          {design.amp.length > 0 && (
            <Field label="Amp: back up from the fork first (in)">
              <Num value={design.backUpIn} step={0.5} min={0} max={30} onChange={(v) => patch({ backUpIn: clamp(v, 0, 30) })} />
            </Field>
          )}
        </div>
        <button
          onClick={() => {
            if (design.amp.length) {
              change((d) => ({ ...d, amp: [], backUpIn: 0 }));
              setView("shooter");
            } else {
              change((d) => {
                const fork = d.trunk[d.trunk.length - 1]!;
                return { ...d, amp: [{ x: clamp(fork.x - 4, -40, 40), y: clamp(fork.y + 6, -2, 80) }, { x: clamp(fork.x - 10, -40, 40), y: clamp(fork.y + 9, -2, 80) }] };
              });
            }
            setSelection(null);
          }}
        >
          {design.amp.length ? "Remove the second exit" : "Add a second exit (amp / place)"}
        </button>
      </details>

      <div className="card">
        <h2>Export</h2>
        <p className="muted">A dimensioned drawing to print, or a DXF to bring into CAD. Rollers, both paths and belts are on their own layers.</p>
        <DrawingExport spec={() => pathDrawingSpec(design, analyzeRollerPath(design))} />
        <p className="hint">The practice layouts were made for this tool. They are not copies of a real robot.</p>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}
