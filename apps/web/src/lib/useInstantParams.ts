import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigationType, useSearchParams } from "react-router-dom";

/**
 * The address bar's ?query as state, for inputs people type or tick quickly.
 * The router updates the address a moment later; reading it straight back drops letters and ticks. This keeps the newest
 * value here, shows it at once, and still follows links and the Back button.
 */
export function useInstantParams(): [URLSearchParams, (change: (now: URLSearchParams) => void) => void] {
  const [address, setAddress] = useSearchParams();
  const { key, state } = useLocation() as { key: string; state: unknown };
  const how = useNavigationType();
  const [params, setParams] = useState(address);
  const latest = useRef(address);
  // Our own address changes carry this tag, so a late one is never mistaken for a link and never undoes newer typing.
  const [tag] = useState(() => Math.random().toString(36).slice(2));
  const ours = how !== "POP" && typeof state === "object" && state !== null && "instant" in state && state.instant === tag;
  const text = address.toString();

  useEffect(() => {
    if (ours) return;
    latest.current = new URLSearchParams(text);
    setParams(latest.current);
  }, [key, text, ours]);

  const update = (change: (now: URLSearchParams) => void) => {
    const next = new URLSearchParams(latest.current);
    change(next);
    latest.current = next;
    setParams(next);
    setAddress(next, { replace: true, state: { instant: tag } });
  };
  return [params, update];
}
