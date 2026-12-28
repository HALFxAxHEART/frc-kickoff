import { useEffect, useState } from "react";
import { RANGE_MAX_IN, RANGE_MIN_IN, type FlightInput } from "@frckickoff/shared";
import type { RangeDone, RangeJob } from "./flight.worker";

const feet = (inches: number) => (inches / 12).toFixed(1);

/** "Range at this angle": every distance from which this angle, speed and spin still score. */
export function RangeLine({ input }: { input: FlightInput }) {
  // the distance being shot does not change the answer, except to make sure it is one of the distances tried
  const key = JSON.stringify(input);
  const [done, setDone] = useState<{ key: string; ranges: [number, number][] } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let worker: Worker | null = null;
    // wait for a slider to stop moving
    const timer = window.setTimeout(() => {
      worker = new Worker(new URL("./flight.worker.ts", import.meta.url), { type: "module" });
      worker.onmessage = (event: MessageEvent<RangeDone>) => {
        setDone({ key, ranges: event.data.ranges });
        setError("");
        worker?.terminate();
      };
      worker.onerror = (event) => setError(event.message || "The range search stopped with an error.");
      worker.postMessage({ range: input } satisfies RangeJob);
    }, 200);
    return () => {
      window.clearTimeout(timer);
      worker?.terminate();
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const fresh = done?.key === key;
  const text = !done
    ? "working it out…"
    : done.ranges.length === 0
      ? `no distance from ${feet(RANGE_MIN_IN)} to ${feet(RANGE_MAX_IN)} ft scores`
      : done.ranges.map(([a, b]) => `${feet(a)} to ${feet(b)} ft`).join(", or ");
  return (
    <p className="fl-range" role="status" style={{ opacity: fresh ? 1 : 0.55 }}>
      <strong>Range at this angle:</strong> {error ? <span className="il-bad">{error}</span> : text}
    </p>
  );
}
