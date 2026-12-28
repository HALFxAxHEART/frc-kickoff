import { DEFAULT_FRAME_HEIGHT_IN } from "@frckickoff/shared";
import { Num } from "./Num";
import { MAX_FRAME_HEIGHT_IN, MIN_FRAME_HEIGHT_IN } from "./labState";
import "../drawing/drawing.css";

interface Props {
  heightIn: number;
  bumpersMove: boolean;
  onHeight: (v: number) => void;
  onBumpersMove: (v: boolean) => void;
  /** highest point with the intake down, and folded up (null = it cannot fold) */
  downIn: number;
  foldedIn: number | null;
}

/** Robot height: raising the frame lifts everything bolted to it. */
export function FrameHeight({ heightIn, bumpersMove, onHeight, onBumpersMove, downIn, foldedIn }: Props) {
  return (
    <div className="frame-height">
      <label className="frame-height-num">
        <span>Frame height above carpet (in)</span>
        <Num value={heightIn} min={MIN_FRAME_HEIGHT_IN} step={0.25} onChange={(v) => onHeight(Math.min(MAX_FRAME_HEIGHT_IN, Math.max(MIN_FRAME_HEIGHT_IN, v)))} />
      </label>
      <label className="frame-height-check">
        <input type="checkbox" checked={bumpersMove} onChange={(e) => onBumpersMove(e.target.checked)} />
        <span>Bumpers move with the frame</span>
      </label>
      <p className="muted">
        Raise this if you use a lift kit or taller wheels. It is the underside of the frame; the layouts were drawn at {DEFAULT_FRAME_HEIGHT_IN} in.
        Everything bolted to the frame goes up with it. Bumpers keep their own height unless ticked, because the rules fix the zone they cover.
      </p>
      <p role="status">
        Overall height: <b>{downIn.toFixed(1)} in</b> with the intake down, <b>{foldedIn === null ? "cannot fold" : `${foldedIn.toFixed(1)} in`}</b> folded up.{" "}
        <span className="muted">Rollers, joints and bumpers only, no side plates.</span>
      </p>
    </div>
  );
}
