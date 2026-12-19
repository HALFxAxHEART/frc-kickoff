import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { useTRPC } from "../../lib/trpc";
import { FindingsList } from "./FindingsList";
import { ToolpathSvg } from "./ToolpathSvg";
import { friendlyError } from "./errors";
import { VERDICT_COPY, fmtIn, runTimeText, type CncJob } from "./types";

/** How long a job has been waiting, in minutes */
function minutesSince(iso: string | Date): number {
  return (Date.now() - new Date(iso).getTime()) / 60_000;
}

function waitingText(job: CncJob): string {
  if (job.ahead === null || job.ahead === undefined) return "Your part is in line. You can leave this page open.";
  if (job.ahead === 0) return "Yours is next. You can leave this page open.";
  return `${job.ahead} ${job.ahead === 1 ? "part is" : "parts are"} ahead of yours (about 1 minute each). You can leave this page open.`;
}

export function JobProgress({ job }: { job: CncJob }) {
  const slow = minutesSince(job.createdAt) > 3;
  return (
    <div className="card cnc-wait" role="status" aria-live="polite">
      <div className="cnc-spinner" aria-hidden="true" />
      <div>
        <h2 className="cnc-h2">{job.status === "queued" ? "Waiting in line…" : "Checking your part…"}</h2>
        <p className="muted">
          {job.status === "queued" ? waitingText(job) : "Reading the STEP, checking the 5090 rules and writing the G-code. This usually takes under a minute."}
        </p>
        {slow && (
          <p className="muted">
            This is taking longer than usual. Big parts can take a few minutes. If it is still waiting after 10 minutes, tell a mentor.
          </p>
        )}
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
  const [pin, setPin] = useState("");
  const { data: settings } = useQuery(trpc.cnc.settings.get.queryOptions());
  const m = useMutation(
    trpc.cnc.setKeepForever.mutationOptions({
      onSuccess: async () => {
        setPin("");
        await qc.invalidateQueries({ queryKey: trpc.cnc.job.queryKey({ id: job.id }) });
        await qc.invalidateQueries({ queryKey: trpc.cnc.mine.queryKey() });
      },
    }),
  );
  const expires = job.expiresAt ? new Date(job.expiresAt).toLocaleDateString() : null;
  const locked = settings?.canChange === false;
  return (
    <div className="cnc-keep">
      <p>
        <strong>{job.keepForever ? "Kept forever." : "Keep this part forever?"}</strong>{" "}
        <span className="muted cnc-small">
          {job.keepForever ? "It won't be deleted." : expires ? `Otherwise it is deleted on ${expires}.` : "Otherwise it is deleted automatically after a while."}
        </span>
      </p>
      {locked ? (
        <p className="muted cnc-small">Keeping parts is switched off until a mentor sets the PIN on the server.</p>
      ) : (
        <form
          className="cnc-keep-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (pin) m.mutate({ id: job.id, keep: !job.keepForever, pin });
          }}
        >
          <label htmlFor="cnc-keep-pin">Mentor PIN</label>
          <input id="cnc-keep-pin" type="password" autoComplete="off" inputMode="numeric" value={pin} onChange={(e) => setPin(e.target.value)} disabled={m.isPending} />
          <button type="submit" disabled={!pin || m.isPending}>
            {job.keepForever ? "Stop keeping it" : "Keep it forever"}
          </button>
        </form>
      )}
      {m.error && (
        <p className="cnc-error" role="alert">
          {friendlyError(m.error)}
        </p>
      )}
    </div>
  );
}

/** Only plates that can be cut and aren't polycarbonate or a tube get the lightening editor. */
function canLighten(job: CncJob, verdict: string): boolean {
  return job.status === "done" && verdict !== "cannot_machine" && job.stock?.kind === "sheet" && job.material !== "polycarbonate" && job.material !== "al6061_tube";
}

function OriginBanner({ job }: { job: CncJob }) {
  const o = job.origin;
  if (!o || o.kind !== "lighten") return null;
  return (
    <div className="card lt-origin" role="note">
      <p>
        <strong>Lightened from </strong>
        {job.sourceJobId ? <Link to={`/cnc/job/${job.sourceJobId}`}>the original plate</Link> : "the original plate"}{" "}
        ({o.spec.params.pattern}, −{Math.round(o.stats.percentSaved * 10) / 10} % weight, {Math.round(o.stats.weightBefore * 100) / 100} → {Math.round(o.stats.weightAfter * 100) / 100} lb).
      </p>
      {job.sourceJobId && (
        <Link className="button" to={`/cnc/lighten/${job.sourceJobId}?from=${job.id}`}>
          Edit again
        </Link>
      )}
    </div>
  );
}

function FlipOrder({ steps }: { steps: { face: string; instruction: string; farEnd?: boolean }[] }) {
  if (steps.length === 0) return null;
  return (
    <div className="card lt-flip" aria-label="Run order">
      <h3>Run the programs in this order</h3>
      <ol className="lt-flip-list">
        {steps.map((s, i) => (
          <li key={`${s.face}${s.farEnd ? "-far" : ""}`}>
            <span className="lt-flip-n">{i + 1}</span>
            <div>
              <strong>{s.face.charAt(0).toUpperCase() + s.face.slice(1)} face{s.farEnd ? ", far end (after the end-swap)" : ""}</strong>
              <p>{s.instruction}</p>
            </div>
          </li>
        ))}
      </ol>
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

      <OriginBanner job={job} />
      {job.origin?.kind === "tube" && <FlipOrder steps={job.origin.flipOrder} />}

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
          {job.programs.length > 0 && <div><dt>Run time</dt><dd>{runTimeText(totalMin)}</dd></div>}
          {job.part && <div><dt>Part size</dt><dd>{job.part.size.map((v) => fmtIn(v, 2)).join(" × ")} in</dd></div>}
        </dl>
      </div>

      <div className="card">
        <h3>Findings</h3>
        <FindingsList findings={job.findings} />
      </div>

      {(job.urls.iso || job.urls.top) && (
        <div className="cnc-images">
          {job.urls.iso && (
            <figure className="card cnc-fig">
              <img src={job.urls.iso} alt="3D view of the part" />
              <figcaption>3D view</figcaption>
            </figure>
          )}
          {job.urls.top && (
            <figure className="card cnc-fig">
              <img src={job.urls.top} alt="Top view of the part" />
              <figcaption>Top view</figcaption>
            </figure>
          )}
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
                  <span className="muted cnc-small"> {p.filename}, {runTimeText(p.stats.minutes)}, deepest Z {fmtIn(p.stats.minZ)} in</span>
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
        {job.urls.input && (
          <a className="button" href={job.urls.input} download>
            {job.origin ? "STEP for Onshape" : "Your STEP file"}
          </a>
        )}
        {job.urls.dxf && (
          <a className="button" href={job.urls.dxf} download>
            DXF
          </a>
        )}
        {canLighten(job, verdict) && (
          <Link className="button lt-lighten-btn" to={`/cnc/lighten/${job.id}`}>
            Lighten this plate
          </Link>
        )}
        <p className="muted cnc-small">Print the spec sheet and keep it at the machine. It has the setup and safety checklist.</p>
        <KeepForever job={job} />
        <ShareLink path={job.urls.share} />
      </div>
    </div>
  );
}
