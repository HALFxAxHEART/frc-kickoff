import type { MovingShotResult, MovingPoint } from "@frckickoff/shared";
import { useWidth } from "./useWidth";

const ROBOT_IN = 30;

/** Seen from above. Field +x is up the page and +y is to the left. */
export function TopView({ result, headingDeg }: { result: MovingShotResult; headingDeg: number }) {
  const [box, width] = useWidth();
  const { shooterAtRelease: s, goal, virtualGoal, velocity } = result;
  // the arrow shows where the shooter gets to in half a second
  const tip = { x: s.x + velocity.x * 0.5, y: s.y + velocity.y * 0.5 };
  // where a shot aimed as if standing still would land
  const ux = (goal.x - s.x) / Math.max(1e-9, result.realDistanceIn);
  const uy = (goal.y - s.y) / Math.max(1e-9, result.realDistanceIn);
  const land = { x: goal.x + ux * result.missLongIn - uy * result.missLeftIn, y: goal.y + uy * result.missLongIn + ux * result.missLeftIn };
  const pts: MovingPoint[] = [{ x: 0, y: 0 }, s, goal, virtualGoal, tip, land];
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const pad = 30;
  const [x0, x1, y0, y1] = [Math.min(...xs) - pad, Math.max(...xs) + pad, Math.min(...ys) - pad, Math.max(...ys) + pad];
  const scale = Math.min(width / (y1 - y0), 420 / (x1 - x0));
  const height = Math.max(220, (x1 - x0) * scale);
  const px = (p: MovingPoint) => width / 2 - (p.y - (y0 + y1) / 2) * scale;
  const py = (p: MovingPoint) => height / 2 - (p.x - (x0 + x1) / 2) * scale;
  const half = (ROBOT_IN / 2) * scale;
  const line = (a: MovingPoint, b: MovingPoint, cls: string) => <line x1={px(a)} y1={py(a)} x2={px(b)} y2={py(b)} className={cls} />;
  const speed = Math.hypot(velocity.x, velocity.y);
  const head = Math.atan2(py(tip) - py(s), px(tip) - px(s));
  const origin = { x: 0, y: 0 };
  const label = (p: MovingPoint, text: string, dy: number) => (
    <text x={Math.min(width - 4 - text.length * 3, Math.max(4 + text.length * 3, px(p)))} y={py(p) + dy} textAnchor="middle" className="slab-label">
      {text}
    </text>
  );

  return (
    <div ref={box}>
      <svg className="slab-svg" height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Top view: robot, its velocity, the real goal and the virtual goal">
        <g transform={`translate(${px(origin)} ${py(origin)}) rotate(${-headingDeg})`}>
          <rect x={-half} y={-half} width={half * 2} height={half * 2} rx={3} className="slab-robot" />
          <line x1={0} y1={-half} x2={0} y2={-half - 8} className="slab-toreal" />
        </g>
        {line(s, goal, "slab-toreal")}
        {line(s, virtualGoal, "slab-aim")}
        <circle cx={px(goal)} cy={py(goal)} r={10} className="slab-real" />
        <circle cx={px(virtualGoal)} cy={py(virtualGoal)} r={10} className="slab-virtual" />
        {result.missIn > 1 && (
          <>
            <path d={`M${px(land) - 6} ${py(land) - 6}l12 12m0 -12l-12 12`} className="slab-miss" />
            {label(land, "miss if uncorrected", 22)}
          </>
        )}
        {speed > 1 && (
          <>
            {line(s, tip, "slab-vel")}
            <path d={`M${px(tip)} ${py(tip)}L${px(tip) - 10 * Math.cos(head - 0.45)} ${py(tip) - 10 * Math.sin(head - 0.45)}L${px(tip) - 10 * Math.cos(head + 0.45)} ${py(tip) - 10 * Math.sin(head + 0.45)}Z`} className="slab-velhead" />
            {label(tip, "velocity", -8)}
          </>
        )}
        <circle cx={px(s)} cy={py(s)} r={4} className="slab-release" />
        {label(goal, "real goal", -16)}
        {speed > 1 && label(virtualGoal, "aim here", 24)}
        {label(origin, "robot", half + 14)}
      </svg>
    </div>
  );
}
