import type { ClimbInput } from "@frckickoff/shared";

/** Side view. `at` runs 0 (start) to 1 (top). Not to scale beyond the lift itself. */
export function ClimbDrawing({ input, liftIn, at, partner }: { input: ClimbInput; liftIn: number; at: number; partner: boolean }) {
  if (input.kind === "arm") {
    const a = ((input.startDeg + (input.endDeg - input.startDeg) * at) * Math.PI) / 180;
    const px = 100;
    const py = 130;
    const end = (ang: number) => ({ x: px + 130 * Math.cos(ang), y: py - 130 * Math.sin(ang) });
    const e = end(a);
    return (
      <svg className="pl-svg" viewBox="0 0 320 290" role="img" aria-label={`Arm climber swinging from ${input.startDeg} to ${input.endDeg} degrees`}>
        <line x1={20} x2={300} y1={py} y2={py} stroke="var(--gridline)" strokeDasharray="4 4" />
        {[input.startDeg, input.endDeg].map((d, i) => {
          const p = end((d * Math.PI) / 180);
          return (
            <g key={i}>
              <line x1={px} y1={py} x2={p.x} y2={p.y} stroke="var(--text-muted)" strokeDasharray="4 4" />
              <text x={Math.min(290, p.x + 6)} y={p.y + (i ? -6 : 14)}>{i ? "end" : "start"}</text>
            </g>
          );
        })}
        <line x1={px} y1={py} x2={e.x} y2={e.y} stroke="var(--series-1)" strokeWidth={6} strokeLinecap="round" />
        <circle cx={e.x} cy={e.y} r={14} fill="var(--series-2)" />
        <circle cx={px} cy={py} r={8} fill="var(--text-primary)" />
        <text x={px} y={py - 14} textAnchor="middle">pivot</text>
        <text x={8} y={282}>Orange dot: robot centre of gravity, {input.armIn} in from the pivot. Angles from level.</text>
      </svg>
    );
  }
  const floor = 265;
  const scale = 140 / Math.max(24, input.heightIn);
  const rise = input.heightIn * scale * at;
  const top = floor - 62 - rise;
  const bar = floor - 62 - input.heightIn * scale - 34;
  return (
    <svg className="pl-svg" viewBox="0 0 320 290" role="img" aria-label={`Winch climb, lifting ${liftIn.toFixed(0)} inches`}>
      <line x1={20} x2={300} y1={floor} y2={floor} stroke="var(--baseline)" strokeWidth={3} />
      <circle cx={160} cy={bar} r={8} fill="var(--text-muted)" />
      <text x={174} y={bar + 4}>rung</text>
      <line x1={160} y1={bar} x2={160} y2={top + 34} stroke="var(--series-4)" strokeWidth={3} />
      <rect x={105} y={top} width={110} height={52} rx={6} fill="var(--series-1)" fillOpacity={0.25} stroke="var(--series-1)" strokeWidth={2} />
      <circle cx={160} cy={top + 34} r={10} fill="var(--surface)" stroke="var(--text-primary)" strokeWidth={3} />
      <text x={174} y={top + 38}>drum</text>
      {partner && (
        <>
          <rect x={120} y={top + 54} width={80} height={14} rx={4} fill="var(--series-2)" />
          <text x={208} y={top + 66}>partner</text>
        </>
      )}
      <line x1={70} x2={70} y1={floor - 10} y2={floor - 10 - input.heightIn * scale} stroke="var(--text-muted)" />
      <line x1={64} x2={76} y1={floor - 10} y2={floor - 10} stroke="var(--text-muted)" />
      <line x1={64} x2={76} y1={floor - 10 - input.heightIn * scale} y2={floor - 10 - input.heightIn * scale} stroke="var(--text-muted)" />
      <text x={62} y={floor - 10 - (input.heightIn * scale) / 2} textAnchor="end">{input.heightIn} in</text>
      <text x={160} y={282} textAnchor="middle">height above start: {(input.heightIn * at).toFixed(1)} in</text>
    </svg>
  );
}
