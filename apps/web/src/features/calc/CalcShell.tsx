import type { ReactNode } from "react";
import { MOTOR_SPECS, type SetupTool } from "@frckickoff/shared";
import { SetupScope, useSetupScope } from "../sim/setup/SetupScope";
import { SetupBar } from "../sim/setup/SetupBar";
import { NumField, Notice } from "../sim/calcs/parts";
import "./calc.css";

/** Page frame every calculator shares: title, lead text and the saved-setups bar. */
export function CalcShell({ tool, title, lede, urlSync, children }: { tool: SetupTool; title: string; lede: ReactNode; urlSync?: boolean; children: ReactNode }) {
  return (
    <div className="sim-scope calc-page">
      <h1>{title}</h1>
      <p className="lede">{lede}</p>
      <SetupScope key={tool} tool={tool} urlSync={urlSync}>
        <SetupBar tool={tool} />
        {children}
      </SetupScope>
    </div>
  );
}

export function MotorFields({ motorId, numMotors, onMotor, onCount }: { motorId: string; numMotors: number; onMotor: (id: string) => void; onCount: (n: number) => void }) {
  return (
    <div className="field-row">
      <div className="field">
        <label>Motor</label>
        <select value={motorId} onChange={(e) => onMotor(e.target.value)}>
          {MOTOR_SPECS.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
      </div>
      <NumField label="Number of motors" value={numMotors} onChange={(v) => onCount(Math.min(8, Math.max(1, Math.round(v))))} step={1} min={1} max={8} />
    </div>
  );
}

export const knownMotor = (id: string, fallback: string): string => (MOTOR_SPECS.some((m) => m.id === id) ? id : fallback);

export function Warnings({ list, ok }: { list: string[]; ok?: string }) {
  if (list.length === 0) return ok ? <Notice tone="good">{ok}</Notice> : null;
  return (
    <>
      {list.map((w) => (
        <Notice key={w} tone={w.startsWith("DANGER") || w.includes("cannot") ? "bad" : "warn"}>
          {w}
        </Notice>
      ))}
    </>
  );
}

export function HowWorked({ children }: { children: ReactNode }) {
  return (
    <details className="calc-how card">
      <summary>How this was worked out (formulas, assumptions)</summary>
      {children}
    </details>
  );
}

export const MOTOR_SOURCE =
  "Motor figures (free speed, stall torque, stall current) are the site's motor table, taken from CTRE/REV datasheets and WPILib's DCMotor.java. They are 12 V bench numbers: battery sag, heat and controller settings make a real mechanism slower.";

/** Every changed field of the current setup, for hand-off links. */
export function useSetupValues() {
  return useSetupScope().values;
}
