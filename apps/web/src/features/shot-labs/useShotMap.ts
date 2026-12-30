import { useEffect, useState } from "react";
import type { ShotRow } from "@frckickoff/shared";
import type { ShotJob, ShotJobRow } from "./shot.worker";

export interface ShotMapState {
  rows: ShotRow[];
  busy: boolean;
  error: string | null;
}

/** Rows arrive one by one. A new set of inputs cancels the old job; the old rows stay up until the new ones start. */
export function useShotMap(job: ShotJob): ShotMapState {
  const [state, setState] = useState<ShotMapState>({ rows: [], busy: true, error: null });
  const key = JSON.stringify(job);
  useEffect(() => {
    const parsed = JSON.parse(key) as ShotJob;
    let worker: Worker | null = null;
    setState((s) => ({ ...s, busy: true, error: null }));
    const timer = window.setTimeout(() => {
      const rows: ShotRow[] = [];
      worker = new Worker(new URL("./shot.worker.ts", import.meta.url), { type: "module" });
      worker.onmessage = (e: MessageEvent<ShotJobRow>) => {
        rows[e.data.index] = e.data.row;
        const done = rows.length === parsed.distancesIn.length;
        setState((s) => ({ rows: done ? [...rows] : [...rows, ...s.rows.slice(rows.length, parsed.distancesIn.length)], busy: !done, error: null }));
      };
      worker.onerror = (e) => setState((s) => ({ ...s, busy: false, error: `The solver stopped: ${e.message || "unknown error"}` }));
      worker.postMessage(parsed);
    }, 250);
    return () => {
      window.clearTimeout(timer);
      worker?.terminate();
    };
  }, [key]);
  return state;
}
