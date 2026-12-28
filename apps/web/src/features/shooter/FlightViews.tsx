import { useEffect, useRef, useState, type ReactNode } from "react";
import { solidDrawing, type Pt } from "./pieceDraw";
import { boundingRadiusIn } from "@frckickoff/shared";
import type { FlightFrame, FlightGoal, FlightInput, FlightPiece, FlightResult, FlightResultKind, SpreadRun, Vec3 } from "@frckickoff/shared";

export const RESULT_TEXT: Record<FlightResultKind, string> = {
  inner: "INNER",
  outer: "OUTER",
  rim: "Hit the rim",
  short: "Short",
  long: "Long",
  wide: "Wide",
};

export function resultText(result: FlightResultKind, goal: FlightGoal): string {
  if (result === "outer" && !goal.inner) return "IN";
  return RESULT_TEXT[result];
}

export const resultColor = (r: FlightResultKind): string =>
  r === "inner" ? "var(--series-3)" : r === "outer" ? "var(--series-1)" : r === "rim" ? "var(--series-4)" : "var(--status-critical)";

export interface ShownShot {
  input: FlightInput;
  result: FlightResult;
}

// ---------------------------------------------------------------- the piece as seen in one view

/** A ball or football seen along the third axis is exactly an ellipse. */
function ellipse(piece: FlightPiece, axis: Vec3, e1: Vec3, e2: Vec3): { rx: number; ry: number; deg: number } {
  const u1 = e1[0] * axis[0] + e1[1] * axis[1] + e1[2] * axis[2];
  const u2 = e2[0] * axis[0] + e2[1] * axis[1] + e2[2] * axis[2];
  const R = piece.diaIn / 2;
  const own = piece.shape === "football" ? piece.lengthIn / 2 : R;
  const extra = own * own - R * R;
  const a = R * R + extra * u1 * u1;
  const b = extra * u1 * u2;
  const c = R * R + extra * u2 * u2;
  const mid = (a + c) / 2;
  const half = Math.hypot((a - c) / 2, b);
  // screen y points down, so the angle is mirrored
  const deg = (-0.5 * Math.atan2(2 * b, a - c) * 180) / Math.PI;
  return { rx: Math.sqrt(mid + half), ry: Math.sqrt(Math.max(0.04, mid - half)), deg };
}

const points = (list: Pt[]) => list.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(" ");

function PieceShape({ piece, frame, e1, e2, cx, cy, spin, color }: { piece: FlightPiece; frame: FlightFrame; e1: Vec3; e2: Vec3; cx: number; cy: number; spin: number; color: string }) {
  if (piece.shape !== "ball" && piece.shape !== "football") {
    const d = solidDrawing(piece, frame, e1, e2);
    return (
      <g transform={`translate(${cx} ${cy})`}>
        <polygon points={points(d.outline)} fill={color} fillOpacity={0.3} stroke={color} strokeWidth={0.8} />
        {d.lines.map((l, i) => (
          <polyline key={i} points={points(l)} fill="none" stroke={color} strokeWidth={0.5} />
        ))}
      </g>
    );
  }
  const o = ellipse(piece, frame.axis, e1, e2);
  return (
    <g transform={`translate(${cx} ${cy}) rotate(${o.deg})`}>
      <ellipse rx={o.rx} ry={o.ry} fill={color} fillOpacity={0.3} stroke={color} strokeWidth={0.8} />
      {/* a mark going round shows the spin */}
      <line x1={0} y1={0} x2={o.rx * Math.cos(spin)} y2={o.ry * Math.sin(spin)} stroke={color} strokeWidth={1} />
    </g>
  );
}

/** A tumbling piece turns too fast to follow, so its pose is shown 8 times slower than it flies. */
const posed = (frames: FlightFrame[], i: number): FlightFrame => ({ ...frames[i]!, body: frames[Math.floor(i / 8)]!.body });

function spinRate(input: FlightInput): number {
  const l = input.launch;
  const rpm = l.backRpm || l.axisRpm || l.sideRpm;
  // shown slowed down so it does not strobe
  return ((rpm * 2 * Math.PI) / 60) / 8;
}

const DASHES = ["6 4", "2 3", "10 4 2 4"];
const COMPARE_COLORS = ["var(--series-7)", "var(--series-5)", "var(--text-secondary)"];

