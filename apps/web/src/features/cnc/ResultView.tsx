import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTRPC } from "../../lib/trpc";
import { FindingsList } from "./FindingsList";
import { ToolpathSvg } from "./ToolpathSvg";
import { VERDICT_COPY, fmtIn, fmtMinutes, type CncJob } from "./types";

export function JobProgress({ job }: { job: CncJob }) {
  return (
    <div className="card cnc-wait" role="status" aria-live="polite">
      <div className="cnc-spinner" aria-hidden="true" />
      <div>
        <h2 className="cnc-h2">{job.status === "queued" ? "Waiting in line…" : "Checking your part…"}</h2>
        <p className="muted">
          {job.status === "queued"
            ? "Someone else's part is being checked first. Yours is next. You can leave this page open."
            : "Reading the STEP, checking the 5090 rules and writing the G-code. This usually takes under a minute."}
        </p>
      </div>
    </div>
  );
}

function ShareLink({ path }: { path: string }) {
  const [copied, setCopied] = useState(false);
  const full = `${window.location.origin}${path}`;
  return (
    <div className="cnc-share">
      <label htmlFor="cnc-share-url">Share this result</label>
      <div className="cnc-share-row">
        <input id="cnc-share-url" readOnly value={full} onFocus={(e) => e.currentTarget.select()} />
        <button
          type="button"
          onClick={() => {
            navigator.clipboard
              .writeText(full)
              .then(() => setCopied(true))
              .catch(() => setCopied(false));
          }}
        >
          {copied ? "Copied" : "Copy link"}
        </button>
      </div>
    </div>
  );
}

function KeepForever({ job }: { job: CncJob }) {
  const trpc = useTRPC();
  const qc = useQueryClient();
  const m = useMutation(
    trpc.cnc.setKeepForever.mutationOptions({
      onSuccess: async () => {
        await qc.invalidateQueries({ queryKey: trpc.cnc.job.queryKey({ id: job.id }) });
        await qc.invalidateQueries({ queryKey: trpc.cnc.recent.queryKey() });
      },
    }),
  );
  const expires = job.expiresAt ? new Date(job.expiresAt).toLocaleDateString() : null;
  return (
    <div className="cnc-keep">
      <label className="cnc-check">
        <input type="checkbox" checked={job.keepForever} disabled={m.isPending} onChange={(e) => m.mutate({ id: job.id, keep: e.target.checked })} />
        <span>Keep this part forever</span>
      </label>
      <p className="muted cnc-small">
        {job.keepForever ? "It won't be deleted." : expires ? `Otherwise it is deleted on ${expires}.` : "Otherwise it is deleted automatically after a while."}
      </p>
      {m.error && (
        <p className="cnc-error" role="alert">
          {m.error.message}
        </p>
      )}
    </div>
  );
}

