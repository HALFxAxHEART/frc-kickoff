import { useEffect, useId, useState } from "react";

/** Slider + number box for one value. The value can never go below `min` (a hard rule), whatever is typed. */
export function Field({ label, hint, value, min, max, step, unit, onChange, disabled }: { label: string; hint?: string; value: number; min: number; max: number; step: number; unit?: string; onChange: (v: number) => void; disabled?: boolean }) {
  const id = useId();
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const clamp = (v: number) => Math.min(max, Math.max(min, v));
  const decimals = Math.max(0, Math.ceil(-Math.log10(step)));
  const fix = (v: number) => Number(clamp(v).toFixed(Math.max(decimals, 3)));
  return (
    <div className="lt-field">
      <label htmlFor={id}>
        {label.trim().replace(/^./, (c) => c.toUpperCase())}
        {unit ? <span className="muted"> ({unit})</span> : null}
      </label>
      <div className="lt-field-row">
        <input type="range" id={id} min={min} max={max} step={step} value={value} disabled={disabled} onChange={(e) => onChange(fix(Number(e.target.value)))} aria-describedby={hint ? `${id}-h` : undefined} />
        <input
          type="number"
          className="lt-num"
          aria-label={`${label} number`}
          min={min}
          max={max}
          step={step}
          value={text}
          disabled={disabled}
          onChange={(e) => {
            setText(e.target.value);
            const v = Number(e.target.value);
            if (e.target.value !== "" && Number.isFinite(v) && v >= min && v <= max) onChange(fix(v));
          }}
          onBlur={() => {
            const v = Number(text);
            const next = text === "" || !Number.isFinite(v) ? value : fix(v);
            setText(String(next));
            if (next !== value) onChange(next);
          }}
        />
      </div>
      {hint && <p id={`${id}-h`} className="muted cnc-small lt-hint">{hint}</p>}
    </div>
  );
}