interface ViewProps {
  shot: ShownShot;
  compare: ShownShot[];
  index: number;
  robotHeightIn: number;
}

function Paths({ shot, compare, x, y }: { shot: ShownShot; compare: ShownShot[]; x: (p: Vec3) => number; y: (p: Vec3) => number }) {
  const points = (r: FlightResult) => r.frames.map((f) => `${x(f.p).toFixed(1)},${y(f.p).toFixed(1)}`).join(" ");
  return (
    <>
      {compare.map((c, i) => (
        <polyline key={i} points={points(c.result)} fill="none" stroke={COMPARE_COLORS[i]} strokeWidth={1.2} strokeDasharray={DASHES[i]} />
      ))}
      <polyline points={points(shot.result)} fill="none" stroke={resultColor(shot.result.result)} strokeWidth={2} />
    </>
  );
}

function Frame({ box, label, children, title }: { box: [number, number, number, number]; label: string; title: string; children: (font: number) => ReactNode }) {
  // text stays about 11 px on screen whatever the picture is scaled to
  const ref = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ w: 500, h: 300 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const watch = new ResizeObserver(() => setSize({ w: el.clientWidth || 500, h: el.clientHeight || 300 }));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const font = 11 * Math.max(box[2] / size.w, box[3] / Math.max(size.h, 1));
  return (
    <figure className="fl-view">
      <figcaption>{title}</figcaption>
      <svg ref={ref} viewBox={box.join(" ")} role="img" aria-label={label} style={{ fontSize: font }}>
        {children(font)}
      </svg>
    </figure>
  );
}

export function SideView({ shot, compare, index, robotHeightIn }: ViewProps) {
  const { input, result } = shot;
  const { goal, place, launch, piece } = input;
  const D = place.distanceIn;
  const depth = goal.shape !== "top" && goal.inner ? goal.inner.depthIn : 0;
  const half = (goal.shape === "rect" ? goal.heightIn : goal.widthIn) / 2;
  const all = [shot, ...compare];
  const apex = Math.max(...all.map((s) => s.result.apexIn), goal.shape === "top" ? goal.centreIn : goal.centreIn + half);
  const x0 = -44;
  const x1 = D + Math.max(depth, goal.shape === "top" ? half : 0) + 24;
  const z1 = apex + 22;
  const x = (p: Vec3) => p[0];
  const y = (p: Vec3) => z1 - p[2];
  const frame = posed(result.frames, Math.min(index, result.frames.length - 1));
  const wall = (px: number, gapLo: number, gapHi: number, key: string, color: string) => (
    <g key={key} stroke={color} strokeWidth={2.5}>
      <line x1={px} x2={px} y1={z1} y2={z1 - gapLo} />
      <line x1={px} x2={px} y1={z1 - gapHi} y2={z1 - gapHi - 10} />
    </g>
  );
  const apexFrame = result.frames.reduce((best, f) => (f.p[2] > best.p[2] ? f : best), result.frames[0]!);
  return (
    <Frame box={[x0, 0, x1 - x0, z1 + 14]} title="Side view (to scale, inches)" label={`Side view: ${resultText(result.result, goal)}`}>
      {(font) => (
        <>
          <line x1={x0} x2={x1} y1={z1} y2={z1} stroke="var(--text-secondary)" strokeWidth={1} />
          {/* robot: bumpers, body to the chosen height, shooter at the release point */}
          <rect x={-33} y={z1 - 7} width={33} height={5} fill="var(--series-1)" />
          <rect x={-30} y={z1 - robotHeightIn} width={27} height={Math.max(1, robotHeightIn - 7)} fill="var(--gridline)" stroke="var(--text-muted)" strokeWidth={0.6} />
          <circle cx={0} cy={z1 - launch.releaseIn} r={2} fill="var(--text-primary)" />
          <text x={x0 + 2} y={z1 + font + 1} fill="var(--text-muted)">{`robot ${robotHeightIn} in, release ${launch.releaseIn} in`}</text>
          {goal.shape === "top" ? (
            <g stroke="var(--text-primary)" strokeWidth={2} fill="none">
              <path d={`M ${D - half} ${z1 - goal.centreIn} l 8 14 M ${D + half} ${z1 - goal.centreIn} l -8 14`} />
              <line x1={D - half} x2={D + half} y1={z1 - goal.centreIn} y2={z1 - goal.centreIn} strokeDasharray="4 3" strokeWidth={1} />
            </g>
          ) : (
            wall(D, goal.centreIn - half, goal.centreIn + half, "outer", "var(--text-primary)")
          )}
          {goal.shape !== "top" && goal.inner && wall(D + depth, goal.inner.centreIn - goal.inner.diaIn / 2, goal.inner.centreIn + goal.inner.diaIn / 2, "inner", "var(--text-secondary)")}
          <text x={D - 3} y={z1 + font + 1} textAnchor="end" fill="var(--text-muted)">{`${(D / 12).toFixed(1)} ft`}</text>
          <text x={x1 - 2} y={z1 - goal.centreIn - (goal.shape === "top" ? 4 : half + 12)} textAnchor="end" fill="var(--text-muted)">{`${goal.centreIn} in`}</text>
          <Paths shot={shot} compare={compare} x={x} y={y} />
          <circle cx={apexFrame.p[0]} cy={y(apexFrame.p)} r={1.8} fill="var(--text-primary)" />
          <text x={Math.min(apexFrame.p[0], D - 6)} y={y(apexFrame.p) - piece.diaIn / 2 - 3} textAnchor="end" fill="var(--text-primary)">{`apex ${(result.apexIn / 12).toFixed(1)} ft`}</text>
          {frame && <PieceShape piece={piece} frame={frame} e1={[1, 0, 0]} e2={[0, 0, 1]} cx={x(frame.p)} cy={y(frame.p)} spin={spinRate(input) * frame.t} color={resultColor(result.result)} />}
        </>
      )}
    </Frame>
  );
}

