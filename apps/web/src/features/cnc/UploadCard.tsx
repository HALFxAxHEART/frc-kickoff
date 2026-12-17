import { useEffect, useRef, useState } from "react";
import { MATERIALS, type MaterialChoice } from "./types";
import { rememberJob } from "./myJobs";
import { uploadStep } from "./upload";

const MATERIAL_KEY = "cnc-material";

function storedMaterial(): MaterialChoice {
  try {
    const v = localStorage.getItem(MATERIAL_KEY);
    if (MATERIALS.some((m) => m.id === v)) return v as MaterialChoice;
  } catch {
    // storage can be blocked; fall back to the default
  }
  return "al6061";
}

export function UploadCard({ onUploaded }: { onUploaded: (id: string) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [material, setMaterial] = useState<MaterialChoice>(storedMaterial);
  const [name, setName] = useState("");
  const [drag, setDrag] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const abort = useRef<(() => void) | null>(null);

  useEffect(() => () => abort.current?.(), []);

  function choose(f: File | undefined) {
    setError(null);
    if (!f) return;
    if (!/\.(step|stp)$/i.test(f.name)) {
      setFile(null);
      setError("Only .step or .stp files can be checked. In Onshape: right-click the part studio tab → Export → STEP.");
      return;
    }
    setFile(f);
    if (!name) setName(f.name.replace(/\.(step|stp)$/i, ""));
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!file || progress !== null) return;
    setError(null);
    setProgress(0);
    try {
      localStorage.setItem(MATERIAL_KEY, material);
    } catch {
      // not fatal: the choice just isn't remembered
    }
    const up = uploadStep(file, material, name, setProgress);
    abort.current = up.abort;
    up.promise
      .then((r) => {
        setProgress(null);
        setFile(null);
        setName("");
        rememberJob(r.id);
        onUploaded(r.id);
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "The upload failed.");
        setProgress(null);
      });
  }

  const busy = progress !== null;
  return (
    <form className="card cnc-upload" onSubmit={submit} aria-busy={busy}>
      <h2 className="cnc-h2">Check a part</h2>
      <div
        className={"cnc-drop" + (drag ? " is-drag" : "") + (file ? " has-file" : "")}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          choose(e.dataTransfer.files[0]);
        }}
      >
        <input
          ref={input}
          id="cnc-file"
          className="cnc-file-input"
          type="file"
          accept=".step,.stp"
          onChange={(e) => choose(e.target.files?.[0])}
          disabled={busy}
        />
        <label htmlFor="cnc-file" className="cnc-drop-label">
          {file ? (
            <>
              <strong>{file.name}</strong>
              <span className="muted"> ({(file.size / 1024 / 1024).toFixed(1)} MB). Click to choose a different file.</span>
            </>
          ) : (
            <>
              <strong>Drop a STEP file here</strong>
              <span className="muted"> or click to choose one (.step / .stp, up to 25 MB)</span>
            </>
          )}
        </label>
      </div>
      <div className="field-row cnc-fields">
        <div className="field">
          <label htmlFor="cnc-material">Material</label>
          <select id="cnc-material" value={material} onChange={(e) => setMaterial(e.target.value as MaterialChoice)} disabled={busy}>
            {MATERIALS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="cnc-name">Part name (optional)</label>
          <input id="cnc-name" type="text" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. elevator plate left" disabled={busy} />
        </div>
      </div>
      {busy && (
        <div className="cnc-progress" role="progressbar" aria-label="Upload progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((progress ?? 0) * 100)}>
          <div className="cnc-progress-bar" style={{ width: `${Math.round((progress ?? 0) * 100)}%` }} />
          <span>{progress !== null && progress >= 1 ? "Uploaded, starting the check…" : `Uploading ${Math.round((progress ?? 0) * 100)}%`}</span>
        </div>
      )}
      {error && (
        <p className="cnc-error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="primary cnc-go" disabled={!file || busy}>
        {busy ? "Uploading…" : "Check this part"}
      </button>
    </form>
  );
}
