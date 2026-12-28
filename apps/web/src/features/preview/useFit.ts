import { useEffect, useRef, useState } from "react";
import type { SlapdownConfig } from "@frckickoff/shared";
import type { FitJob, FitResult } from "./fit.worker";

/** "Fit the layout" for the slap-down, off the main thread. `about` = the piece and lie the message belongs to. */
export function useFit(about: string): { running: boolean; message: string; start: (job: FitJob, apply: (cfg: SlapdownConfig) => void) => void } {
  const worker = useRef<Worker | null>(null);
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState<{ about: string; text: string } | null>(null);

  useEffect(
    () => () => {
      worker.current?.terminate();
      setRunning(false);
    },
    [about],
  );

  return {
    running,
    message: message?.about === about ? message.text : "",
    start: (job, apply) => {
      worker.current?.terminate();
      const w = new Worker(new URL("./fit.worker.ts", import.meta.url), { type: "module" });
      worker.current = w;
      setRunning(true);
      setMessage(null);
      w.onmessage = (event: MessageEvent<FitResult>) => {
        setRunning(false);
        apply(event.data.cfg);
        setMessage({
          about,
          text: event.data.picked
            ? "Rollers and pivot moved to suit this piece. Check the folded size and clearances under Deploy."
            : "Rollers moved to this piece's height, but no nearby layout picks it up lying this way. Try another way of lying, or this piece needs a different kind of intake.",
        });
        w.terminate();
      };
      w.onerror = (event) => {
        setRunning(false);
        setMessage({ about, text: `Fitting stopped with an error: ${event.message}` });
      };
      w.postMessage(job);
    },
  };
}
