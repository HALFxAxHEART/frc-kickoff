import type { EllipsoidBall } from "@frckickoff/shared";
import { Num } from "../intake-lab/Num";
import { NPM_TO_LB_PER_IN } from "../intake-lab/labState";
import { BALL_PRESETS, labBall, resizeBall, type BallSize } from "./labBall";
import { NO_TUNE, type BallTune } from "./slapState";

/** The ball's size, weight, friction and stiffness. The last three are guesses a mentor can replace with measured values. */
export function BallFields({ size, tune, onChange }: { size: BallSize; tune: BallTune; onChange: (size: BallSize, tune: BallTune) => void }) {
  const ball: EllipsoidBall = labBall(size);
  const stiff = (tune.stiffnessNPerM ?? ball.stiffnessNPerM) * NPM_TO_LB_PER_IN;
  const preset = BALL_PRESETS.find(
    (p) => p.size.lengthIn === size.lengthIn && p.size.widthIn === size.widthIn && p.size.weightLb === size.weightLb && p.stiffnessNPerM === tune.stiffnessNPerM,
  );
  return (
    <>
      <div className="pv-controls">
        <div className="field">
          <label htmlFor="ball-preset">Ball</label>
          <select
            id="ball-preset"
            value={preset?.id ?? "custom"}
            onChange={(e) => {
              const next = BALL_PRESETS.find((p) => p.id === e.target.value);
              if (next) onChange(next.size, { ...tune, stiffnessNPerM: next.stiffnessNPerM });
            }}
          >
            {BALL_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
            {!preset && <option value="custom">Your own numbers</option>}
          </select>
        </div>
        <label className="field">
          <span>Length (in)</span>
          <Num value={size.lengthIn} min={3} step={0.25} onChange={(v) => onChange(resizeBall(size, { lengthIn: v }), tune)} />
        </label>
        <label className="field">
          <span>Width across (in)</span>
          <Num value={size.widthIn} min={3} step={0.25} onChange={(v) => onChange(resizeBall(size, { widthIn: v }), tune)} />
        </label>
        <label className="field">
          <span>Weight (lb)</span>
          <Num value={size.weightLb} min={0.05} step={0.05} onChange={(v) => onChange(resizeBall(size, { weightLb: v }), tune)} />
        </label>
        <label className="field">
          <span>Ball grip (estimate)</span>
          <Num value={tune.gripMu ?? ball.gripMu} min={0.05} step={0.05} onChange={(v) => onChange(size, { ...tune, gripMu: Math.min(3, Math.max(0.05, v)) })} />
        </label>
        <label className="field">
          <span>Floor friction (estimate)</span>
          <Num value={tune.carpetMu ?? ball.carpetMu} min={0} step={0.05} onChange={(v) => onChange(size, { ...tune, carpetMu: Math.min(3, Math.max(0, v)) })} />
        </label>
        <label className="field">
          <span>Stiffness, lb per in (estimate)</span>
          <Num value={Math.round(stiff)} min={3} step={5} onChange={(v) => onChange(size, { ...tune, stiffnessNPerM: Math.min(200000, Math.max(500, v / NPM_TO_LB_PER_IN)) })} />
        </label>
      </div>
      <p className="muted">
        Length equal to width is a round ball. Grip multiplies the roller or wheel's own friction number (1 = no change). Grip, friction and stiffness are
        guesses until someone measures them. <button onClick={() => onChange(size, NO_TUNE)}>Use the estimates</button>
      </p>
    </>
  );
}
