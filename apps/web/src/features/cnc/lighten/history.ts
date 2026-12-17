/** A small undo stack. `commit` pushes the old value; `replace` changes the present without a history entry. */
export interface History<T> {
  past: T[];
  present: T;
  future: T[];
}

export const UNDO_LIMIT = 100;

export function newHistory<T>(present: T): History<T> {
  return { past: [], present, future: [] };
}

export function commit<T>(h: History<T>, next: T): History<T> {
  if (Object.is(next, h.present)) return h;
  const past = [...h.past, h.present];
  if (past.length > UNDO_LIMIT) past.splice(0, past.length - UNDO_LIMIT);
  return { past, present: next, future: [] };
}

/** Live change (a drag in progress): no history entry. The caller commits once when the drag ends. */
export function replace<T>(h: History<T>, next: T): History<T> {
  return { ...h, present: next };
}

export function undo<T>(h: History<T>): History<T> {
  const prev = h.past[h.past.length - 1];
  if (prev === undefined) return h;
  return { past: h.past.slice(0, -1), present: prev, future: [h.present, ...h.future] };
}

export function redo<T>(h: History<T>): History<T> {
  const next = h.future[0];
  if (next === undefined) return h;
  return { past: [...h.past, h.present], present: next, future: h.future.slice(1) };
}

/**
 * Commit `final` as ONE history step that undoes back to `start` (what the value was when the drag began).
 * Used when a drag ends: the live `replace` calls changed the present many times, history gets one entry.
 */
export function commitDrag<T>(h: History<T>, start: T, final: T): History<T> {
  if (Object.is(start, final)) return { ...h, present: final };
  const past = [...h.past, start];
  if (past.length > UNDO_LIMIT) past.splice(0, past.length - UNDO_LIMIT);
  return { past, present: final, future: [] };
}