export function TopView({ shot, compare, index }: ViewProps) {
  const { input, result } = shot;
  const { goal, place, piece } = input;
  const D = place.distanceIn;
  const gy = -place.offsetIn;
  const depth = goal.shape !== "top" && goal.inner ? goal.inner.depthIn : 0;
  const half = goal.shape === "hexagon" ? goal.widthIn / Math.sqrt(3) : goal.widthIn / 2;
  const ys = [0, gy + half, gy - half, ...[shot, ...compare].flatMap((s) => s.result.frames.map((f) => f.p[1]))];
  const hi = Math.max(...ys) + 24;
  const lo = Math.min(...ys) - 24;
  const x0 = -44;
  const x1 = D + Math.max(depth, goal.shape === "top" ? half : 0) + 24;
  const x = (p: Vec3) => p[0];
  const y = (p: Vec3) => hi - p[1];
  const frame = posed(result.frames, Math.min(index, result.frames.length - 1));
  const inner = goal.shape !== "top" ? goal.inner : null;
  return (
    <Frame box={[x0, 0, x1 - x0, hi - lo]} title="From above (robot's left is up)" label="View from above">
      {(font) => (
        <>
          <line x1={x0} x2={x1} y1={hi - gy} y2={hi - gy} stroke="var(--gridline)" strokeDasharray="5 5" />
          <rect x={-33} y={hi - 16} width={33} height={32} fill="var(--gridline)" stroke="var(--series-1)" strokeWidth={2} />
          {goal.shape === "top" ? (
            <circle cx={D} cy={hi - gy} r={half} fill="none" stroke="var(--text-primary)" strokeWidth={1.5} />
          ) : (
            <line x1={D} x2={D} y1={hi - gy - half} y2={hi - gy + half} stroke="var(--text-primary)" strokeWidth={2.5} />
          )}
          {inner && <line x1={D + depth} x2={D + depth} y1={hi - gy - inner.diaIn / 2} y2={hi - gy + inner.diaIn / 2} stroke="var(--series-3)" strokeWidth={2.5} />}
          <text x={x0 + 2} y={font} fill="var(--text-muted)">{place.offsetIn === 0 ? "straight on" : `robot ${Math.abs(place.offsetIn)} in ${place.offsetIn > 0 ? "left" : "right"} of the goal`}</text>
          <Paths shot={shot} compare={compare} x={x} y={y} />
          {frame && <PieceShape piece={piece} frame={frame} e1={[1, 0, 0]} e2={[0, 1, 0]} cx={x(frame.p)} cy={y(frame.p)} spin={spinRate(input) * frame.t} color={resultColor(result.result)} />}
        </>
      )}
    </Frame>
  );
}

