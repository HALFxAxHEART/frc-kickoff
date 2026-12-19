import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MATERIALS, SPEED_SCALE_LIMITS, VENDOR_TUBES, type MaterialId, type TubeVendorId } from "@frckickoff/shared";
import { useTRPC } from "../../lib/trpc";
import { friendlyError } from "./errors";

const MATERIAL_IDS = Object.keys(MATERIALS) as MaterialId[];
const pct = (x: number): number => Math.round(x * 100);
const FEED_PCT: readonly [number, number] = [pct(SPEED_SCALE_LIMITS.feed[0]), pct(SPEED_SCALE_LIMITS.feed[1])];
const DOC_PCT: readonly [number, number] = [pct(SPEED_SCALE_LIMITS.doc[0]), pct(SPEED_SCALE_LIMITS.doc[1])];
type SpeedText = Record<MaterialId, { feed: string; doc: string }>;
const inRange = (raw: string, [lo, hi]: readonly [number, number]): boolean => {
  const n = Number(raw);
  return raw.trim() !== "" && Number.isFinite(n) && n >= lo && n <= hi;
};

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
  const [speed, setSpeed] = useState<SpeedText | null>(null);
  const [vendor, setVendor] = useState<TubeVendorId | null>(null);
  const [by, setBy] = useState("");
  const [pin, setPin] = useState("");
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
    if (data && !speed) {
      setSpeed(
        Object.fromEntries(
          MATERIAL_IDS.map((id) => [id, { feed: String(pct(data.speed[id]?.feedScale ?? 1)), doc: String(pct(data.speed[id]?.docScale ?? 1)) }]),
        ) as SpeedText,
      );
    }
  }, [data, speed]);
  useEffect(() => {
    if (data && vendor === null) setVendor(data.tubeVendor);
  }, [data, vendor]);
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
      onSuccess: async () => {
        setPin("");
        await qc.invalidateQueries({ queryKey: trpc.cnc.settings.get.queryKey() });
      },
    }),
  );

  const parsed = values && FIELDS.map((f) => ({ key: f.key, n: Number(values[f.key]), raw: values[f.key] }));
  const invalid = parsed?.some((p) => p.raw.trim() === "" || !Number.isFinite(p.n) || Math.abs(p.n) > LIMIT);

  const speedInvalid = speed ? MATERIAL_IDS.some((id) => !inRange(speed[id].feed, FEED_PCT) || !inRange(speed[id].doc, DOC_PCT)) : false;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!parsed || !speed || invalid || speedInvalid || !by.trim() || !pin) return;
    const fit = Object.fromEntries(parsed.map((p) => [p.key, p.n])) as Record<Key, number>;
    const speedOut = Object.fromEntries(
      MATERIAL_IDS.map((id) => [id, { feedScale: Number(speed[id].feed) / 100, docScale: Number(speed[id].doc) / 100 }]),
    );
    save.mutate({ fitOffsets: fit, speed: speedOut, ...(vendor ? { tubeVendor: vendor } : {}), by: by.trim(), pin });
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
        {data?.canChange === false && (
          <p className="cnc-error" role="status">
            These settings are read-only: no mentor PIN has been set on the server. You can look at them but not change them.
          </p>
        )}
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
          <h3 className="cnc-h3">Speeds (after the scrap test)</h3>
          <p className="muted">
            The G-code starts slow on purpose. After the first scrap cut sounds good, you can speed up one material here. <strong>Feed</strong> is how fast the bit
            moves, <strong>depth</strong> is how deep each pass cuts. 100% is the safe starting value. Go up in small steps (110%, 120%), cut scrap again, and
            listen. The numbers are capped at the safe maximum for the bit, so a high setting may not change anything.
            Allowed: feed {FEED_PCT[0]}-{FEED_PCT[1]}%, depth {DOC_PCT[0]}-{DOC_PCT[1]}%.
          </p>
          {MATERIAL_IDS.map((id) => (
            <fieldset className="cnc-speed" key={id}>
              <legend>{MATERIALS[id].label}</legend>
              <div className="field">
                <label htmlFor={`speed-feed-${id}`}>Feed %</label>
                <input
                  id={`speed-feed-${id}`}
                  type="number"
                  step="5"
                  min={FEED_PCT[0]}
                  max={FEED_PCT[1]}
                  inputMode="numeric"
                  value={speed?.[id].feed ?? ""}
                  disabled={!speed}
                  onChange={(e) => setSpeed((v) => (v ? { ...v, [id]: { ...v[id], feed: e.target.value } } : v))}
                />
              </div>
              <div className="field">
                <label htmlFor={`speed-doc-${id}`}>Depth %</label>
                <input
                  id={`speed-doc-${id}`}
                  type="number"
                  step="5"
                  min={DOC_PCT[0]}
                  max={DOC_PCT[1]}
                  inputMode="numeric"
                  value={speed?.[id].doc ?? ""}
                  disabled={!speed}
                  onChange={(e) => setSpeed((v) => (v ? { ...v, [id]: { ...v[id], doc: e.target.value } } : v))}
                />
              </div>
            </fieldset>
          ))}
          {speedInvalid && <p className="cnc-error" role="alert">Feed must be {FEED_PCT[0]}-{FEED_PCT[1]}% and depth {DOC_PCT[0]}-{DOC_PCT[1]}%.</p>}
          <h3 className="cnc-h3">Tube vendor</h3>
          <p className="muted">
            All the tube comes from one vendor. The tube generator starts with this vendor's hole layout on every face; a student can pick the other one for a single job.
            Both layouts are still unverified against a real tube (the spec sheet says so).
          </p>
          <div className="field">
            <label htmlFor="tube-vendor">Our tube vendor</label>
            <select id="tube-vendor" value={vendor ?? ""} disabled={!vendor || data?.canChange === false} onChange={(e) => setVendor(e.target.value as TubeVendorId)}>
              {VENDOR_TUBES.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="fit-by">Your name (printed on spec sheets, so we know who changed it)</label>
            <input id="fit-by" type="text" maxLength={40} required value={by} onChange={(e) => setBy(e.target.value)} disabled={data?.canChange === false} />
          </div>
          <div className="field">
            <label htmlFor="fit-pin">Mentor PIN</label>
            <input id="fit-pin" type="password" autoComplete="off" inputMode="numeric" required value={pin} onChange={(e) => setPin(e.target.value)} disabled={data?.canChange === false} />
          </div>
          <p className="muted cnc-small">Every change is logged and a mentor is alerted.</p>
          {invalid && <p className="cnc-error" role="alert">Each offset must be a number between -{LIMIT} and {LIMIT}.</p>}
          {save.error && <p className="cnc-error" role="alert">{friendlyError(save.error)}</p>}
          {save.isSuccess && !save.isPending && <p className="cnc-ok" role="status">Saved. New jobs use these settings.</p>}
          <button type="submit" className="primary" disabled={!values || !speed || invalid || speedInvalid || save.isPending || !by.trim() || !pin || data?.canChange === false}>{save.isPending ? "Saving…" : "Save settings"}</button>
        </form>
        {data?.updatedAt && <p className="muted cnc-small">Last changed {new Date(data.updatedAt).toLocaleString()}{data.updatedBy ? ` by ${data.updatedBy}` : ""}.</p>}
      </aside>
    </div>
  );
}
