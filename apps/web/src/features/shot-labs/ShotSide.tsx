import { useMemo } from "react";
import { flyShot, openingFrame, openingHalf, shotFlightInput, withSpeed, type FlightFrame, type ShotMapInput, type ShotRow } from "@frckickoff/shared";
import { useWidth } from "./useWidth";

/** Side view of one row's shot, with the shots that are just inside the low and high RPM limits. */
export function ShotSide({ input, row }: { input: ShotMapInput; row: ShotRow }) {
  const [box, width] = useWidth();
  const key = JSON.stringify([input, row.distanceIn, row.angleDeg, row.exitFps, row.lowPct, row.highPct]);
  const paths = useMemo(() => {
    if (!row.ok) return null;
    const shot = shotFlightInput(input, row.distanceIn, row.angleDeg, row.exitFps);
    const fly = (k: number): FlightFrame[] => flyShot({ ...shot, launch: withSpeed(shot.launch, row.exitFps * k, true) }, { dt: 1 / 240 }).frames;
    return { mid: fly(1), low: fly(1 - row.lowPct / 100), high: fly(1 + row.highPct / 100) };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const { goal } = input;
  const d = row.distanceIn;
  const half = openingHalf(goal).up;
  const up = openingFrame(goal).up;
  const top = goal.shape === "top";
  // the two ends of the opening as seen from the side
  const a = { x: d - up[0] * half, z: goal.centreIn - up[2] * half };
  const b = { x: d + up[0] * half, z: goal.centreIn + up[2] * half };
  const all = paths ? [...paths.mid, ...paths.low, ...paths.high] : [];
  const xMax = Math.max(b.x, a.x, d, ...all.map((f) => f.p[0])) + 8;
  const zMax = Math.max(b.z, a.z, ...all.map((f) => f.p[2])) + 14;
  const L = 34;
  const scale = Math.min((width - L - 10) / xMax, 300 / zMax);
  const height = zMax * scale + 34;
  const px = (x: number) => L + x * scale;
  const py = (z: number) => height - 26 - z * scale;
  const line = (frames: FlightFrame[]) => frames.filter((f) => f.p[0] <= xMax).map((f, i) => `${i ? "L" : "M"}${px(f.p[0]).toFixed(1)} ${py(f.p[2]).toFixed(1)}`).join(" ");
  const feet = Array.from({ length: Math.floor(xMax / 12) + 1 }, (_, i) => i).filter((f) => f % (scale * 12 < 28 ? 4 : 2) === 0);

  return (
    <div ref={box}>
      <svg className="slab-svg" height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Side view of the shot: distance across, height up">
        <line x1={L} x2={width - 4} y1={py(0)} y2={py(0)} className="slab-floor" />
        {feet.map((f) => (
          <text key={f} x={px(f * 12)} y={py(0) + 14} textAnchor="middle">
            {f} ft
          </text>
        ))}
        <text x={4} y={14}>height</text>
        <text x={width - 6} y={height - 2} textAnchor="end">distance</text>
        <line x1={px(a.x)} y1={py(a.z)} x2={px(b.x)} y2={py(b.z)} className="slab-goal" />
        {top && [a, b].map((e, i) => <line key={i} x1={px(e.x)} y1={py(e.z)} x2={px(e.x)} y2={py(e.z) + 14} className="slab-goal" />)}
        <text x={Math.min(px(d), width - 60)} y={py(Math.max(a.z, b.z)) - 8} textAnchor="middle">
          goal {(goal.centreIn / 12).toFixed(1)} ft up
        </text>
        <circle cx={px(0)} cy={py(input.releaseIn)} r={4} className="slab-release" />
        {paths && (
          <>
            <path d={line(paths.low)} className="slab-arc low" />
            <path d={line(paths.high)} className="slab-arc high" />
            <path d={line(paths.mid)} className="slab-arc" />
          </>
        )}
      </svg>
      {paths ? (
        <div className="slab-legend">
          <span><i className="mid" />table RPM</span>
          <span><i className="low" />{row.lowPct.toFixed(1)} % slower (dashed)</span>
          <span><i className="high" />{row.highPct.toFixed(1)} % faster (dotted)</span>
        </div>
      ) : (
        <p className="muted">No shot to draw at this distance.</p>
      )}
    </div>
  );
}
