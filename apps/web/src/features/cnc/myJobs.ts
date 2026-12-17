/**
 * The parts THIS browser uploaded. There is no public list of everyone's parts, so the page remembers its own
 * job ids in localStorage and asks the server about just those.
 */
const KEY = "cnc-my-jobs";
export const MAX_REMEMBERED = 30;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function readMyJobs(storage: Pick<Storage, "getItem"> = localStorage): string[] {
  try {
    const raw = storage.getItem(KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((v): v is string => typeof v === "string" && UUID_RE.test(v)).slice(0, MAX_REMEMBERED);
  } catch {
    // Blocked or damaged storage: the list is just empty (jobs stay reachable by their link).
    return [];
  }
}

/** Put an id at the front (newest first) and keep the list short. Returns the new list. */
export function rememberJob(id: string, storage: Pick<Storage, "getItem" | "setItem"> = localStorage): string[] {
  const next = [id, ...readMyJobs(storage).filter((x) => x !== id)].slice(0, MAX_REMEMBERED);
  try {
    storage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Storage full or blocked: not fatal, the job is still open at its link.
  }
  if (typeof window !== "undefined") window.dispatchEvent(new Event("cnc-my-jobs-changed"));
  return next;
}
