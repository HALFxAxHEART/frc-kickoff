import { useId } from "react";
import { Num } from "../intake-lab/Num";

interface SliderProps {
  label: string;
  value: number;
  /** What the number box accepts. */
  min: number;
  max: number;
  /** The stretch the slider covers: the useful part of min to max. */
  from?: number;
  to?: number;
  step: number;
  onChange: (v: number) => void;
}

/** A slider and a number box for the same value. */
export function Slider({ label, value, min, max, from = min, to = max, step, onChange }: SliderProps) {
  const id = useId();
  const set = (v: number) => onChange(Math.max(min, Math.min(max, v)));
  const shown = Number(value.toFixed(2));
  return (
    <div className="fl-slider">
      <label htmlFor={id}>{label}</label>
      <Num value={shown} min={min} max={max} step={step} onChange={set} />
      {/* a typed number past the usual stretch moves the end of the slider out to it */}
      <input id={id} type="range" min={Math.min(from, shown)} max={Math.max(to, shown)} step={step} value={shown} onChange={(e) => set(Number(e.target.value))} />
    </div>
  );
}
