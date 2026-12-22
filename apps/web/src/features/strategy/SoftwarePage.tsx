import { SOFTWARE_STAGES, type SoftwareStage } from "@frckickoff/shared";
import { EditText } from "../kickoff/EditText";
import { ApiError, Frame } from "./Frame";
import { useStrategy, type SItem, type StrategyApi } from "./useStrategy";

const SUGGESTED = ["Drivetrain", "Intake", "Shooter", "Climber"];

export function SoftwarePage() {
  return (
    <Frame
      title="Software milestones"
      lede="For each subsystem, tick off how far the code has come: it moves by hand, the limits are set, the closed loop is tuned, it runs automatically, and the driver has tried it."
      footer="The steps go in order, but you can tick any of them."
    >
      {(workspace) => <Software workspace={workspace} />}
    </Frame>
  );
}

function Software({ workspace }: { workspace: string }) {
  const api = useStrategy(workspace, ["softwareSub"]);
  const subs = api.of("softwareSub");
  const total = subs.length * SOFTWARE_STAGES.length;
  const done = subs.reduce((n, s) => n + s.data.done.length, 0);
  const have = new Set(subs.map((s) => s.data.subsystem.trim().toLowerCase()));
  const add = (subsystem: string) => api.create({ kind: "softwareSub", subsystem, done: [], owner: "", note: "" });
  return (
    <>
      <div className="st-bar">
        <button className="primary" onClick={() => add("")}>
          Add a subsystem
        </button>
        {SUGGESTED.filter((s) => !have.has(s.toLowerCase())).map((s) => (
          <button key={s} onClick={() => add(s)}>
            + {s}
          </button>
        ))}
        <span className="st-grow muted st-small">{total ? `${done} of ${total} steps done` : ""}</span>
      </div>
      <ApiError api={api} />
      {api.loading ? (
        <p className="muted">Loading…</p>
      ) : subs.length === 0 ? (
        <div className="card st-empty">No subsystems yet.</div>
      ) : (
        <div className="st-list">
          {subs.map((s) => (
            <SubRow key={s.id} item={s} api={api} />
          ))}
        </div>
      )}
    </>
  );
}

function SubRow({ item, api }: { item: SItem<"softwareSub">; api: StrategyApi }) {
  const d = item.data;
  const toggle = (stage: SoftwareStage, on: boolean) => api.update(item, { done: on ? [...new Set([...d.done, stage])] : d.done.filter((s) => s !== stage) });
  const complete = d.done.length === SOFTWARE_STAGES.length;
  return (
    <div className={`st-row ${complete ? "st-done" : ""}`}>
      <div className="st-head">
        <EditText value={d.subsystem} onCommit={(subsystem) => api.update(item, { subsystem })} placeholder="Subsystem name" />
        <button className="icon-btn" aria-label="Delete subsystem" onClick={() => api.remove(item.id)}>
          ×
        </button>
      </div>
      <div className="st-stages">
        {SOFTWARE_STAGES.map((s) => (
          <label key={s.id} className="st-check">
            <input type="checkbox" checked={d.done.includes(s.id)} onChange={(e) => toggle(s.id, e.target.checked)} />
            <span>{s.label}</span>
          </label>
        ))}
      </div>
      <div className="st-grid">
        <div className="field">
          <label>Owner (first name)</label>
          <EditText value={d.owner} onCommit={(owner) => api.update(item, { owner })} placeholder="First name" />
        </div>
        <div className="field" style={{ gridColumn: "span 2" }}>
          <label>Notes</label>
          <EditText autoGrow value={d.note} onCommit={(note) => api.update(item, { note })} placeholder="What's blocking it?" />
        </div>
      </div>
    </div>
  );
}
