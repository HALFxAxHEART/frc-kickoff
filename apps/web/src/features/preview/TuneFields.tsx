import type { EllipsoidBall } from "@frckickoff/shared";
import { Num } from "../intake-lab/Num";
import { NPM_TO_LB_PER_IN } from "../intake-lab/labState";
import { NO_TUNE, type BallTune } from "./slapState";

/** The ball's friction and stiffness: guesses a mentor can replace with measured values. */
export function TuneFields({ ball, tune, onChange }: { ball: EllipsoidBall; tune: BallTune; onChange: (t: BallTune) => void }) {
  const stiff = (tune.stiffnessNPerM ?? ball.stiffnessNPerM) * NPM_TO_LB_PER_IN;
  return (
    <>
      <div className="field-row">
        <div className="field">
          <label>Ball grip (estimate)</label>
          <Num value={tune.gripMu ?? ball.gripMu} min={0.05} step={0.05} onChange={(v) => onChange({ ...tune, gripMu: Math.min(3, Math.max(0.05, v)) })} />
        </div>
        <div className="field">
          <label>Floor friction (estimate)</label>
          <Num value={tune.carpetMu ?? ball.carpetMu} min={0} step={0.05} onChange={(v) => onChange({ ...tune, carpetMu: Math.min(3, Math.max(0, v)) })} />
        </div>
        <div className="field">
          <label>Ball stiffness, lb per in (estimate)</label>
          <Num value={Math.round(stiff)} min={3} step={5} onChange={(v) => onChange({ ...tune, stiffnessNPerM: Math.min(200000, Math.max(500, v / NPM_TO_LB_PER_IN)) })} />
        </div>
      </div>
      <p className="muted">
        Ball {(ball.halfLengthIn * 2).toFixed(2)} in long, {(ball.halfWidthIn * 2).toFixed(2)} in across, {ball.weightLb} lb. Grip multiplies the roller or
        wheel's own friction number (1 = no change). These three are guesses until someone measures them.{" "}
        <button onClick={() => onChange(NO_TUNE)}>Use the estimates</button>
      </p>
    </>
  );
}
