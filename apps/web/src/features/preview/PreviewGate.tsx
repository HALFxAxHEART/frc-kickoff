import { useState, type FormEvent, type ReactNode } from "react";
import { lockPreview, unlockPreview, usePreviewAccess, type PreviewPiece } from "./access";
import "./preview.css";

/** Shows `children` only with the preview code. Locked, it says nothing about what is behind it. */
export function PreviewGate({ children }: { children: (piece: PreviewPiece) => ReactNode }) {
  const access = usePreviewAccess();
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (access.status === "unlocked" && access.piece) {
    return (
      <div className="preview-page">
        <div className="pv-lockbar">
          <span className="badge accent">Mentor preview</span>
          <button onClick={lockPreview}>Lock again</button>
        </div>
        {children(access.piece)}
      </div>
    );
  }
  if (access.status === "checking") return <p className="muted" role="status">Loading…</p>;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const problem = await unlockPreview(code);
    setBusy(false);
    setError(problem);
    if (!problem) setCode("");
  };

  return (
    <div className="preview-locked">
      <h1>Mentor preview</h1>
      <form className="card" onSubmit={(e) => void submit(e)}>
        <label htmlFor="preview-code">This page is a mentor preview. Enter the code.</label>
        <div className="pv-code-row">
          <input id="preview-code" type="password" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} />
          <button className="primary" type="submit" disabled={busy || !code.trim()}>
            Unlock
          </button>
        </div>
        {(error || access.error) && (
          <p className="error" role="alert">
            {error || access.error}
          </p>
        )}
      </form>
    </div>
  );
}