export function ResultView({ job }: { job: CncJob }) {
  const [active, setActive] = useState(0);
  if (job.status === "failed") {
    return (
      <div className="card cnc-banner cnc-banner-fail" role="alert">
        <span className="cnc-banner-icon" aria-hidden="true">✕</span>
        <div>
          <h2 className="cnc-banner-word">Couldn't check this part</h2>
          <p>{job.error ?? "Something went wrong."}</p>
          <p className="muted cnc-small">Nothing is wrong with your part necessarily. Try uploading it again.</p>
        </div>
      </div>
    );
  }
  // Any listed error means "can't machine", whatever the stored verdict says: the banner must never disagree with the list.
  const stored = job.verdict === "pass" || job.verdict === "warnings" || job.verdict === "cannot_machine" ? job.verdict : "cannot_machine";
  const verdict = job.findings.some((f) => f.severity === "error") ? "cannot_machine" : stored;
  const copy = VERDICT_COPY[verdict];
  const stock = job.stock;
  const totalMin = job.programs.reduce((s, p) => s + p.stats.minutes, 0);
  const preview = job.preview[Math.min(active, job.preview.length - 1)];
  return (
    <div className="cnc-result">
      <div className={`card cnc-banner cnc-banner-${verdict}`} role="status">
        <span className="cnc-banner-icon" aria-hidden="true">{copy.icon}</span>
        <div>
          <h2 className="cnc-banner-word">{copy.word}</h2>
          <p>{copy.line}</p>
        </div>
      </div>

      <div className="card">
        <h3>{job.name}</h3>
        <dl className="cnc-facts">
          <div><dt>Material</dt><dd>{job.materialLabel}</dd></div>
          {job.part?.thickness != null && <div><dt>Thickness</dt><dd>{fmtIn(job.part.thickness)} in</dd></div>}
          {stock && (
            <div>
              <dt>{stock.kind === "tube" ? "Min tube length" : "Min sheet to grab"}</dt>
              <dd>{stock.kind === "tube" ? `${fmtIn(stock.x)} in` : `${fmtIn(stock.x)} × ${fmtIn(stock.y)} × ${fmtIn(stock.z)} in`}</dd>
            </div>
          )}
          {job.programs.length > 0 && <div><dt>Run time</dt><dd>about {fmtMinutes(totalMin)}</dd></div>}
          {job.part && <div><dt>Part size</dt><dd>{job.part.size.map((v) => fmtIn(v, 2)).join(" × ")} in</dd></div>}
        </dl>
      </div>

      <div className="card">
        <h3>Findings</h3>
        <FindingsList findings={job.findings} />
      </div>

      {job.part && job.part.kind !== "unknown" && (
      <div className="cnc-images">
        <figure className="card cnc-fig">
          <img src={job.urls.iso} alt="3D view of the part" onError={(e) => (e.currentTarget.style.display = "none")} />
          <figcaption>3D view</figcaption>
        </figure>
        <figure className="card cnc-fig">
          <img src={job.urls.top} alt="Top view of the part" onError={(e) => (e.currentTarget.style.display = "none")} />
          <figcaption>Top view</figcaption>
        </figure>
      </div>
      )}

      {preview && (
        <div className="card">
          <h3>Toolpath on the stock</h3>
          {job.preview.length > 1 && (
            <div className="tabs" role="tablist" aria-label="Program">
              {job.programs.map((p, i) => (
                <button key={p.filename} type="button" role="tab" aria-selected={i === active} className={i === active ? "active" : ""} onClick={() => setActive(i)}>
                  {p.setup === "plate" ? "Plate" : p.setup}
                </button>
              ))}
            </div>
          )}
          <ToolpathSvg preview={preview} />
        </div>
      )}

      {job.programs.length > 0 && (
        <div className="card">
          <h3>Downloads</h3>
          <ul className="cnc-programs">
            {job.programs.map((p) => (
              <li key={p.filename}>
                <div>
                  <strong>{p.setup === "plate" ? "G-code" : `G-code: ${p.setup} face`}</strong>
                  <span className="muted cnc-small"> {p.filename}, about {fmtMinutes(p.stats.minutes)}, deepest Z {fmtIn(p.stats.minZ)} in</span>
                  {p.setupNotes.length > 0 && (
                    <ul className="cnc-notes">
                      {p.setupNotes.map((n, i) => (
                        <li key={i}>{n}</li>
                      ))}
                    </ul>
                  )}
                </div>
                <a className="button primary" href={p.url} download>
                  Download .ngc
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="card cnc-actions">
        <a className="button primary" href={job.urls.spec} download>
          Spec sheet (PDF)
        </a>
        <a className="button" href={job.urls.input} download>
          Your STEP file
        </a>
        <p className="muted cnc-small">Print the spec sheet and keep it at the machine. It has the setup and safety checklist.</p>
        <KeepForever job={job} />
        <ShareLink path={job.urls.share} />
      </div>
    </div>
  );
}
