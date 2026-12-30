import { useEffect, useState } from "react";

/**
 * State kept in localStorage. `read` returns null for data that does not match, and the fallback is used.
 * `error` is set when the browser will not store it (private mode, storage full).
 */
export function useStored<T>(key: string, read: (raw: string) => T | null, fallback: () => T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      return (raw === null ? null : read(raw)) ?? fallback();
    } catch (e) {
      if (e instanceof DOMException) return fallback();
      throw e;
    }
  });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      setError(null);
    } catch (e) {
      if (!(e instanceof DOMException)) throw e;
      setError(`This browser is not saving your changes (${e.name}).`);
    }
  }, [key, value]);

  return [value, setValue, error] as const;
}
