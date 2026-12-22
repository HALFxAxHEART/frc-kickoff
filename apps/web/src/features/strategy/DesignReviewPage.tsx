import { useState } from "react";
import { DESIGN_REVIEW_GROUPS, DESIGN_REVIEW_ITEM_IDS, DESIGN_REVIEW_SOURCE } from "@frckickoff/shared";
import { EditText } from "../kickoff/EditText";
import { ApiError, Frame } from "./Frame";
import { todayIso } from "./fields";
import { useStrategy, type SItem, type StrategyApi } from "./useStrategy";

const SUGGESTED = ["Drivetrain", "Intake", "Shooter", "Climber"];

export function DesignReviewPage() {
  return (
    <Frame
      title="Design review"
      lede="One checklist per subsystem, to finish before parts are released for cutting or ordering. When every box is ticked, a mentor signs off with their first name."
      footer={`Checklist items come from ${DESIGN_REVIEW_SOURCE}, section 7 ("Before every design review") plus the rules in sections 1 to 6. If a rule there changes, the checklist here has to be edited in the code.`}
    >
      {(workspace) => <Reviews workspace={workspace} />}
    </Frame>
  );
}

function Reviews({ workspace }: { workspace: string }) {
  const api = useStrategy(workspace, ["review"]);
  const reviews = api.of("review");
  const have = new Set(reviews.map((r) => r.data.subsystem.trim().toLowerCase()));
  const add = (subsystem: string) => api.create({ kind: "review", subsystem, checked: [], signoff: "", signoffDate: "" });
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
      </div>
      <ApiError api={api} />
      {api.loading ? (
        <p className="muted">Loading…</p>
      ) : reviews.length === 0 ? (
        <div className="card st-empty">No subsystems yet.</div>
      ) : (
        <div className="st-list">
          {reviews.map((r) => (
            <ReviewCard key={r.id} item={r} api={api} />
          ))}
        </div>
      )}
    </>
  );
}

function ReviewCard({ item, api }: { item: SItem<"review">; api: StrategyApi }) {
  const d = item.data;
  const total = DESIGN_REVIEW_ITEM_IDS.length;
  const done = DESIGN_REVIEW_ITEM_IDS.filter((id) => d.checked.includes(id)).length;
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const signed = d.signoff !== "";
  const toggle = (id: string, on: boolean) => api.update(item, { checked: on ? [...new Set([...d.checked, id])] : d.checked.filter((x) => x !== id) });

  function sign() {
    const first = name.trim();
    if (!first) {
      setError("Type the mentor's first name to sign.");
      return;
    }
    setError("");
    api.update(item, { signoff: first, signoffDate: todayIso() });
    setName("");
  }

  return (
    <div className={`st-row ${signed && done === total ? "st-done" : signed ? "st-warn" : ""}`}>
      <div className="st-head">
        <EditText value={d.subsystem} onCommit={(subsystem) => api.update(item, { subsystem })} placeholder="Subsystem name" />
        <button className="icon-btn" aria-label="Delete review" onClick={() => window.confirm("Delete this review and its ticks?") && api.remove(item.id)}>
          ×
        </button>
      </div>
      <div className="st-bar-track" aria-hidden="true">
        <div className={`st-bar-fill ${done === total ? "good" : ""}`} style={{ width: `${(done / total) * 100}%` }} />
      </div>
      <div className="muted st-small">
        {done} of {total} ticked
      </div>
      {DESIGN_REVIEW_GROUPS.map((g, gi) => {
        const gDone = g.items.filter((i) => d.checked.includes(i.id)).length;
        return (
          <details key={g.id} open={gi === 0}>
            <summary>
              {g.title} ({gDone}/{g.items.length}) <span className="muted st-small">CAD standards §{g.section}</span>
            </summary>
            {g.items.map((i) => (
              <label key={i.id} className="st-check">
                <input type="checkbox" checked={d.checked.includes(i.id)} onChange={(e) => toggle(i.id, e.target.checked)} />
                <span>{i.text}</span>
              </label>
            ))}
          </details>
        );
      })}
      <div>
        {signed ? (
          <div className="st-head">
            <span>
              Signed off by <strong>{d.signoff}</strong> on {d.signoffDate}
              {done < total && <span className="st-fail"> with {total - done} items not ticked</span>}
            </span>
            <button onClick={() => api.update(item, { signoff: "", signoffDate: "" })}>Remove sign-off</button>
          </div>
        ) : (
          <>
            <div className="st-inline">
              <input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="Mentor first name" aria-label="Mentor first name" />
              <button className="primary" onClick={sign}>
                Sign off
              </button>
            </div>
            {done < total && <span className="muted st-small">{total - done} items are not ticked yet. A sign-off with open items is marked as such.</span>}
            {error && <div className="error">{error}</div>}
          </>
        )}
      </div>
    </div>
  );
}
