import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { useTRPC } from "../../lib/trpc";
import { friendlyError } from "./errors";
import { readMyJobs } from "./myJobs";
import { VERDICT_COPY } from "./types";

/** Only the parts this browser uploaded (their ids are in localStorage); nobody else's. */
export function RecentJobs({ currentId }: { currentId: string | null }) {
  const trpc = useTRPC();
  const [ids, setIds] = useState<string[]>(() => readMyJobs());
  useEffect(() => {
    const refresh = () => setIds(readMyJobs());
    window.addEventListener("cnc-my-jobs-changed", refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener("cnc-my-jobs-changed", refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);
  const { data, isLoading, error } = useQuery({ ...trpc.cnc.mine.queryOptions({ ids }), enabled: ids.length > 0, refetchInterval: (q) => (q.state.data?.some((j) => j.status === "queued" || j.status === "analyzing") ? 3000 : 15000) });
  return (
    <section className="card" aria-labelledby="cnc-recent-h">
      <h3 id="cnc-recent-h">Your recent parts</h3>
      {ids.length === 0 && <p className="muted">Nothing checked from this browser yet.</p>}
      {ids.length > 0 && isLoading && <p className="muted">Loading…</p>}
      {error && <p className="cnc-error" role="alert">Couldn't load the list: {friendlyError(error)}</p>}
      {data && data.length === 0 && ids.length > 0 && <p className="muted">Those parts have been cleaned up.</p>}
      <ul className="cnc-recent">
        {data?.map((j) => {
          const verdict = j.verdict === "pass" || j.verdict === "warnings" || j.verdict === "cannot_machine" ? j.verdict : null;
          return (
            <li key={j.id}>
              <Link to={`/cnc/job/${j.id}`} aria-current={j.id === currentId ? "page" : undefined} className={j.id === currentId ? "is-current" : ""}>
                <span className="cnc-recent-name">{j.name}</span>
                <span className="muted cnc-small">{new Date(j.createdAt).toLocaleString([], { dateStyle: "short", timeStyle: "short" })}</span>
                {verdict ? (
                  <span className={`cnc-chip cnc-chip-${verdict}`}>
                    <span aria-hidden="true">{VERDICT_COPY[verdict].icon}</span> {VERDICT_COPY[verdict].word}
                  </span>
                ) : (
                  <span className={`cnc-chip ${j.status === "failed" ? "cnc-chip-cannot_machine" : "cnc-chip-wait"}`}>{j.status === "failed" ? "FAILED" : j.status}</span>
                )}
                {j.keepForever && <span className="cnc-chip cnc-chip-keep">kept</span>}
              </Link>
            </li>
          );
        })}
      </ul>
      <p className="muted cnc-small">Anyone with the link can open a job. Files are deleted after 60 days (failed) / 1 year (checked).</p>
    </section>
  );
}
