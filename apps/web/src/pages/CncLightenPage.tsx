import { useEffect, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useTRPC } from "../lib/trpc";
import "../features/cnc/cnc.css";
import "../features/cnc/lighten/lighten.css";
import { friendlyError, isNotFound } from "../features/cnc/errors";
import { LightenEditor, freshDoc, type Doc } from "../features/cnc/lighten/LightenEditor";
import { useDarkTheme } from "../features/cnc/useDarkTheme";

/** /cnc/lighten/:jobId  (+ ?from=<jobId> to re-open a lightened job's own spec) */
export function CncLightenPage() {
  useDarkTheme();
  const { jobId = "" } = useParams<{ jobId: string }>();
  const [search] = useSearchParams();
  const from = search.get("from");
  const trpc = useTRPC();
  const source = useQuery({ ...trpc.cnc.lighten.source.queryOptions({ id: jobId }), retry: (n, err) => !isNotFound(err) && n < 2, refetchOnWindowFocus: false });
  const origin = useQuery({ ...trpc.cnc.job.queryOptions({ id: from ?? "" }), enabled: Boolean(from), refetchOnWindowFocus: false });

  const initial = useMemo<Doc | null>(() => {
    if (!source.data) return null;
    if (from) {
      if (origin.isPending) return null;
      const o = origin.data?.origin;
      if (o && o.kind === "lighten" && o.spec.sourceJobId === jobId) return { params: o.spec.params, layout: o.spec.layout };
    }
    return freshDoc(source.data);
  }, [source.data, from, origin.isPending, origin.data, jobId]);

  useEffect(() => {
    document.title = "Lighten a plate · CNC";
  }, []);

  return (
    <div className="cnc-page lt-wrap">
      <header className="cnc-head">
        <div>
          <h1>Lighten this plate</h1>
          <p className="lede">
            Pick a pattern, drag the ribs where the load goes, and watch the weight. The holes and outline stay exactly as drawn. <Link to={`/cnc/job/${jobId}`}>Back to the result</Link>
          </p>
        </div>
      </header>
      {source.error ? (
        <div className="card cnc-banner cnc-banner-fail" role="alert">
          <span className="cnc-banner-icon" aria-hidden="true">?</span>
          <div>
            <h2 className="cnc-banner-word">{isNotFound(source.error) ? "We can't find that plate" : "This plate can't be lightened"}</h2>
            <p>{isNotFound(source.error) ? "It may have been deleted. Upload it again." : friendlyError(source.error)}</p>
          </div>
        </div>
      ) : source.data && initial ? (
        <LightenEditor key={`${source.data.jobId}:${from ?? ""}`} source={source.data} initial={initial} />
      ) : (
        <p className="muted" role="status">Loading the plate…</p>
      )}
    </div>
  );
}
