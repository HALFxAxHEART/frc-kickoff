import { useEffect, useRef, useState } from "react";

export interface FrameTimes {
  count: number;
  last: number;
  max: number;
  total: number;
  samples: number[];
}

declare global {
  interface Window {
    /** measured generator times (ms), read by the proof script */
    __lightenFrames?: FrameTimes;
  }
}

function record(ms: number): void {
  const t = (window.__lightenFrames ??= { count: 0, last: 0, max: 0, total: 0, samples: [] });
  t.count++;
  t.last = ms;
  t.max = Math.max(t.max, ms);
  t.total += ms;
  if (t.samples.length < 2000) t.samples.push(ms);
}

/**
 * Runs `compute(input)` at most once per animation frame, always with the newest input. While input changes faster than
 * frames (a drag), the in-between values are skipped. A throwing generator becomes `error`, never a blank page.
 */
export function useFrameValue<I, O>(input: I | null, compute: (i: I) => O): { value: O | null; error: string | null } {
  const [state, setState] = useState<{ value: O | null; error: string | null }>({ value: null, error: null });
  const latest = useRef(input);
  const raf = useRef<number | null>(null);
  const fn = useRef(compute);
  fn.current = compute;
  latest.current = input;

  useEffect(() => {
    if (raf.current !== null) return;
    raf.current = requestAnimationFrame(() => {
      raf.current = null;
      const i = latest.current;
      if (i === null) return;
      const t0 = performance.now();
      try {
        const value = fn.current(i);
        record(performance.now() - t0);
        setState({ value, error: null });
      } catch (e) {
        setState((s) => ({ value: s.value, error: e instanceof Error ? e.message : "The generator failed." }));
      }
    });
  }, [input]);

  useEffect(
    () => () => {
      if (raf.current !== null) cancelAnimationFrame(raf.current);
      raf.current = null;
    },
    [],
  );
  return state;
}
