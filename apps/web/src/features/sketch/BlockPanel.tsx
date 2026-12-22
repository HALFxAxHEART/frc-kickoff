import { Link } from "react-router-dom";
import { encodeSetupParams, poseValue, type ArmMass, type Block, type Concept, type Pose } from "@frckickoff/shared";
import { NumField } from "../sim/calcs/parts";

/** Link to the matching calculator with this sketch's lengths and weights filled in. */
function calculatorLink(concept: Concept, block: Block): { to: string; label: string } | null {
  const riders = concept.blocks.filter((b) => b.mount === block.id);
  if (block.type === "elevator") {
    const carried = riders.reduce((s, b) => s + b.weightLb + (b.type === "arm" ? concept.blocks.filter((c) => c.mount === b.id).reduce((t, c) => t + c.weightLb, 0) : 0), 0);
    return { to: `/elevator?s=${encodeSetupParams({ travelIn: block.travelIn, movingStages: block.stages, carriageLb: Number((block.carriageLb + carried).toFixed(2)) })}`, label: "Open in the elevator calculator" };
  }
  if (block.type === "arm") {
    const masses: ArmMass[] = [
      { name: block.name, weightLb: block.weightLb, distIn: block.lengthIn / 2, lengthIn: block.lengthIn },
      ...riders.map((r) => ({ name: r.name, weightLb: r.weightLb, distIn: block.lengthIn, lengthIn: 0 })),
    ];
    return { to: `/arm?s=${encodeSetupParams({ armLengthIn: block.lengthIn, startDeg: block.minDeg, endDeg: block.maxDeg, masses })}`, label: "Open in the arm calculator" };
  }
  return null;
}

