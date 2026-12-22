import { SUBTEAMS, type Subteam } from "@frckickoff/shared";
import { useState } from "react";
import { EditText } from "../kickoff/EditText";
import { ApiError, Frame } from "./Frame";
import { useStrategy, type SItem, type StrategyApi } from "./useStrategy";

export function UpdatesPage() {
  return (
    <Frame
      title="FIRST team updates"
      lede="A list of the official Team Updates this season. Add each one by hand when it comes out: its number, date, link and what changed. Then each subteam ticks that they have read it."
      footer="Nothing here is copied automatically from FIRST's site. Check the real Team Update before you rely on this summary."
    >
      {(workspace) => <Updates workspace={workspace} />}
    </Frame>
  );
}

const isWeb = (s: string): boolean => /^https?:\/\/[^\s]+$/i.test(s);

function Updates({ workspace }: { workspace: string }) {
  const api = useStrategy(workspace, ["update"]);
  const updates = [...api.of("update")].sort((a, b) => b.data.date.localeCompare(a.data.date) || b.data.number.localeCompare(a.data.number, undefined, { numeric: true }));
  const unread = (t: Subteam) => updates.filter((u) => u.data.affects.includes(t) && !u.data.readBy.includes(t)).length;
  return (
    <>
      <div className="st-bar">
        <button className="primary" onClick={() => api.create({ kind: "update", number: "", date: "", link: "", summary: "", affects: [], readBy: [] })}>
          Add a team update
        </button>
      </div>
      {updates.length > 0 && (
        <div className="card">
          <strong>Not read yet:</strong>{" "}
          {SUBTEAMS.map((t) => (
            <span key={t.id} className="badge" style={{ marginRight: 6 }}>
              {t.label}: {unread(t.id)}
            </span>
          ))}
        </div>
      )}
      <ApiError api={api} />
      {api.loading ? (
        <p className="muted">Loading…</p>
      ) : updates.length === 0 ? (
        <div className="card st-empty">No team updates yet.</div>
      ) : (
        <div className="st-list">
          {updates.map((u) => (
            <UpdateRow key={u.id} item={u} api={api} />
          ))}
        </div>
      )}
    </>
  );
}

function UpdateRow({ item, api }: { item: SItem<"update">; api: StrategyApi }) {
  const d = item.data;
  const toggle = (key: "affects" | "readBy", t: Subteam, on: boolean) => api.update(item, { [key]: on ? [...new Set([...d[key], t])] : d[key].filter((x) => x !== t) });
  const [linkProblem, setLinkProblem] = useState(false);
  const allRead = d.affects.length > 0 && d.affects.every((t) => d.readBy.includes(t));
  return (
    <div className={`st-row ${allRead ? "st-done" : ""}`}>
      <div className="st-head">
        <div className="st-grid">
          <div className="field">
            <label>Update number</label>
            <EditText value={d.number} onCommit={(number) => api.update(item, { number })} placeholder="e.g. 03" />
          </div>
          <div className="field">
            <label>Date</label>
            <input type="date" value={d.date} onChange={(e) => api.update(item, { date: e.target.value })} />
          </div>
          <div className="field" style={{ gridColumn: "span 2" }}>
            <label>Link</label>
            <EditText value={d.link} onCommit={(raw) => {
                const link = raw.trim();
                if (link === "" || isWeb(link)) {
                  setLinkProblem(false);
                  api.update(item, { link });
                } else setLinkProblem(true);
              }} placeholder="https://…" />
          </div>
        </div>
        <button className="icon-btn" aria-label="Delete update" onClick={() => window.confirm("Delete this update?") && api.remove(item.id)}>
          ×
        </button>
      </div>
      {linkProblem && <span className="error">The link has to start with http:// or https:// (this one was not saved).</span>}
      {d.link && isWeb(d.link) && (
        <a href={d.link} target="_blank" rel="noopener noreferrer">
          Open the update
        </a>
      )}
      <div className="field">
        <label>What changed</label>
        <EditText autoGrow value={d.summary} onCommit={(summary) => api.update(item, { summary })} placeholder="Short summary in your own words" />
      </div>
      <div className="st-grid">
        <div>
          <label>Affects</label>
          {SUBTEAMS.map((t) => (
            <label key={t.id} className="st-check">
              <input type="checkbox" checked={d.affects.includes(t.id)} onChange={(e) => toggle("affects", t.id, e.target.checked)} />
              <span>{t.label}</span>
            </label>
          ))}
        </div>
        <div>
          <label>We have read it</label>
          {SUBTEAMS.map((t) => (
            <label key={t.id} className={`st-check ${d.affects.includes(t.id) ? "" : "st-dim"}`}>
              <input type="checkbox" checked={d.readBy.includes(t.id)} onChange={(e) => toggle("readBy", t.id, e.target.checked)} />
              <span>{t.label}</span>
            </label>
          ))}
        </div>
      </div>
    </div>
  );
}