/** Looking at the goal from the robot (top goal: looking down into it). */
export function GoalView({ shot, spread }: { shot: ShownShot; spread: SpreadRun | null }) {
  const { input, result } = shot;
  const { goal, place, launch, piece } = input;
  const top = goal.shape === "top";
  const inner = top ? null : goal.inner;
  const halfW = goal.shape === "hexagon" ? goal.widthIn / Math.sqrt(3) : goal.widthIn / 2;
  const halfH = top ? goal.widthIn / 2 : (goal.shape === "rect" ? goal.heightIn : goal.widthIn) / 2;
  const w = Math.max(halfW, halfH * 1.2) * 1.9;
  // stretch the picture when a big or badly aimed piece would be cut off
  const h = Math.max(halfH * 1.9, result.hit ? Math.abs(result.hit.up) + boundingRadiusIn(piece) * 1.1 : 0);
  const sx = (left: number) => -left;
  const sy = (up: number) => -up;
  const hex = [0, 60, 120, 180, 240, 300].map((d) => `${(halfW * Math.cos((d * Math.PI) / 180)).toFixed(2)},${(halfW * Math.sin((d * Math.PI) / 180)).toFixed(2)}`).join(" ");

  // the inner circle as it lines up from the release point: farther away, so smaller and shifted by perspective
  const k = inner ? place.distanceIn / (place.distanceIn + inner.depthIn) : 1;
  const releaseLeft = place.offsetIn;
  const releaseUp = launch.releaseIn - goal.centreIn;

  const hitFrame = result.hit
    ? result.frames.reduce((best, f) => {
        const off = (q: FlightFrame) => (top ? Math.hypot(q.p[2] - goal.centreIn, q.p[0] - place.distanceIn) : Math.abs(q.p[0] - place.distanceIn));
        return off(f) < off(best) ? f : best;
      }, result.frames[0]!)
    : null;

  return (
    <Frame box={[-w, -h, 2 * w, 2 * h]} title={top ? "What the goal sees (from above, far side up)" : "What the goal sees (from the robot)"} label="Where shots land on the goal">
      {(font) => (
        <>
          {goal.shape === "hexagon" && <polygon points={hex} fill="none" stroke="var(--text-primary)" strokeWidth={1} />}
          {goal.shape === "rect" && <rect x={-halfW} y={-halfH} width={halfW * 2} height={halfH * 2} fill="none" stroke="var(--text-primary)" strokeWidth={1} />}
          {(goal.shape === "circle" || top) && <circle r={halfW} fill="none" stroke="var(--text-primary)" strokeWidth={1} />}
          {inner && (
            <>
              <circle cy={sy(inner.centreIn - goal.centreIn)} r={inner.diaIn / 2} fill="none" stroke="var(--series-3)" strokeWidth={0.8} />
              <circle
                cx={sx(releaseLeft * (1 - k))}
                cy={sy(releaseUp + (inner.centreIn - goal.centreIn - releaseUp) * k)}
                r={(inner.diaIn / 2) * k}
                fill="none"
                stroke="var(--series-3)"
                strokeWidth={0.5}
                strokeDasharray="2 1.5"
              />
            </>
          )}
          {spread?.shots.map((s, i) =>
            s.hit ? <circle key={i} cx={sx(s.hit.left)} cy={sy(s.hit.up)} r={w / 70} fill={resultColor(s.result)} fillOpacity={0.85} /> : null,
          )}
          {result.hit && hitFrame && (
            <PieceShape piece={piece} frame={posed(result.frames, result.frames.indexOf(hitFrame))} e1={[0, -1, 0]} e2={top ? [1, 0, 0] : [0, 0, 1]} cx={sx(result.hit.left)} cy={sy(result.hit.up)} spin={0} color={resultColor(result.result)} />
          )}
          {!result.hit && (
            <text y={h - font} textAnchor="middle" fill="var(--status-critical)">
              This shot never gets to the goal
            </text>
          )}
          {inner && (
            <text x={0} y={-h + font} textAnchor="middle" fill="var(--text-muted)">
              solid: inner; dashed: as lined up from robot
            </text>
          )}
        </>
      )}
    </Frame>
  );
}
