import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useTRPC } from "../lib/trpc";
import "../features/cnc/cnc.css";
// the entry cards at the top of /cnc (.lt-entry) are styled in this file
import "../features/cnc/lighten/lighten.css";
import { UploadCard } from "../features/cnc/UploadCard";
import { JobProgress, ResultView } from "../features/cnc/ResultView";
import { RecentJobs } from "../features/cnc/RecentJobs";
import { SettingsDrawer } from "../features/cnc/SettingsDrawer";
import { FirstTimePanel } from "../features/cnc/FirstTimePanel";
import { friendlyError, isNotFound } from "../features/cnc/errors";

function JobPanel({ id }: { id: string }) {
  const trpc = useTRPC();
  const { data: job, error } = useQuery({
    ...trpc.cnc.job.queryOptions({ id }),
    refetchInterval: (q) => {
      const s = q.state.data?.status;
      return s === "queued" || s === "analyzing" || (!q.state.data && !q.state.error) ? 1500 : false;
    },
    retry: (count, err) => !isNotFound(err) && count < 3,
  });
  if (error) {
    return (
      <div className="card cnc-banner cnc-banner-fail" role="alert">
        <span className="cnc-banner-icon" aria-hidden="true">?</span>
        <div>
          <h2 className="cnc-banner-word">{isNotFound(error) ? "We can't find that part" : "Couldn't load that part"}</h2>
          <p>{isNotFound(error) ? "It may have been deleted (parts are cleaned up after a while). Upload it again." : friendlyError(error)}</p>
        </div>
      </div>
    );
  }
  if (!job) return <p className="muted" role="status">Loading…</p>;
  if (job.status === "queued" || job.status === "analyzing") return <JobProgress job={job} />;
  return <ResultView job={job} />;
}

export function CncPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [settings, setSettings] = useState(false);
  return (
    <div className="cnc-page">
      <header className="cnc-head">
        <div>
          <h1>CNC Part Checker</h1>
          <p className="lede">
            Upload a STEP file of one part. You get a pass / warnings / can't-machine verdict against the 5090 CAD Standards, the sheet size to grab, a printable spec sheet and
            ready-to-run G-code for the Onefinity.
          </p>
        </div>
        <button type="button" onClick={() => setSettings(true)}>⚙ Settings</button>
      </header>
      <nav className="lt-entries" aria-label="What do you want to do?">
        <div className="lt-entry is-here" aria-current="page">
          <strong>Check a part</strong>
          <span>Upload a STEP file below.</span>
        </div>
        <div className="lt-entry">
          <strong>Lighten a plate</strong>
          <span>Upload the plate first, then press “Lighten this plate” on its result.</span>
        </div>
        <Link className="lt-entry lt-entry-link" to="/cnc/tube">
          <strong>Tube pattern</strong>
          <span>No upload. Pick a box tube and the holes or slots to cut.</span>
        </Link>
      </nav>
      <div className="cnc-layout">
        <div className="cnc-main">
          <UploadCard onUploaded={(newId) => navigate(`/cnc/job/${newId}`)} />
          {id ? (
            <JobPanel key={id} id={id} />
          ) : (
            <p className="muted">Pick a file above, or open one of your recent parts.</p>
          )}
        </div>
        <div className="cnc-side">
          <FirstTimePanel />
          <RecentJobs currentId={id ?? null} />
          <p className="muted cnc-small">
            Questions about a result? Ask a mentor. <Link to="/">Back to the dashboard</Link>
          </p>
        </div>
      </div>
      {settings && <SettingsDrawer onClose={() => setSettings(false)} />}
    </div>
  );
}
