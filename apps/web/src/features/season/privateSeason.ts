import { useEffect, useState } from "react";

export interface PrivateSeason {
  milestoneDetails: Record<string, string>;
  noMeetingRanges: Array<{ start: string; end: string; why: string }>;
}

/** Private season details (meeting notes, milestone places and times). Always null unless SHOW_MEETING_DETAILS is on; then it loads after first paint. */
export function usePrivateSeason(): PrivateSeason | null {
  const [data, setData] = useState<PrivateSeason | null>(null);
  useEffect(() => {
    // the env check is written out here (not via config.ts) so the bundler can drop the import() and its file when the flag is off
    if (import.meta.env.VITE_SHOW_MEETING_DETAILS !== "true") return;
    import("@frckickoff/shared/src/season/2027-private")
      .then((m) => setData({ milestoneDetails: m.MILESTONE_DETAILS, noMeetingRanges: m.NO_MEETING_RANGES }))
      .catch((e: unknown) => console.error("could not load the private season details", e));
  }, []);
  return data;
}
