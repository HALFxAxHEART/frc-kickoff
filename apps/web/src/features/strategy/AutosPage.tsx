import { useState } from "react";
import { autoReliability } from "@frckickoff/shared";
import { EditText } from "../kickoff/EditText";
import { ApiError, Frame } from "./Frame";
import { NumInput, fmt, todayIso } from "./fields";
import { useStrategy, type SItem, type StrategyApi } from "./useStrategy";

export function AutosPage() {
  return (
    <Frame
      title="Autonomous routines"
      lede="One card per auto: what it does step by step, how many points it should score, and every test run. Reliability is passes divided by runs, so an auto that only works sometimes shows up before a match."
      footer="Reliability counts every logged run. The last-5 number shows whether a fix helped. An auto under about 80% on the practice field is risky to run in a match."
    >
      {(workspace) => <Autos workspace={workspace} />}
    </Frame>
  );
}

function Autos({ workspace }: { workspace: string }) {
  const api = useStrategy(workspace, ["auto"]);
  const autos = api.of("auto");
  return (
    <>
      <div className="st-bar">
        <button className="primary" onClick={() => api.create({ kind: "auto", name: "", steps: "", expectedPoints: null, runs: [] })}>
          Add an auto
        </button>
      </div>
      <ApiError api={api} />
      {api.loading ? (
        <p className="muted">Loading…</p>
      ) : autos.length === 0 ? (
        <div className="card st-empty">No autos yet.</div>
      ) : (
        <div className="st-list">
          {autos.map((a) => (
            <AutoCard key={a.id} item={a} api={api} />
          ))}
        </div>
      )}
    </>
  );
}

function AutoCard({ item, api }: { item: SItem<"auto">; api: StrategyApi }) {
  const d = item.data;
  const rel = autoReliability(d.runs);
  const [note, setNote] = useState("");
  const [date, setDate] = useState(todayIso());
  const [error, setError] = useState("");

  function addRun(result: "pass" | "fail") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setError("Pick a date first.");
      return;
    }
    setError("");
    api.update(item, { runs: [...d.runs, { date, result, note: note.trim().slice(0, 200) }] });
    setNote("");
  }

  const tone = rel.pct === null ? "" : rel.pct >= 80 ? "st-done" : rel.pct < 50 ? "st-bad" : "st-warn";
  return (
    <div className={`st-row ${tone}`}>
      <div className="st-head">
        <EditText value={d.name} onCommit={(name) => api.update(item, { name })} placeholder="Auto name, e.g. Center 3 piece" />
        <button className="icon-btn" aria-label="Delete auto" onClick={() => api.remove(item.id)}>
          ×
        </button>
      </div>
      <div className="st-grid">
        <div className="field">
          <label>Expected points</label>
          <NumInput ariaLabel="Expected points" min={0} max={9999} value={d.expectedPoints} onCommit={(expectedPoints) => api.update(item, { expectedPoints })} />
        </div>
        <div>
          <div className="muted st-small">Reliability</div>
          <div className="st-big">{rel.pct === null ? "—" : `${fmt(rel.pct, 0)}%`}</div>
          <div className="muted st-small">
            {rel.passes} of {rel.runs} runs{rel.recentPct !== null && rel.runs > 5 ? `. Last 5: ${fmt(rel.recentPct, 0)}%` : ""}
          </div>
        </div>
        <div>
          <div className="muted st-small">Expected × reliability</div>
          <div className="st-big">{d.expectedPoints !== null && rel.pct !== null ? fmt((d.expectedPoints * rel.pct) / 100, 1) : "—"}</div>
          <div className="muted st-small">points per match</div>
        </div>
      </div>
      {rel.pct !== null && (
        <div className="st-bar-track" aria-hidden="true">
          <div className={`st-bar-fill ${rel.pct >= 80 ? "good" : rel.pct < 50 ? "bad" : ""}`} style={{ width: `${rel.pct}%` }} />
        </div>
      )}
      <div className="field">
        <label>Steps</label>
        <EditText multiline rows={3} value={d.steps} onCommit={(steps) => api.update(item, { steps })} placeholder={"1. Drive to the first piece\n2. Intake and shoot…"} />
      </div>
      <details>
        <summary>Test runs ({d.runs.length})</summary>
        <div className="st-list" style={{ marginTop: 8 }}>
          <div className="st-grid">
            <div className="field">
              <label>Date</label>
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="field" style={{ gridColumn: "span 2" }}>
              <label>What happened (optional)</label>
              <input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="e.g. missed the second piece" />
            </div>
            <div className="st-inline">
              <button className="primary" onClick={() => addRun("pass")}>
                Pass
              </button>
              <button className="danger" onClick={() => addRun("fail")}>
                Fail
              </button>
            </div>
          </div>
          {error && <span className="error">{error}</span>}
          {[...d.runs]
            .map((r, i) => ({ r, i }))
            .sort((a, b) => b.r.date.localeCompare(a.r.date) || b.i - a.i)
            .map(({ r, i }) => (
              <div key={i} className="st-head st-small">
                <span>
                  {r.date} · <span className={r.result === "pass" ? "st-pass" : "st-fail"}>{r.result === "pass" ? "Pass" : "Fail"}</span>
                  {r.note ? ` · ${r.note}` : ""}
                </span>
                <button className="icon-btn" aria-label="Delete run" onClick={() => api.update(item, { runs: d.runs.filter((_, j) => j !== i) })}>
                  ×
                </button>
              </div>
            ))}
        </div>
      </details>
    </div>
  );
}
