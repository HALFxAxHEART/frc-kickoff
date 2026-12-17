import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { useTRPC } from "../../lib/trpc";
import { VERDICT_COPY } from "./types";

export function RecentJobs({ currentId }: { currentId: string | null }) {
  const trpc = useTRPC();
  const { data, isLoading, error } = useQuery({ ...trpc.cnc.recent.queryOptions(), refetchInterval: 15000 });
  return (
    <section className="card" aria-labelledby="cnc-recent-h">
      <h3 id="cnc-recent-h">Recent parts</h3>
      {isLoading && <p className="muted">Loading…</p>}
      {error && <p className="cnc-error" role="alert">Couldn't load the list: {error.message}</p>}
      {data && data.length === 0 && <p className="muted">Nothing checked yet.</p>}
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
    </section>
  );
}
