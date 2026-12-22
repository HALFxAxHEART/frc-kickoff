import type { ReactNode } from "react";
import { Num } from "../../intake-lab/Num";
import "./calcs.css";

export function NumField({
  label,
  value,
  onChange,
  step = 0.1,
  min,
  max,
  hint,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  step?: number;
  min?: number;
  max?: number;
  hint?: string;
}) {
  return (
    <div className="field">
      <label>{label}</label>
      <Num value={value} onChange={onChange} step={step} min={min} max={max} />
      {hint && <div className="calc-hint">{hint}</div>}
    </div>
  );
}

export function Stat({ label, value, tone, sub }: { label: string; value: string; tone?: "good" | "warn" | "bad" | "accent"; sub?: string }) {
  const color =
    tone === "good" ? "var(--status-good)" : tone === "warn" ? "var(--status-warning)" : tone === "bad" ? "var(--status-critical)" : tone === "accent" ? "var(--series-1)" : "var(--text-primary)";
  return (
    <div className="calc-stat">
      <div className="muted calc-stat-label">{label}</div>
      <div className="calc-stat-value" style={{ color }}>
        {value}
      </div>
      {sub && <div className="muted calc-stat-sub">{sub}</div>}
    </div>
  );
}

export function Notice({ tone, children }: { tone: "good" | "warn" | "bad" | "info"; children: ReactNode }) {
  return (
    <div className={`calc-notice ${tone}`} role={tone === "bad" ? "alert" : "status"}>
      {children}
    </div>
  );
}

export function Assumptions({ children }: { children: ReactNode }) {
  return (
    <div className="calc-assume">
      <strong>Assumptions</strong>
      <ul>{children}</ul>
    </div>
  );
}
