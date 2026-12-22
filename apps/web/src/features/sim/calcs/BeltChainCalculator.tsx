import { useMemo } from "react";
import { DRIVE_KINDS, driveResult, getDriveKind, nearestLoops, type DriveKind } from "@frckickoff/shared";
import { useSetupField } from "../setup/SetupScope";
import { Assumptions, Notice, NumField, Stat } from "./parts";

export function BeltChainCalculator() {
  const [kind, setKind] = useSetupField<DriveKind>("kind", "htd5");
  const [small, setSmall] = useSetupField("small", 18);
  const [large, setLarge] = useSetupField("large", 36);
  const [loop, setLoop] = useSetupField("loop", 100);
  const [targetIn, setTargetIn] = useSetupField("targetIn", 6);

  const spec = getDriveKind(kind);
  const s = Math.max(6, Math.round(small));
  const l = Math.max(6, Math.round(large));
  const count = Math.max(10, Math.round(loop));
  const res = useMemo(() => driveResult({ kind, teethSmall: s, teethLarge: l, loopCount: count }), [kind, s, l, count]);
  const options = useMemo(() => nearestLoops({ kind, teethSmall: s, teethLarge: l }, Math.max(0.5, targetIn)), [kind, s, l, targetIn]);
  const unit = spec.isChain ? "links" : "teeth";
  const meshWarn = res.teethInMesh !== null && !spec.isChain && res.teethInMesh < 6;
  const wrapWarn = res.smallWrapDeg !== null && spec.isChain && res.smallWrapDeg < 120;

  return (
    <div>
      <p className="lede">
        Centre distance for a belt or chain around two pulleys or sprockets, and which belt or chain lengths get closest to the centre distance you want. Includes the ratio, how far the belt wraps the small pulley, and how many teeth are in mesh.
      </p>
      <div className="two-col">
        <div className="card">
          <div className="field-row">
            <div className="field">
              <label>Type</label>
              <select value={kind} onChange={(e) => setKind(e.target.value as DriveKind)}>
                {DRIVE_KINDS.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.label}
                  </option>
                ))}
              </select>
            </div>
            <NumField label="Small pulley/sprocket (teeth)" value={small} onChange={setSmall} step={1} min={6} />
            <NumField label="Large pulley/sprocket (teeth)" value={large} onChange={setLarge} step={1} min={6} />
          </div>
          <NumField label={spec.isChain ? "Chain length (links)" : "Belt length (teeth)"} value={loop} onChange={setLoop} step={spec.isChain ? 2 : 1} min={10} hint={spec.isChain ? "Use an even number of links. An odd count needs an offset link, which is weaker." : "The tooth count on the belt's part number."} />
          <h3>Find a belt for a target</h3>
          <NumField label="Centre distance I want (in)" value={targetIn} onChange={setTargetIn} step={0.05} min={0.5} />
          <div className="calc-table-wrap">
            <table className="calc-table">
              <thead>
                <tr>
                  <th>{spec.isChain ? "Links" : "Teeth"}</th>
                  <th>Centre distance</th>
                  <th>Off target</th>
                </tr>
              </thead>
              <tbody>
                {options.map((o) => (
                  <tr key={o.loopCount}>
                    <td>{o.loopCount}</td>
                    <td>{o.centerDistanceIn.toFixed(3)} in</td>
                    <td style={{ color: Math.abs(o.errorIn) < 0.05 ? "var(--status-good)" : undefined }}>
                      {o.errorIn >= 0 ? "+" : ""}
                      {o.errorIn.toFixed(3)} in
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted" style={{ fontSize: "0.8rem" }}>
            These are every {unit} count near your target, not a stock list. Check which sizes the vendor actually sells, then use slotted holes or a tensioner to cover the gap.
          </p>
        </div>

        <div className="card">
          <h3>Result for {count} {unit}</h3>
          {res.centerDistanceIn === null ? (
            <Notice tone="bad">That {spec.isChain ? "chain" : "belt"} is too short to reach around both {spec.isChain ? "sprockets" : "pulleys"}. Use more {unit}.</Notice>
          ) : (
            <div className="calc-stats">
              <Stat label="Centre distance" value={`${res.centerDistanceIn.toFixed(3)} in`} sub={`${(res.centerDistanceIn * 25.4).toFixed(1)} mm`} tone="accent" />
              <Stat label="Ratio (large : small)" value={`${res.ratio.toFixed(3)} : 1`} sub={`${l}T / ${s}T`} />
              <Stat label="Wrap on small pulley" value={`${(res.smallWrapDeg as number).toFixed(0)}°`} />
              <Stat label="Teeth in mesh (small)" value={`${(res.teethInMesh as number).toFixed(1)}`} tone={meshWarn || wrapWarn ? "warn" : undefined} />
              <Stat label="Pitch diameters" value={`${res.pitchDiameterSmallIn.toFixed(3)} / ${res.pitchDiameterLargeIn.toFixed(3)} in`} sub="small / large" />
            </div>
          )}
          {meshWarn && <Notice tone="warn">Under 6 teeth in mesh on the small pulley. A common rule of thumb is at least 6 for a synchronous belt, or it can skip under load. Move the pulleys apart or use a bigger small pulley.</Notice>}
          {wrapWarn && <Notice tone="warn">Chain wraps the small sprocket less than 120°. A common rule of thumb is at least 120°. Move the sprockets apart or use a bigger small sprocket.</Notice>}
        </div>
      </div>
      <Assumptions>
        <li>Centre distance is solved exactly for an open loop around two pitch circles (belt: diameter = teeth × pitch ÷ π). Chain uses the same pitch-circle maths, which matches the standard chain-length formula.</li>
        <li>Pitches: HTD 5mm = 5 mm, GT2 3mm = 3 mm, #25 chain = 0.250 in, #35 chain = 0.375 in.</li>
        <li>Real belts stretch and chain has slack, so leave adjustment. Do not size for zero slack.</li>
        <li>Pitch diameters shown for chain sprockets use pitch ÷ sin(180° ÷ teeth).</li>
      </Assumptions>
    </div>
  );
}
