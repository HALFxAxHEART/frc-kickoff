import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

type State = "idle" | "saving" | "saved" | "failed";

/**
 * A small "Saving… / Saved / Not saved" note for pages that save on their own (no Save button).
 * It follows every tRPC save on the page. Used by the strategy pages (Frame) and the Kickoff Weekend board.
 */
export function SaveStatus() {
  const queryClient = useQueryClient();
  const [state, setState] = useState<State>("idle");
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    const cache = queryClient.getMutationCache();
    const unsubscribe = cache.subscribe((event) => {
      if (event.type !== "updated") return;
      const status = event.mutation.state.status;
      window.clearTimeout(timer.current);
      if (status === "pending") setState("saving");
      else if (status === "success") {
        setState("saved");
        timer.current = window.setTimeout(() => setState("idle"), 3000);
      } else if (status === "error") setState("failed");
    });
    return () => {
      unsubscribe();
      window.clearTimeout(timer.current);
    };
  }, [queryClient]);

  const text = state === "saving" ? "Saving…" : state === "saved" ? "✓ Saved" : state === "failed" ? "Not saved. Check your connection and try again." : "";
  return (
    <div className={`save-status ${state}`} role="status" aria-live="polite">
      {text}
    </div>
  );
}
