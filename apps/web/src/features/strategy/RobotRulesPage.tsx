import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { checkLimit, rectPerimeterIn, type RobotLimit } from "@frckickoff/shared";
import { useTRPC } from "../../lib/trpc";
import { Frame } from "./Frame";
import { NumInput, fmt } from "./fields";

export function RobotRulesPage() {
  return (
    <Frame
      title="Robot rules checker"
      workspaceBar={false}
      lede="Type your robot's numbers and see right away which ones are over a limit. The rule number is shown with every result, so you can look it up in the manual."
      footer="A quick check, not an inspection. The limits come from the game data file for the current game. Measure the real robot, with the tools the inspector uses, before an event."
    >
      {() => <Rules />}
    </Frame>
  );
}

function Rules() {
  const trpc = useTRPC();
  const { data: game, error } = useQuery(trpc.game.current.queryOptions());
  const [values, setValues] = useState<Record<string, number | null>>({});
  const [len, setLen] = useState<number | null>(null);
  const [wid, setWid] = useState<number | null>(null);

  const limits = game?.robotLimits ?? [];
  const results = useMemo(() => limits.map((l) => checkLimit(l, values[l.id] ?? null)), [limits, values]);
  if (error) return <p className="error">Could not load the game data: {error.message}</p>;
  if (!game) return <p className="muted">Loading…</p>;
  if (limits.length === 0) {
    return <div className="card st-empty">The robot limits for {game.year} ({game.gameName}) are not loaded yet. They are added from the manual on kickoff day.</div>;
  }

  const over = results.filter((r) => r.status === "over");
  const filled = results.filter((r) => r.status !== "empty");
  const set = (id: RobotLimit["id"], v: number | null) => setValues((prev) => ({ ...prev, [id]: v }));
  const unitOf = (l: RobotLimit) => l.unit;

  return (
    <>
      <p className="muted st-small">
        Not sure of the weight? Add it up in the <Link to="/simulate?tool=weight">Weight &amp; CG calculator</Link>.
      </p>
      <div className="card st-sticky" role="status" aria-live="polite">
        {filled.length === 0 ? (
          <span className="muted">Type a number below to start.</span>
        ) : over.length === 0 ? (
          <span className="st-result st-pass">
            Everything you entered is within the limits ({filled.length} of {results.length} checked).
          </span>
        ) : (
          <span className="st-result st-fail">
            Over the limit: {over.map((o) => `${o.limit.label.split(" (")[0]} (${o.limit.rule})`).join(", ")}
          </span>
        )}
        <div className="muted st-small">
          {game.gameName} {game.year} manual
        </div>
      </div>

      <div className="card">
        <h3>Frame perimeter helper</h3>
        <p className="muted st-small" style={{ marginTop: 0 }}>
          For a rectangular frame, type the length and width of the frame (no bumpers). The perimeter is 2 × (length + width).
        </p>
        <div className="st-grid">
          <div className="field">
            <label>Frame length (in)</label>
            <NumInput ariaLabel="Frame length in inches" min={0} max={200} value={len} onCommit={setLen} />
          </div>
          <div className="field">
            <label>Frame width (in)</label>
            <NumInput ariaLabel="Frame width in inches" min={0} max={200} value={wid} onCommit={setWid} />
          </div>
          <div>
            <button disabled={len === null || wid === null} onClick={() => len !== null && wid !== null && set("perimeter", rectPerimeterIn(len, wid))}>
              Use {len !== null && wid !== null ? fmt(rectPerimeterIn(len, wid)) : "—"} in as the perimeter
            </button>
          </div>
        </div>
      </div>

      <div className="st-list">
        {results.map((r) => (
          <div key={r.limit.id} className={`st-row ${r.status === "pass" ? "st-done" : r.status === "over" ? "st-bad" : ""}`}>
            <div className="st-head">
              <div>
                <strong>{r.limit.label}</strong>
                <div className="muted st-small">
                  {r.limit.type === "max" ? "At most" : "At least"} {r.limit.limit} {unitOf(r.limit)} · rule <strong>{r.limit.rule}</strong> (manual page {r.limit.page})
                </div>
              </div>
            </div>
            <div className="st-grid">
              <div className="field">
                <label>Your robot ({r.limit.unit})</label>
                <NumInput ariaLabel={`${r.limit.label} in ${r.limit.unit}`} min={0} max={1000} step={0.01} value={values[r.limit.id] ?? null} onCommit={(v) => set(r.limit.id, v)} />
              </div>
              <div>
                {r.status === "empty" && <span className="muted">Not entered</span>}
                {r.status === "pass" && (
                  <span className="st-pass">
                    Pass ({r.limit.rule}) · {fmt(r.margin ?? 0, 2)} {r.limit.unit} {r.limit.type === "max" ? "to spare" : "above the minimum"}
                  </span>
                )}
                {r.status === "over" && (
                  <span className="st-fail">
                    Over the limit ({r.limit.rule}) · {r.limit.type === "max" ? "too much by" : "too low by"} {fmt(-(r.margin ?? 0), 2)} {r.limit.unit}
                  </span>
                )}
              </div>
            </div>
            <span className="muted st-small">{r.limit.help}</span>
          </div>
        ))}
      </div>
    </>
  );
}