export function BlockPanel({
  concept,
  block,
  pose,
  onPatch,
  onPoseValue,
  onDuplicate,
  onDelete,
  snap,
}: {
  concept: Concept;
  block: Block;
  pose: Pose;
  onPatch: (patch: Partial<Block>) => void;
  onPoseValue: (v: number) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  snap: number;
}) {
  const t = block.type;
  const stowed = t === "intake" && poseValue(block, pose) === 0;
  const mounts = concept.blocks.filter((b) => b.id !== block.id && (b.type === "elevator" || b.type === "arm") && b.mount !== block.id);
  const link = calculatorLink(concept, block);
  const nudge = (dx: number, dy: number) => onPatch(stowed ? { stowX: block.stowX + dx, stowY: block.stowY + dy } : { x: block.x + dx, y: block.y + dy });
  const F = (label: string, key: keyof Block, step = 0.5, min?: number, max?: number) => (
    <NumField label={label} value={block[key] as number} onChange={(v) => onPatch({ [key]: v })} step={step} min={min} max={max} />
  );

  return (
    <div>
      <div className="field">
        <label>Name</label>
        <input type="text" maxLength={40} value={block.name} onChange={(e) => onPatch({ name: e.target.value })} />
      </div>

      {t === "elevator" && <NumField label={`Raised in "${pose.name}" (in)`} value={poseValue(block, pose)} onChange={onPoseValue} step={1} min={0} max={block.travelIn} />}
      {t === "arm" && <NumField label={`Angle in "${pose.name}" (°)`} value={poseValue(block, pose)} onChange={onPoseValue} step={5} min={block.minDeg} max={block.maxDeg} />}
      {t === "shooter" && <NumField label={`Exit angle in "${pose.name}" (°)`} value={poseValue(block, pose)} onChange={onPoseValue} step={5} min={-90} max={180} />}
      {t === "intake" && (
        <div className="field">
          <label>In "{pose.name}" it is</label>
          <select value={poseValue(block, pose)} onChange={(e) => onPoseValue(Number(e.target.value))}>
            <option value={0}>Stowed</option>
            <option value={1}>Deployed</option>
          </select>
        </div>
      )}

      <div className="field-row">
        {stowed ? F("Stowed: forward (in)", "stowX") : F(t === "arm" ? "Pivot: forward (in)" : "Forward of centre (in)", "x")}
        {stowed ? F("Stowed: bottom up (in)", "stowY") : F(t === "arm" ? "Pivot: height (in)" : "Up from floor (in)", "y")}
      </div>
      <div className="sk-nudge" aria-label="Nudge">
        <button onClick={() => nudge(-snap, 0)} aria-label="Move back">←</button>
        <button onClick={() => nudge(snap, 0)} aria-label="Move forward">→</button>
        <button onClick={() => nudge(0, snap)} aria-label="Move up">↑</button>
        <button onClick={() => nudge(0, -snap)} aria-label="Move down">↓</button>
      </div>

      <div className="field-row">
        {t === "elevator" && (
          <>
            {F("Frame height (in)", "heightIn", 1, 1)}
            {F("Travel (in)", "travelIn", 1, 0)}
            {F("Moving stages", "stages", 1, 0, 5)}
            {F("Lean forward (°)", "tiltDeg", 1, -90, 90)}
            {F("Carriage weight (lb)", "carriageLb", 0.5, 0)}
          </>
        )}
        {t === "arm" && (
          <>
            {F("Length (in)", "lengthIn", 0.5, 1)}
            {F("Lowest angle (°)", "minDeg", 5)}
            {F("Highest angle (°)", "maxDeg", 5)}
          </>
        )}
        {t === "intake" && !stowed && (
          <>
            {F("Deployed length (in)", "w", 0.5, 0.5)}
            {F("Deployed height (in)", "h", 0.5, 0.5)}
          </>
        )}
        {stowed && (
          <>
            {F("Stowed length (in)", "stowW", 0.5, 0.5)}
            {F("Stowed height (in)", "stowH", 0.5, 0.5)}
          </>
        )}
        {t === "shooter" && (
          <>
            {F("Wheel diameter (in)", "diaIn", 0.25, 0.5)}
            {F("Gap to hood (in)", "gapIn", 0.25, 0)}
          </>
        )}
        {t === "piece" && F("Diameter (in)", "diaIn", 0.25, 0.5)}
        {(t === "box" || (t === "field" && !block.round)) && (
          <>
            {F("Length (in)", "w", 0.5, 0.5)}
            {F("Height (in)", "h", 0.5, 0.5)}
          </>
        )}
        {t === "field" && block.round && F("Diameter (in)", "diaIn", 0.5, 0.5)}
        {F("Width side to side (in)", "widthIn", 0.5, 0)}
        {F("Sideways, + = left (in)", "z", 0.5)}
        {t !== "field" && F(t === "elevator" ? "Frame + stages weight (lb)" : "Weight (lb)", "weightLb", 0.5, 0)}
      </div>
      {t === "field" && (
        <label style={{ display: "flex", gap: 8, width: "auto" }}>
          <input type="checkbox" style={{ width: "auto" }} checked={block.round} onChange={(e) => onPatch({ round: e.target.checked })} /> Round
        </label>
      )}
      {t !== "field" && t !== "elevator" && mounts.length > 0 && (
        <div className="field">
          <label>Attached to</label>
          <select
            value={block.mount}
            onChange={(e) => {
              const to = concept.blocks.find((b) => b.id === e.target.value);
              // On an arm the position is measured from the arm tip.
              onPatch(to?.type === "arm" ? { mount: to.id, x: 0, y: 0 } : { mount: e.target.value });
            }}
          >
            <option value="">The frame</option>
            {mounts.map((m) => (
              <option key={m.id} value={m.id}>
                {m.type === "arm" ? `Tip of ${m.name}` : `Carriage of ${m.name}`}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="calc-linkrow">
        {link && (
          <Link className="button" to={link.to}>
            {link.label} →
          </Link>
        )}
        <button onClick={onDuplicate}>Duplicate</button>
        <button className="danger" onClick={onDelete}>
          Remove
        </button>
      </div>
    </div>
  );
}
