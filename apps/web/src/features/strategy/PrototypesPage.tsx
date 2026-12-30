import { Link } from "react-router-dom";
import { useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { PHOTO_LIMITS, type PrototypeVerdict } from "@frckickoff/shared";
import { EditText } from "../kickoff/EditText";
import { ApiError, Frame } from "./Frame";
import { CodeGate, codedClient, getTeamCode, useTeamCode, type TeamCode } from "./teamCode";
import { useStrategy, type SItem, type StrategyApi } from "./useStrategy";

const VERDICTS: { id: PrototypeVerdict; label: string }[] = [
  { id: "untested", label: "Not tested yet" },
  { id: "works", label: "Works" },
  { id: "needsChange", label: "Needs a change" },
  { id: "deadEnd", label: "Dead end" },
];

export function PrototypesPage() {
  return (
    <Frame
      title="Prototype log"
      lede={
        <>
          One card per prototype: what it is, the question it answers, photos, the numbers from testing, the verdict and what we learned. Write it down while it is fresh. Related
          tools: <Link to="/sketch">Concept sketcher</Link> and the <Link to="/shooter-lab?tab=wheels">Wheels and test log</Link> lab.
        </>
      }
      footer={`Photos: JPEG, PNG or WebP, up to ${PHOTO_LIMITS.maxUploadBytes / 1024 / 1024} MB each and ${PHOTO_LIMITS.maxPerPrototype} per card. They are shrunk on the server to ${PHOTO_LIMITS.maxSidePx} px and location data is removed.`}
    >
      {(workspace) => <Prototypes workspace={workspace} />}
    </Frame>
  );
}

function Prototypes({ workspace }: { workspace: string }) {
  const api = useStrategy(workspace, ["prototype"]);
  const protos = api.of("prototype");
  const team = useTeamCode();
  return (
    <>
      <CodeGate team={team} />
      <div className="st-bar">
        <button className="primary" onClick={() => api.create({ kind: "prototype", mechanism: "", question: "", testNumbers: "", verdict: "untested", learned: "", photos: [] })}>
          Add a prototype
        </button>
      </div>
      <ApiError api={api} />
      {api.loading ? (
        <p className="muted">Loading…</p>
      ) : protos.length === 0 ? (
        <div className="card st-empty">No prototypes yet.</div>
      ) : (
        <div className="st-list">
          {protos.map((p) => (
            <ProtoCard key={p.id} item={p} api={api} team={team} />
          ))}
        </div>
      )}
    </>
  );
}

function ProtoCard({ item, api, team }: { item: SItem<"prototype">; api: StrategyApi; team: TeamCode }) {
  const d = item.data;
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const needCode = team.required === true && !team.has;
  const removePhoto = useMutation({
    mutationFn: (vars: { itemId: string; photoId: string }) => codedClient.strategy.removePhoto.mutate(vars),
    onSuccess: api.refresh,
    onError: () => team.forget(),
  });
  const deleteCard = useMutation({
    mutationFn: (id: string) => codedClient.strategy.delete.mutate({ id }),
    onSuccess: api.refresh,
    onError: () => team.forget(),
  });

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    setError("");
    try {
      for (const file of Array.from(files)) {
        if (file.size > PHOTO_LIMITS.maxUploadBytes) throw new Error(`${file.name} is too big (limit ${PHOTO_LIMITS.maxUploadBytes / 1024 / 1024} MB).`);
        const form = new FormData();
        form.append("file", file);
        const res = await fetch(`/api/strategy/photo?item=${encodeURIComponent(item.id)}`, { method: "POST", body: form, headers: { "x-team-code": getTeamCode() } });
        const body: { error?: string } = await res.json().catch(() => ({}));
        if (!res.ok) {
          if (res.status === 401 || res.status === 403) team.forget();
          throw new Error(body.error ?? `Upload failed (${res.status}).`);
        }
        api.refresh();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  const tone = d.verdict === "works" ? "st-done" : d.verdict === "deadEnd" ? "st-bad" : d.verdict === "needsChange" ? "st-warn" : "";
  return (
    <div className={`st-row ${tone}`}>
      <div className="st-head">
        <EditText value={d.mechanism} onCommit={(mechanism) => api.update(item, { mechanism })} placeholder="Mechanism, e.g. Over-the-bumper intake v1" />
        <button
          className="icon-btn"
          aria-label="Delete prototype"
          onClick={() => {
            if (window.confirm("Delete this prototype card and its photos?")) deleteCard.mutate(item.id);
          }}
        >
          ×
        </button>
      </div>
      <div className="field">
        <label>Question we are testing</label>
        <EditText autoGrow value={d.question} onCommit={(question) => api.update(item, { question })} placeholder="e.g. Can it pick up from the floor in under 1 second?" />
      </div>
      <div className="st-photos">
        {d.photos.map((id) => (
          <div key={id} className="st-photo">
            <a href={`/api/strategy/photo/${id}.jpg`} target="_blank" rel="noreferrer">
              <img src={`/api/strategy/photo/${id}.jpg`} alt="Prototype" loading="lazy" />
            </a>
            <button aria-label="Remove photo" disabled={removePhoto.isPending || needCode} onClick={() => removePhoto.mutate({ itemId: item.id, photoId: id })}>
              ×
            </button>
          </div>
        ))}
      </div>
      <div className="st-inline">
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => void upload(e.target.files)} />
        <button disabled={busy || needCode || d.photos.length >= PHOTO_LIMITS.maxPerPrototype} onClick={() => input.current?.click()}>
          {busy ? "Uploading…" : `Add photo (${d.photos.length}/${PHOTO_LIMITS.maxPerPrototype})`}
        </button>
      </div>
      {error && <span className="error">{error}</span>}
      {removePhoto.error && <span className="error">{removePhoto.error.message}</span>}
      {deleteCard.error && <span className="error">{deleteCard.error.message}</span>}
      <div className="field">
        <label>Test numbers</label>
        <EditText autoGrow value={d.testNumbers} onCommit={(testNumbers) => api.update(item, { testNumbers })} placeholder="e.g. 9 of 10 pickups, 0.8 s average" />
      </div>
      <div className="st-grid">
        <div className="field">
          <label>Verdict</label>
          <select value={d.verdict} onChange={(e) => api.update(item, { verdict: e.target.value as PrototypeVerdict })}>
            {VERDICTS.map((v) => (
              <option key={v.id} value={v.id}>
                {v.label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="field">
        <label>What we learned</label>
        <EditText autoGrow value={d.learned} onCommit={(learned) => api.update(item, { learned })} placeholder="What to change, what to keep, what surprised us" />
      </div>
    </div>
  );
}
