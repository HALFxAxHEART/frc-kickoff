import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { decodeSetupParams, encodeSetupParams, setupParamsSchema, type SetupParams, type SetupTool, type SetupValue } from "@frckickoff/shared";

interface SetupContextValue {
  tool: SetupTool;
  /** False = the inputs are too big for the address bar. */
  urlSync: boolean;
  /** Only the fields the user changed (everything else is at the tab's default). */
  values: SetupParams;
  setValue: (key: string, value: SetupValue) => void;
  /** Replace every changed field at once (loading a saved setup, or clearing back to defaults). */
  replace: (params: SetupParams) => void;
}

const draftKey = (tool: SetupTool) => `frckickoff.draft.${tool}`;

function loadDraft(tool: SetupTool): SetupParams {
  try {
    const parsed = setupParamsSchema.safeParse(JSON.parse(localStorage.getItem(draftKey(tool)) ?? "{}"));
    return parsed.success ? parsed.data : {};
  } catch (error) {
    console.warn("Could not read the working copy:", error);
    return {};
  }
}

function saveDraft(tool: SetupTool, values: SetupParams) {
  try {
    localStorage.setItem(draftKey(tool), JSON.stringify(values));
  } catch (error) {
    console.warn("Could not keep the working copy in this browser:", error);
  }
}

const SetupContext = createContext<SetupContextValue | null>(null);

/**
 * Holds the inputs of one Simulate tab. The tab's inputs are mirrored into the `s` URL parameter
 * (changed fields only), so reload and "copy link" reproduce the setup, and a saved setup is just the same object stored on the server.
 * Mount with `key={tool}` so switching tabs starts clean.
 */
export function SetupScope({ tool, urlSync = true, children }: { tool: SetupTool; urlSync?: boolean; children: ReactNode }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [values, setValues] = useState<SetupParams>(() => {
    const raw = searchParams.get("s");
    const fromLink = raw ? decodeSetupParams(raw) : null;
    if (fromLink) return fromLink;
    // Big setups (test logs, sketches) do not fit in a URL: their working copy is kept in this browser instead.
    return urlSync || searchParams.get("setup") ? {} : loadDraft(tool);
  });

  const setValue = useCallback((key: string, value: SetupValue) => setValues((prev) => ({ ...prev, [key]: value })), []);
  const replace = useCallback((params: SetupParams) => setValues(params), []);

  // Keep the address bar in step with the inputs (debounced, replaces the history entry instead of adding one).
  const first = useRef(true);
  useEffect(() => {
    if (urlSync) return;
    saveDraft(tool, values);
  }, [tool, urlSync, values]);
  useEffect(() => {
    if (!urlSync) return;
    if (first.current) {
      first.current = false;
      return;
    }
    const handle = window.setTimeout(() => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (Object.keys(values).length === 0) next.delete("s");
          else next.set("s", encodeSetupParams(values));
          return next;
        },
        { replace: true },
      );
    }, 400);
    return () => window.clearTimeout(handle);
  }, [values, setSearchParams, urlSync]);

  const ctx = useMemo(() => ({ tool, urlSync, values, setValue, replace }), [tool, urlSync, values, setValue, replace]);
  return <SetupContext.Provider value={ctx}>{children}</SetupContext.Provider>;
}

export function useSetupScope(): SetupContextValue {
  const ctx = useContext(SetupContext);
  if (!ctx) throw new Error("useSetupScope must be used inside <SetupScope>");
  return ctx;
}

function sameKind(stored: unknown, initial: unknown): boolean {
  if (Array.isArray(initial)) return Array.isArray(stored);
  if (initial === null) return true;
  return typeof stored === typeof initial && stored !== null;
}

/**
 * Drop-in replacement for `useState` in a Simulate tab: same `[value, setValue]` shape, but the value lives in the
 * setup so it can be saved, loaded and linked. A stored value of the wrong type (a hand-edited link) is ignored.
 */
export function useSetupField(key: string, initial: number): [number, (next: number | ((prev: number) => number)) => void];
export function useSetupField(key: string, initial: string): [string, (next: string | ((prev: string) => string)) => void];
export function useSetupField(key: string, initial: boolean): [boolean, (next: boolean | ((prev: boolean) => boolean)) => void];
export function useSetupField<T extends SetupValue>(key: string, initial: T): [T, (next: T | ((prev: T) => T)) => void];
export function useSetupField<T extends SetupValue>(key: string, initial: T): [T, (next: T | ((prev: T) => T)) => void] {
  const { values, setValue } = useSetupScope();
  const stored = values[key];
  const value = stored !== undefined && sameKind(stored, initial) ? (stored as T) : initial;
  const valueRef = useRef(value);
  valueRef.current = value;
  const set = useCallback(
    (next: T | ((prev: T) => T)) => setValue(key, typeof next === "function" ? (next as (prev: T) => T)(valueRef.current) : next),
    [key, setValue],
  );
  return [value, set];
}
