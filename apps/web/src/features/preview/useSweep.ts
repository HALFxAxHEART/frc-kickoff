import { useEffect, useRef, useState } from "react";
import type { SweepCell, SweepJob, SweepProgress } from "./sweep.worker";

export interface Sweep {
  cells: (SweepCell | undefined)[];
  total: number;
  running: boolean;
  /** true when the settings changed since these results were made */
  stale: boolean;
  error: string;
  start: () => void;
  job: SweepJob | null;
}

export function useSweep(make: () => SweepJob): Sweep {
  const worker = useRef<Worker | null>(null);
  const [job, setJob] = useState<SweepJob | null>(null);
  const [cells, setCells] = useState<(SweepCell | undefined)[]>([]);
  const [error, setError] = useState("");

  useEffect(() => () => worker.current?.terminate(), []);

  const total = !job ? 0 : job.kind === "slap" ? job.speeds.length * job.lies.length : job.angles.length * job.offsets.length;

  return {
    cells,
    total,
    job,
    error,
    running: job !== null && cells.length < total && !error,
    stale: job !== null && JSON.stringify(job) !== JSON.stringify(make()),
    start: () => {
      worker.current?.terminate();
      const next = make();
      const w = new Worker(new URL("./sweep.worker.ts", import.meta.url), { type: "module" });
      worker.current = w;
      setJob(next);
      setCells([]);
      setError("");
      w.onmessage = (event: MessageEvent<SweepProgress>) =>
        setCells((prev) => {
          const list = [...prev];
          list[event.data.index] = event.data.cell;
          return list;
        });
      w.onerror = (event) => setError(event.message || "The test sweep stopped with an error.");
      w.postMessage(next);
    },
  };
}
