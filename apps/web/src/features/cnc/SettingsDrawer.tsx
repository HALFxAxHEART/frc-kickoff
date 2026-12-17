import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTRPC } from "../../lib/trpc";

const FIELDS = [
  { key: "boltHole", label: "Bolt holes (0.201 in etc.)" },
  { key: "bearingBore", label: "Bearing bores (1.125 in)" },
  { key: "hexBore", label: "Hex bores (1/2 in)" },
  { key: "maxSpline", label: "MAXSpline bores" },
] as const;
type Key = (typeof FIELDS)[number]["key"];
const LIMIT = 0.02;

export function SettingsDrawer({ onClose }: { onClose: () => void }) {
  const trpc = useTRPC();
  const qc = useQueryClient();
  const { data } = useQuery(trpc.cnc.settings.get.queryOptions());
  const [values, setValues] = useState<Record<Key, string> | null>(null);
  const [by, setBy] = useState("");
  const first = useRef<HTMLInputElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (data && !values) {
      setValues({
        boltHole: String(data.fitOffsets.boltHole),
        bearingBore: String(data.fitOffsets.bearingBore),
        hexBore: String(data.fitOffsets.hexBore),
        maxSpline: String(data.fitOffsets.maxSpline),
      });
    }
  }, [data, values]);
  useEffect(() => {
    closeBtn.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const save = useMutation(
    trpc.cnc.settings.set.mutationOptions({
      onSuccess: async () => qc.invalidateQueries({ queryKey: trpc.cnc.settings.get.queryKey() }),
    }),
  );

  const parsed = values && FIELDS.map((f) => ({ key: f.key, n: Number(values[f.key]), raw: values[f.key] }));
  const invalid = parsed?.some((p) => p.raw.trim() === "" || !Number.isFinite(p.n) || Math.abs(p.n) > LIMIT);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!parsed || invalid) return;
    const fit = Object.fromEntries(parsed.map((p) => [p.key, p.n])) as Record<Key, number>;
    save.mutate({ fitOffsets: fit, by });
  }

  return (
    <div className="cnc-drawer-backdrop" onClick={onClose}>
      <aside className="cnc-drawer" role="dialog" aria-modal="true" aria-labelledby="cnc-settings-h" onClick={(e) => e.stopPropagation()}>
        <div className="cnc-drawer-head">
          <h2 id="cnc-settings-h" className="cnc-h2">Machine fit settings</h2>
          <button type="button" ref={closeBtn} onClick={onClose} aria-label="Close settings">✕</button>
        </div>
        <p className="muted">
          Routers cut a little tight or loose. Cut the <strong>test coupon</strong> once, measure which bore fits best, and enter the offset here. It is added to the drawn
          size of every bore in all later G-code (positive = cut bigger). Allowed range: ±{LIMIT} in.
        </p>
        <form onSubmit={submit}>
          {FIELDS.map((f, i) => (
            <div className="field" key={f.key}>
              <label htmlFor={`fit-${f.key}`}>{f.label}, inches</label>
              <input
                id={`fit-${f.key}`}
                ref={i === 0 ? first : undefined}
                type="number"
                step="0.001"
                min={-LIMIT}
                max={LIMIT}
                inputMode="decimal"
                value={values?.[f.key] ?? ""}
                disabled={!values}
                onChange={(e) => setValues((v) => (v ? { ...v, [f.key]: e.target.value } : v))}
              />
            </div>
          ))}
          <div className="field">
            <label htmlFor="fit-by">Your name (so we know who changed it)</label>
            <input id="fit-by" type="text" maxLength={40} value={by} onChange={(e) => setBy(e.target.value)} />
          </div>
          {invalid && <p className="cnc-error" role="alert">Each offset must be a number between -{LIMIT} and {LIMIT}.</p>}
          {save.error && <p className="cnc-error" role="alert">{save.error.message}</p>}
          {save.isSuccess && !save.isPending && <p className="cnc-ok" role="status">Saved. New jobs use these offsets.</p>}
          <button type="submit" className="primary" disabled={!values || invalid || save.isPending}>{save.isPending ? "Saving…" : "Save offsets"}</button>
        </form>
        {data?.updatedAt && <p className="muted cnc-small">Last changed {new Date(data.updatedAt).toLocaleString()}{data.updatedBy ? ` by ${data.updatedBy}` : ""}.</p>}
      </aside>
    </div>
  );
}
