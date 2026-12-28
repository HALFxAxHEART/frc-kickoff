import { useCallback, useEffect, useRef, useState } from "react";
import type { z } from "zod";
import type { SetupValue } from "@frckickoff/shared";
import { useSetupScope } from "../sim/setup/SetupScope";

/**
 * A lab's whole state as one field of the saved setup, checked with `schema` on the way in. A saved setup that no
 * longer fits the schema opens as the default.
 */
export function useLabState<T>(schema: z.ZodType<T>, initial: () => T): [T, (change: (prev: T) => T) => void] {
  const { values, setValue } = useSetupScope();
  const parsed = schema.safeParse(values["lab"]);
  const state = parsed.success ? parsed.data : initial();
  const latest = useRef(state);
  latest.current = state;
  const update = useCallback(
    (change: (prev: T) => T) => {
      latest.current = change(latest.current);
      // a plain JSON copy is exactly what a saved setup stores
      const plain: SetupValue = JSON.parse(JSON.stringify(latest.current));
      setValue("lab", plain);
    },
    [setValue],
  );
  return [state, update];
}

export interface Playback {
  index: number;
  playing: boolean;
  slowMo: number;
  setSlowMo: (v: number) => void;
  toggle: () => void;
  seek: (i: number) => void;
}

/** Plays `count` frames recorded at 120 per simulated second. Restarts when `run` changes; holds still while `hold`. */
export function usePlayback(run: unknown, count: number, hold: boolean): Playback {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [slowMo, setSlowMo] = useState(0.25);
  const at = useRef(0);
  at.current = index;
  const last = Math.max(0, count - 1);

  useEffect(() => {
    at.current = 0;
    setIndex(0);
    setPlaying(!hold);
  }, [run, hold]);

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let carry = 0;
    let then: number | null = null;
    const tick = (now: number) => {
      if (then !== null) carry += ((now - then) / 1000) * slowMo * 120;
      then = now;
      const steps = Math.floor(carry);
      if (steps > 0) {
        carry -= steps;
        const next = Math.min(at.current + steps, last);
        at.current = next;
        setIndex(next);
        if (next >= last) {
          setPlaying(false);
          return;
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, slowMo, last]);

  return {
    index: Math.min(index, last),
    playing,
    slowMo,
    setSlowMo,
    toggle: () => {
      if (index >= last) {
        at.current = 0;
        setIndex(0);
        setPlaying(true);
      } else setPlaying(!playing);
    },
    seek: (i) => {
      setPlaying(false);
      setIndex(i);
    },
  };
}
