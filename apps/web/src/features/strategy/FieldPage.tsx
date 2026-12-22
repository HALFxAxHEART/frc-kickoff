import { useState, type MouseEvent } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { pathStats, teleopSeconds, type FieldMap, type GameBreakdown, type PathPoint } from "@frckickoff/shared";
import { useTRPC } from "../../lib/trpc";
import { ApiError, Frame } from "./Frame";
import { NumInput, fmt } from "./fields";
import { useStrategy, type StrategyApi } from "./useStrategy";

export function FieldPage() {
  return (
    <Frame
      title="Field map"
      lede="Tap the field to drop path points. The page adds up the distance and works out the travel time for the top speed and acceleration you type. Save paths by name, or send one to the Cycle Time page."
      footer="The drive time assumes the robot speeds up and brakes at the same rate and drives in straight lines between points. It does not model turning, other robots or the bumps."
    >
      {(workspace) => <Field workspace={workspace} />}
    </Frame>
  );
}

function Field({ workspace }: { workspace: string }) {
  const trpc = useTRPC();
  const { data: game, error } = useQuery(trpc.game.current.queryOptions());
  const api = useStrategy(workspace, ["fieldPath"]);
  if (error) return <p className="error">Could not load the game data: {error.message}</p>;
  if (!game) return <p className="muted">Loading…</p>;
  if (!game.fieldMap) {
    return <div className="card st-empty">The field drawing for {game.year} is not loaded yet. It is added on kickoff day.</div>;
  }
  return (
    <>
      <ApiError api={api} />
      <Editor game={game} map={game.fieldMap} api={api} />
    </>
  );
}

type Leg = "both" | "pickup" | "score";
const PAD = 20;

