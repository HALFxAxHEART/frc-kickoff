import type { AimChoice } from "@frckickoff/shared";

const CX = 170;
const CY = 170;

/** 0° is the front of the robot (up), positive angles turn counter-clockwise, seen from above. */
const pt = (deg: number, r: number) => ({ x: CX - r * Math.sin((deg * Math.PI) / 180), y: CY - r * Math.cos((deg * Math.PI) / 180) });

function arc(from: number, to: number, radius: (f: number) => number): string {
  const steps = Math.max(2, Math.ceil(Math.abs(to - from) / 4));
  return Array.from({ length: steps + 1 }, (_, i) => {
    const f = i / steps;
    const p = pt(from + (to - from) * f, radius(f));
    return `${i ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
  }).join(" ");
}

export function TurretDrawing({ minDeg, maxDeg, currentDeg, targetDeg, choice }: { minDeg: number; maxDeg: number; currentDeg: number; targetDeg: number; choice: AimChoice }) {
  const span = Math.min(1080, Math.max(0, maxDeg - minDeg));
  // the travel band spirals outwards so that overlap stays visible
  const band = (a: number) => 92 + (span > 0 ? ((a - minDeg) / span) * 22 : 0);
  const aim = pt(choice.angleDeg, 122);
  const now = pt(currentDeg, 84);
  const want = pt(targetDeg, 132);
  const moving = Math.abs(choice.moveDeg) > 0.5;
  const moveColor = choice.unwraps ? "var(--status-warning)" : "var(--series-3)";
  const tip = pt(choice.angleDeg, 58);
  const back = pt(choice.angleDeg - Math.sign(choice.moveDeg) * Math.min(9, Math.abs(choice.moveDeg)), 58);
  const along = { x: tip.x - back.x, y: tip.y - back.y };
  const len = Math.hypot(along.x, along.y) || 1;
  const ux = along.x / len;
  const uy = along.y / len;
  return (
    <svg className="pl-svg" viewBox="0 0 340 345" role="img" aria-label={`Top view of the turret. Travel ${minDeg} to ${maxDeg} degrees, pointing at ${currentDeg} degrees.`}>
      <rect x={CX - 52} y={CY - 52} width={104} height={104} rx={8} fill="var(--gridline)" fillOpacity={0.5} stroke="var(--baseline)" />
      <text x={CX} y={14} textAnchor="middle">front of robot (0°)</text>
      <path d={`M${CX - 5} 25 L${CX} 18 L${CX + 5} 25 Z`} fill="var(--text-muted)" />
      {maxDeg - minDeg < 360 && (
        <>
          <path d={`M${CX} ${CY} ${arc(maxDeg, minDeg + 360, () => 114).replace("M", "L")} Z`} fill="var(--status-critical)" fillOpacity={0.18} />
          <text x={pt((maxDeg + minDeg + 360) / 2, 76).x} y={pt((maxDeg + minDeg + 360) / 2, 76).y} textAnchor="middle">dead zone</text>
        </>
      )}
      <path d={arc(minDeg, minDeg + span, (f) => 92 + f * 22)} fill="none" stroke="var(--series-1)" strokeWidth={5} strokeOpacity={0.75} />
      {[minDeg, maxDeg].map((a) => {
        const inner = pt(a, band(a) - 9);
        const outer = pt(a, band(a) + 9);
        return <line key={a} x1={inner.x} y1={inner.y} x2={outer.x} y2={outer.y} stroke="var(--text-primary)" strokeWidth={3} />;
      })}
      <line x1={CX} y1={CY} x2={want.x} y2={want.y} stroke="var(--series-2)" strokeWidth={2} strokeDasharray="6 4" />
      <circle cx={want.x} cy={want.y} r={7} fill="none" stroke="var(--series-2)" strokeWidth={3} />
      <line x1={CX} y1={CY} x2={now.x} y2={now.y} stroke="var(--text-primary)" strokeWidth={8} strokeLinecap="round" />
      <line x1={CX} y1={CY} x2={aim.x} y2={aim.y} stroke={moveColor} strokeWidth={2} />
      {moving && (
        <>
          <path d={arc(currentDeg, choice.angleDeg, () => 58)} fill="none" stroke={moveColor} strokeWidth={3} />
          <path d={`M${tip.x + ux * 4} ${tip.y + uy * 4} L${tip.x - ux * 6 - uy * 6} ${tip.y - uy * 6 + ux * 6} L${tip.x - ux * 6 + uy * 6} ${tip.y - uy * 6 - ux * 6} Z`} fill={moveColor} />
        </>
      )}
      <circle cx={CX} cy={CY} r={9} fill="var(--surface)" stroke="var(--text-primary)" strokeWidth={2} />
      <text x={8} y={318}>Thick line: turret now. Dashed ring: target.</text>
      <text x={8} y={334}>Blue band: travel, ends marked. Arrow: the way it turns.</text>
    </svg>
  );
}
