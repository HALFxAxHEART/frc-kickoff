import { useEffect, useState } from "react";
import { localDateString } from "@frckickoff/shared";

/** Today's date on this device ("YYYY-MM-DD"). Updates by itself after midnight and when the tab comes back into view. */
export function useToday(): string {
  const [today, setToday] = useState(() => localDateString());
  useEffect(() => {
    const refresh = () => setToday(localDateString());
    const timer = window.setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  return today;
}