function Editor({ game, map, api }: { game: GameBreakdown; map: FieldMap; api: StrategyApi }) {
  const trpc = useTRPC();
  const [points, setPoints] = useState<PathPoint[]>([]);
  const [name, setName] = useState("");
  const [loadedId, setLoadedId] = useState<string | null>(null);
  const [speed, setSpeed] = useState<number>(12);
  const [accel, setAccel] = useState<number>(15);
  const [stops, setStops] = useState(false);
  const [leg, setLeg] = useState<Leg>("both");
  const [sent, setSent] = useState("");
  const [saveError, setSaveError] = useState("");
  const [zoom, setZoom] = useState(1);

  const stats = pathStats(points, speed, accel, stops);
  const arrives = Number.isFinite(stats.seconds);
  const saved = api.of("fieldPath");

  function tap(e: MouseEvent<SVGSVGElement>) {
    const svg = e.currentTarget;
    const rect = svg.getBoundingClientRect();
    const vbW = map.lengthIn + PAD * 2;
    const vbH = map.widthIn + PAD * 2;
    const x = ((e.clientX - rect.left) / rect.width) * vbW - PAD;
    const y = ((e.clientY - rect.top) / rect.height) * vbH - PAD;
    if (x < 0 || y < 0 || x > map.lengthIn || y > map.widthIn) return;
    setPoints((p) => [...p, { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 }]);
    setSent("");
  }

  async function save() {
    setSaveError("");
    const trimmed = name.trim();
    if (!trimmed) {
      setSaveError("Give the path a name first.");
      return;
    }
    if (points.length < 2) {
      setSaveError("A path needs at least two points.");
      return;
    }
    const data = { kind: "fieldPath" as const, name: trimmed, points, topSpeedFps: speed, accelFps2: accel, stopAtPoints: stops };
    const existing = saved.find((s) => s.id === loadedId);
    if (existing) api.update(existing, data);
    else {
      const row = await api.create(data);
      if (row) setLoadedId(row.id);
    }
  }

  const sendMutation = useMutation(trpc.cycleScenarios.create.mutationOptions());
  const action = game.scoringActions.find((a) => a.cycleable);
  function send() {
    if (!action || !arrives) return;
    const t = Math.round(stats.seconds * 100) / 100;
    sendMutation.mutate(
      {
        name: `Path: ${name.trim() || "untitled"}`,
        gameYear: game.year,
        scoringActionId: action.id,
        phaseTimes: {
          travelToPickupSeconds: leg === "score" ? 1.5 : t,
          pickupSeconds: 1,
          travelToScoreSeconds: leg === "pickup" ? 1.5 : t,
          scoreSeconds: 1,
          errorMarginSeconds: 0.5,
        },
        budgetSeconds: Math.round(teleopSeconds(game)),
        startupSeconds: 3,
        pointsPerPiece: Math.round(action.pointsTeleop ?? action.pointsAuto ?? 1),
        notes: `From the field map: ${fmt(stats.lengthIn / 12)} ft at ${speed} ft/s top speed, ${accel} ft/s² acceleration. The other leg and the pickup/score times are defaults.`,
      },
      { onSuccess: () => setSent(`Sent. Open Cycle Time to see "Path: ${name.trim() || "untitled"}".`) },
    );
  }

  const vbW = map.lengthIn + PAD * 2;
  const vbH = map.widthIn + PAD * 2;
  // Dots stay about 9px across the screen at every zoom (the drawing is scaled to the page width).
  const dotR = Math.round(16 / zoom);
  return (
    <>
      <div className="st-field-zoom" role="group" aria-label="Field zoom">
        <span className="muted">Zoom</span>
        {[1, 2, 3].map((z) => (
          <button key={z} type="button" className={zoom === z ? "active" : ""} aria-pressed={zoom === z} onClick={() => setZoom(z)}>
            {z === 1 ? "Fit" : `${z}×`}
          </button>
        ))}
      </div>
      <div className={"st-field-wrap" + (zoom > 1 ? " zoomed" : "")}>
        <svg className="st-field-svg" style={{ width: `${zoom * 100}%` }} viewBox={`0 0 ${vbW} ${vbH}`} role="img" aria-label="Top-down field map. Tap to add path points." onClick={tap}>
          <g transform={`translate(${PAD} ${PAD})`}>
            <rect className="st-field-bg" x={0} y={0} width={map.lengthIn} height={map.widthIn} />
            <line className="st-field-line" x1={map.lengthIn / 2} y1={0} x2={map.lengthIn / 2} y2={map.widthIn} />
            {map.elements.map((el) => (
              <g key={el.id}>
                <rect className={`st-el-${el.tone}`} x={el.x} y={el.y} width={el.w} height={el.h} />
                {el.tone === "hub" && (
                  <text className="st-el-label" x={el.x + el.w / 2} y={el.y + el.h / 2 + 4}>
                    {el.label}
                  </text>
                )}
              </g>
            ))}
            {points.length > 1 && <polyline className="st-path" points={points.map((p) => `${p.x},${p.y}`).join(" ")} />}
            {points.map((p, i) => (
              <g key={i}>
                <circle className="st-path-dot" cx={p.x} cy={p.y} r={dotR} />
                <text className="st-path-num" x={p.x} y={p.y + dotR * 0.45} style={{ fontSize: dotR * 1.2 }}>
                  {i + 1}
                </text>
              </g>
            ))}
            <text className="st-ruler" x={map.lengthIn / 2} y={map.widthIn + 15}>
              {map.lengthIn} in long × {map.widthIn} in wide
            </text>
          </g>
        </svg>
      </div>
      {zoom > 1 && <p className="muted st-field-hint">Zoomed in: drag the field sideways to see the rest. Tap to add a point.</p>}
      <p className="muted st-small">
        Gold = hub, red = bump, purple = trench. {map.leftOut.join(" ")}
      </p>

      <div className="card">
        <div className="st-grid">
          <div className="field">
            <label>Top speed (ft/s)</label>
            <NumInput ariaLabel="Top speed in feet per second" min={0} max={50} value={speed} onCommit={(v) => setSpeed(v ?? 0)} />
          </div>
          <div className="field">
            <label>Acceleration (ft/s²)</label>
            <NumInput ariaLabel="Acceleration in feet per second squared" min={0} max={200} value={accel} onCommit={(v) => setAccel(v ?? 0)} />
          </div>
          <div>
            <div className="muted st-small">Path length</div>
            <div className="st-big">{fmt(stats.lengthIn / 12)} ft</div>
            <div className="muted st-small">{fmt(stats.lengthIn, 0)} in, {points.length} points</div>
          </div>
          <div>
            <div className="muted st-small">Travel time</div>
            <div className="st-big">{arrives ? `${fmt(stats.seconds, 2)} s` : "never"}</div>
            <div className="muted st-small">{!arrives ? "speed and acceleration must be above 0" : points.length < 2 ? "tap two or more points" : stats.cruised ? "reaches top speed" : "too short to reach top speed"}</div>
          </div>
        </div>
        <label className="st-check">
          <input type="checkbox" checked={stops} onChange={(e) => setStops(e.target.checked)} />
          <span>Stop at every point (slower, safer guess). Off = one smooth move.</span>
        </label>
        <div className="st-bar">
          <button onClick={() => setPoints((p) => p.slice(0, -1))} disabled={!points.length}>
            Undo last point
          </button>
          <button
            onClick={() => {
              setPoints([]);
              setLoadedId(null);
              setSent("");
            }}
            disabled={!points.length}
          >
            Clear
          </button>
        </div>
      </div>

      <div className="card">
        <h3>Save this path</h3>
        <div className="st-inline">
          <input value={name} maxLength={200} onChange={(e) => setName(e.target.value)} placeholder="Path name, e.g. Start to depot" aria-label="Path name" />
          <button className="primary" onClick={() => void save()}>
            {loadedId ? "Update" : "Save"}
          </button>
        </div>
        {saveError && <p className="error">{saveError}</p>}
        <h3 style={{ marginTop: 14 }}>Send to Cycle Time</h3>
        <div className="st-inline">
          <select value={leg} onChange={(e) => setLeg(e.target.value === "pickup" ? "pickup" : e.target.value === "score" ? "score" : "both")} aria-label="Which leg of the cycle this path is">
            <option value="both">Use it for both legs (pickup and score)</option>
            <option value="pickup">Use it for the drive to the pickup</option>
            <option value="score">Use it for the drive to score</option>
          </select>
          <button disabled={!arrives || points.length < 2 || !action || sendMutation.isPending} onClick={send}>
            Send
          </button>
        </div>
        {sendMutation.error && <p className="error">{sendMutation.error.message}</p>}
        {sent && (
          <p className="st-pass">
            {sent} <Link to="/cycle-time">Open Cycle Time</Link>
          </p>
        )}
      </div>

      {saved.length > 0 && (
        <div className="card">
          <h3>Saved paths</h3>
          <div className="st-list">
            {saved.map((s) => {
              const st = pathStats(s.data.points, s.data.topSpeedFps, s.data.accelFps2, s.data.stopAtPoints);
              return (
                <div key={s.id} className="st-head st-small">
                  <span>
                    <strong>{s.data.name}</strong> · {fmt(st.lengthIn / 12)} ft · {Number.isFinite(st.seconds) ? `${fmt(st.seconds, 2)} s` : "no speed set"}
                  </span>
                  <span className="st-inline">
                    <button
                      onClick={() => {
                        setPoints(s.data.points);
                        setName(s.data.name);
                        setSpeed(s.data.topSpeedFps);
                        setAccel(s.data.accelFps2);
                        setStops(s.data.stopAtPoints);
                        setLoadedId(s.id);
                        setSent("");
                      }}
                    >
                      Open
                    </button>
                    <button
                      className="danger"
                      aria-label={`Delete ${s.data.name}`}
                      onClick={() => {
                        if (window.confirm(`Delete "${s.data.name}"?`)) {
                          api.remove(s.id);
                          if (loadedId === s.id) setLoadedId(null);
                        }
                      }}
                    >
                      Delete
                    </button>
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
      <p className="source-note">{map.sourceNote}</p>
    </>
  );
}
