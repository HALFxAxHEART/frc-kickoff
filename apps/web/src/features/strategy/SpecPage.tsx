import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import type { Priority, SpecStatus } from "@frckickoff/shared";
import { useTRPC } from "../../lib/trpc";
import { EditText } from "../kickoff/EditText";
import { ApiError, Frame } from "./Frame";
import { NumInput } from "./fields";
import { useStrategy, type SItem, type StrategyApi } from "./useStrategy";

const PRIORITIES: { id: Priority; label: string }[] = [
  { id: "must", label: "Must" },
  { id: "should", label: "Should" },
  { id: "could", label: "Could" },
];
const STATUSES: { id: SpecStatus; label: string }[] = [
  { id: "notStarted", label: "Not started" },
  { id: "prototyped", label: "Prototyped" },
  { id: "proven", label: "Proven on robot" },
];
const ORDER: Record<Priority, number> = { must: 0, should: 1, could: 2 };

export function SpecPage() {
  return (
    <Frame
      title="Robot spec"
      lede="Turn the Robot Will Do list into numbers you can test. Each line says what the robot must do, how much (a target number and a unit), how we will test it, and how far along it is."
      footer="Must = the robot is not done without it. Should = we want it. Could = only if there is time. Status moves from not started to prototyped to proven on the robot."
    >
      {(workspace) => <Spec workspace={workspace} />}
    </Frame>
  );
}

function Spec({ workspace }: { workspace: string }) {
  const api = useStrategy(workspace, ["spec"]);
  const trpc = useTRPC();
  const [note, setNote] = useState("");
  const importMutation = useMutation(
    trpc.strategy.importWillDo.mutationOptions({
      onSuccess: (r) => {
        setNote(r.imported ? `Imported ${r.imported} item${r.imported === 1 ? "" : "s"} from the Kickoff Weekend board.` : "Nothing new to import. Everything on the Kickoff Weekend Will Do list is already here (or the list is empty).");
        api.refresh();
      },
    }),
  );
  const specs = [...api.of("spec")].sort((a, b) => ORDER[a.data.priority] - ORDER[b.data.priority]);
  const proven = specs.filter((s) => s.data.status === "proven").length;
  const mustLeft = specs.filter((s) => s.data.priority === "must" && s.data.status !== "proven").length;

  return (
    <>
      <div className="st-bar">
        <button
          className="primary"
          onClick={() => api.create({ kind: "spec", requirement: "", priority: "must", target: null, unit: "", test: "", status: "notStarted", owner: "" })}
        >
          Add a requirement
        </button>
        <button disabled={importMutation.isPending} onClick={() => importMutation.mutate({ workspace })}>
          Import from Kickoff Weekend "Robot Will Do"
        </button>
        <span className="st-grow muted st-small">
          {specs.length ? `${proven} of ${specs.length} proven on the robot. ${mustLeft} "must" still open.` : ""}
        </span>
      </div>
      <p className="muted st-small">
        Weight is a good thing to give a number: work out the robot's weight and centre of gravity in the <Link to="/simulate?tool=weight">Weight &amp; CG calculator</Link>, then put the result here as a requirement.
      </p>
      {note && <p className="muted st-small">{note}</p>}
      {importMutation.error && <p className="error">{importMutation.error.message}</p>}
      <ApiError api={api} />
      {api.loading ? (
        <p className="muted">Loading…</p>
      ) : specs.length === 0 ? (
        <div className="card st-empty">No requirements yet. Add one, or import the Will Do list from the Kickoff Weekend board for workspace "{workspace}".</div>
      ) : (
        <div className="st-list">
          {specs.map((s) => (
            <SpecRow key={s.id} item={s} api={api} />
          ))}
        </div>
      )}
    </>
  );
}

function SpecRow({ item, api }: { item: SItem<"spec">; api: StrategyApi }) {
  const d = item.data;
  const needsNumber = d.priority === "must" && d.target === null;
  return (
    <div className={`st-row ${d.status === "proven" ? "st-done" : ""}`}>
      <div className="st-head">
        <EditText autoGrow value={d.requirement} onCommit={(requirement) => api.update(item, { requirement })} placeholder="The robot must…  (say what, not how)" />
        <button className="icon-btn" aria-label="Delete requirement" onClick={() => api.remove(item.id)}>
          ×
        </button>
      </div>
      <div className="st-grid">
        <div className="field">
          <label>Priority</label>
          <select value={d.priority} onChange={(e) => api.update(item, { priority: e.target.value as Priority })}>
            {PRIORITIES.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label>Target number</label>
          <NumInput ariaLabel="Target number" value={d.target} onCommit={(target) => api.update(item, { target })} placeholder="e.g. 1.0" />
        </div>
        <div className="field">
          <label>Unit</label>
          <EditText value={d.unit} onCommit={(unit) => api.update(item, { unit })} placeholder="s, in, lb, %…" />
        </div>
        <div className="field">
          <label>Status</label>
          <select value={d.status} onChange={(e) => api.update(item, { status: e.target.value as SpecStatus })}>
            {STATUSES.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label>Owner (first name)</label>
          <EditText value={d.owner} onCommit={(owner) => api.update(item, { owner })} placeholder="First name" />
        </div>
      </div>
      <div className="field">
        <label>How it will be tested</label>
        <EditText autoGrow value={d.test} onCommit={(test) => api.update(item, { test })} placeholder="e.g. 10 tries from the floor, timed with a phone video" />
      </div>
      {needsNumber && <span className="muted st-small">A "must" needs a number. "Good intake" can't be tested; "pick up in under 1 s" can.</span>}
    </div>
  );
}
