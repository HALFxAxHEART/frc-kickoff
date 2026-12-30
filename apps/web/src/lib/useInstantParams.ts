import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";

/**
 * The address bar's ?query as state, for inputs people type or tick quickly.
 * The router updates the address a moment later; reading it straight back drops letters and ticks. This keeps the newest
 * value here, shows it at once, and still follows links and the Back button.
 */
export function useInstantParams(): [URLSearchParams, (change: (now: URLSearchParams) => void) => void] {
  const [address, setAddress] = useSearchParams();
  const [params, setParams] = useState(address);
  const latest = useRef(address);
  const sent = useRef<string | null>(null);
  const text = address.toString();

  useEffect(() => {
    // Our own older change arriving late must not undo a newer one.
    if (sent.current !== null) {
      if (sent.current === text) sent.current = null;
      return;
    }
    latest.current = new URLSearchParams(text);
    setParams(latest.current);
  }, [text]);

  const update = (change: (now: URLSearchParams) => void) => {
    const next = new URLSearchParams(latest.current);
    change(next);
    latest.current = next;
    setParams(next);
    if (next.toString() !== text || sent.current !== null) {
      sent.current = next.toString();
      setAddress(next, { replace: true });
    }
  };
  return [params, update];
}
