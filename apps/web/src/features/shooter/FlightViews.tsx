import { useEffect, useRef, useState, type ReactNode } from "react";
import { solidDrawing, type Pt } from "./pieceDraw";
import { boundingRadiusIn, openingFrame, openingHalf } from "@frckickoff/shared";
import type { ErrorShot, FlightFrame, FlightGoal, FlightInput, FlightPiece, FlightResult, FlightResultKind, SpreadRun, Vec3 } from "@frckickoff/shared";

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

export const errorColor = (kind: ErrorShot["kind"]): string => (kind === "angle" ? "var(--series-4)" : "var(--series-7)");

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

/** A grid step in feet that keeps the lines and their numbers apart. */
const gridStep = (spanIn: number): number => [1, 2, 5, 10, 20].find((s) => s * 12 >= spanIn / 9) ?? 50;

const steps = (lo: number, hi: number, gap: number): number[] => Array.from({ length: Math.floor(hi / gap) - Math.ceil(lo / gap) + 1 }, (_, i) => (Math.ceil(lo / gap) + i) * gap);

/** The goal's real outline seen from the side. `D` = distance to the middle of the opening. */
function SideGoal({ goal, D, y }: { goal: FlightGoal; D: number; y: (heightIn: number) => number }) {
  const half = openingHalf(goal);
  const c = goal.centreIn;
  const main = { stroke: "var(--text-primary)", strokeWidth: 2.5, fill: "none" };
  const thin = { stroke: "var(--text-muted)", strokeWidth: 1, fill: "none" };
  if (goal.shape === "top") {
    const h = half.up;
    const rim = <line x1={D - h} x2={D + h} y1={y(c)} y2={y(c)} stroke="var(--text-primary)" strokeDasharray="4 3" strokeWidth={1} />;
    if (goal.outline === "rect") {
      // a hanging net: the rims and the sag between them
      const sag = Math.min(25, c - 6);
      return (
        <g>
          {rim}
          <path d={`M ${D - h} ${y(c)} Q ${D} ${y(c - 2 * sag)} ${D + h} ${y(c)}`} {...main} />
        </g>
      );
    }
    // funnel and the post under it (their depth is a drawing, not a size from the manual)
    const deep = Math.min(h * 1.1, c - 4);
    return (
      <g>
        {rim}
        <path d={`M ${D - h} ${y(c)} L ${D - h * 0.45} ${y(c - deep)} L ${D + h * 0.45} ${y(c - deep)} L ${D + h} ${y(c)}`} {...main} />
        <path d={`M ${D - h * 0.45} ${y(c - deep)} V ${y(0)} M ${D + h * 0.45} ${y(c - deep)} V ${y(0)}`} {...thin} />
      </g>
    );
  }
  const tilt = ((goal.tiltDeg ?? 0) * Math.PI) / 180;
  const up = openingFrame(goal).up;
  const low = { x: D - up[0] * half.up, z: c - up[2] * half.up };
  const high = { x: D + up[0] * half.up, z: c + up[2] * half.up };
  return (
    <g>
      {/* wall up to the bottom of the opening */}
      <line x1={low.x} x2={low.x} y1={y(0)} y2={y(low.z)} {...main} />
      {tilt > 0 ? (
        <>
          {/* the opening, then the hood over it */}
          <line x1={low.x} x2={high.x} y1={y(low.z)} y2={y(high.z)} stroke="var(--series-3)" strokeDasharray="4 3" strokeWidth={1.5} />
          <path d={`M ${high.x} ${y(high.z)} L ${low.x} ${y(high.z + 16)}`} {...main} />
        </>
      ) : (
        <line x1={high.x} x2={high.x} y1={y(high.z)} y2={y(high.z + 10)} {...main} />
      )}
      {goal.inner && (
        <path
          d={`M ${D + goal.inner.depthIn} ${y(0)} V ${y(goal.inner.centreIn - goal.inner.diaIn / 2)} M ${D + goal.inner.depthIn} ${y(goal.inner.centreIn + goal.inner.diaIn / 2)} v -10`}
          stroke="var(--text-secondary)"
          strokeWidth={2.5}
          fill="none"
        />
      )}
    </g>
  );
}

/** The top edge of the goal as drawn from the side, inches. */
function goalTopIn(goal: FlightGoal): number {
  if (goal.shape === "top") return goal.centreIn;
  const top = goal.centreIn + openingFrame(goal).up[2] * openingHalf(goal).up + ((goal.tiltDeg ?? 0) > 0 ? 16 : 10);
  return Math.max(top, goal.inner ? goal.inner.centreIn + goal.inner.diaIn / 2 + 10 : 0);
}

/** How far the goal reaches from its middle along the flight, inches. */
function goalReachIn(goal: FlightGoal): { before: number; after: number } {
  const half = openingHalf(goal);
  if (goal.shape === "top") return { before: half.up, after: half.up };
  const x = Math.abs(openingFrame(goal).up[0]) * half.up;
  return { before: x, after: Math.max(x, goal.inner?.depthIn ?? 0) };
}

/** How often the piece is drawn along the path: every 0.125 s of 120 frames a second. */
const GHOST_EVERY = 15;

export function SideView({ shot, compare, errors, index, robotHeightIn }: ViewProps & { errors: ErrorShot[] }) {
  const { input, result } = shot;
  const { goal, place, launch, piece } = input;
  const D = place.distanceIn;
  const all = [shot.result, ...compare.map((c) => c.result), ...errors.map((e) => e.result)];
  const apex = Math.max(...all.map((r) => r.apexIn), goalTopIn(goal));
  const reach = goalReachIn(goal);
  // past the goal and past the piece where the error shots end: their labels start here
  const clear = Math.max(D + reach.after, ...errors.map((e) => e.result.frames[e.result.frames.length - 1]!.p[0])) + piece.diaIn / 2;
  const right = Math.max(D + reach.after + 14, clear);
  const spanX = right + 44;
  // room for the numbers down the left and the error labels on the right
  const x0 = -44 - spanX * 0.07;
  const x1 = right + spanX * (errors.length ? 0.14 : 0.04);
  const z1 = apex + Math.max(22, spanX * 0.09);
  const bottom = Math.max(14, spanX * 0.06);
  const x = (p: Vec3) => p[0];
  const y = (p: Vec3) => z1 - p[2];
  const at = (heightIn: number) => z1 - heightIn;
  const frame = posed(result.frames, Math.min(index, result.frames.length - 1));
  const stepFt = gridStep(Math.max(x1 - x0, z1));
  const gap = stepFt * 12;
  // every 0.125 s until it gets to the goal
  const ghosts = result.frames.filter((f, i) => i % GHOST_EVERY === 0 && f.t <= result.timeS + 0.01);
  const apexFrame = result.frames.reduce((best, f) => (f.p[2] > best.p[2] ? f : best), result.frames[0]!);
  const line = (r: FlightResult) => r.frames.map((f) => `${x(f.p).toFixed(1)},${y(f.p).toFixed(1)}`).join(" ");
  return (
    <Frame box={[x0, 0, x1 - x0, z1 + bottom]} title="Side view (to scale)" label={`Side view: ${resultText(result.result, goal)}`}>
      {(font) => {
        // labels at the ends of the error arcs, pushed apart so they never sit on each other
        const labels = errors
          .map((e) => ({ e, end: e.result.frames[e.result.frames.length - 1]!.p }))
          // in one column, so no label sits on the goal, the piece or an arc
          .map((l) => ({ ...l, lx: Math.min(clear + font * 0.4, x1 - font * 2.7), ly: Math.min(y(l.end), z1 - 3) }))
          .sort((a, b) => a.ly - b.ly);
        labels.forEach((l, i) => {
          if (i > 0) l.ly = Math.max(l.ly, labels[i - 1]!.ly + font * 1.15);
        });
        const apexTop = at(Math.max(result.apexIn, ...errors.map((e) => e.result.apexIn))) - piece.diaIn / 2 - 3;
        // a wall goal stands up to the apex, so the label stays on the near side of it
        const apexRight = goal.shape === "top" ? x1 - font : D - reach.before - font * 0.5;
        return (
          <>
            <g stroke="var(--gridline)" strokeWidth={font / 16}>
              {steps(x0 - D, x1 - D, gap).map((v) => (
                <line key={`x${v}`} x1={D + v} x2={D + v} y1={0} y2={z1} />
              ))}
              {steps(0, z1, gap).map((v) => (
                <line key={`z${v}`} x1={x0} x2={x1} y1={at(v)} y2={at(v)} />
              ))}
            </g>
            <g fill="var(--text-muted)" style={{ fontSize: font * 0.9 }}>
              {steps(x0 - D + font, x1 - D - font, gap).map((v) => (
                <text key={v} x={D + v} y={z1 + font * 1.1} textAnchor="middle">
                  {Math.abs(v) / 12}
                </text>
              ))}
              {steps(gap, z1 - font, gap).map((v) => (
                <text key={v} x={x0 + 1} y={at(v) + font * 0.35}>
                  {v / 12}
                </text>
              ))}
            </g>
            <line x1={x0} x2={x1} y1={z1} y2={z1} stroke="var(--text-secondary)" strokeWidth={1.5} />
            {/* robot: bumpers, body to the chosen height, launcher at the release point */}
            <rect x={-33} y={z1 - 7} width={33} height={5} fill="var(--series-1)" />
            <rect x={-30} y={z1 - robotHeightIn} width={27} height={Math.max(1, robotHeightIn - 7)} fill="var(--gridline)" stroke="var(--text-muted)" strokeWidth={0.6} />
            <SideGoal goal={goal} D={D} y={at} />
            {errors.map((e) => (
              <polyline key={e.label} points={line(e.result)} fill="none" stroke={errorColor(e.kind)} strokeWidth={font / 11} strokeDasharray={e.kind === "speed" ? `${font * 0.2} ${font * 0.25}` : undefined} />
            ))}
            <Paths shot={shot} compare={compare} x={x} y={y} />
            {ghosts.map((f) => (
              <g key={f.t} opacity={0.45}>
                <PieceShape piece={piece} frame={f} e1={[1, 0, 0]} e2={[0, 0, 1]} cx={x(f.p)} cy={y(f.p)} spin={spinRate(input) * f.t} color={resultColor(result.result)} />
              </g>
            ))}
            {frame && <PieceShape piece={piece} frame={frame} e1={[1, 0, 0]} e2={[0, 0, 1]} cx={x(frame.p)} cy={y(frame.p)} spin={spinRate(input) * frame.t} color={resultColor(result.result)} />}
            <circle cx={0} cy={at(launch.releaseIn)} r={font * 0.3} fill="var(--text-primary)" />
            <circle cx={apexFrame.p[0]} cy={y(apexFrame.p)} r={font * 0.18} fill="var(--text-primary)" />
            <g fill="var(--text-primary)" stroke="var(--surface-raised)" strokeWidth={font * 0.25} paintOrder="stroke">
              <text x={Math.max(x0 + font * 7, Math.min(apexFrame.p[0], apexRight))} y={Math.max(font, apexTop)} textAnchor="end">{`top ${(result.apexIn / 12).toFixed(1)} ft`}</text>
              {labels.map((l) => (
                <text key={l.e.label} x={l.lx} y={l.ly} fill={errorColor(l.e.kind)}>
                  {l.e.label.replace(" ft/s", "")}
                </text>
              ))}
            </g>
          </>
        );
      }}
    </Frame>
  );
}

export function TopView({ shot, compare, index }: ViewProps) {
  const { input, result } = shot;
  const { goal, place, piece } = input;
  const D = place.distanceIn;
  const gy = -place.offsetIn;
  const reach = goalReachIn(goal);
  const half = openingHalf(goal).across;
  const ys = [0, gy + half, gy - half, ...[shot, ...compare].flatMap((s) => s.result.frames.map((f) => f.p[1]))];
  const hi = Math.max(...ys) + 24;
  const lo = Math.min(...ys) - 24;
  const x0 = -44;
  const x1 = D + reach.after + 24;
  const x = (p: Vec3) => p[0];
  const y = (p: Vec3) => hi - p[1];
  const frame = posed(result.frames, Math.min(index, result.frames.length - 1));
  const inner = goal.shape !== "top" ? goal.inner : null;
  const mid = hi - gy;
  const lean = (goal.tiltDeg ?? 0) > 0;
  const hex = [0, 60, 120, 180, 240, 300].map((d) => `${(D + half * Math.sin((d * Math.PI) / 180)).toFixed(2)},${(mid + half * Math.cos((d * Math.PI) / 180)).toFixed(2)}`).join(" ");
  const look = { fill: "none", stroke: "var(--text-primary)", strokeWidth: 1.5 };
  return (
    <Frame box={[x0, 0, x1 - x0, hi - lo]} title="From above (robot's left is up)" label="View from above">
      {(font) => (
        <>
          <line x1={x0} x2={x1} y1={mid} y2={mid} stroke="var(--gridline)" strokeDasharray="5 5" />
          <rect x={-33} y={hi - 16} width={33} height={32} fill="var(--gridline)" stroke="var(--series-1)" strokeWidth={2} />
          {goal.shape !== "top" ? (
            lean ? (
              <rect x={D - reach.before} y={mid - half} width={2 * reach.before} height={2 * half} {...look} />
            ) : (
              <line x1={D} x2={D} y1={mid - half} y2={mid + half} stroke="var(--text-primary)" strokeWidth={2.5} />
            )
          ) : goal.outline === "hexagon" ? (
            <polygon points={hex} {...look} />
          ) : goal.outline === "rect" ? (
            <rect x={D - goal.heightIn / 2} y={mid - half} width={goal.heightIn} height={2 * half} {...look} />
          ) : (
            <circle cx={D} cy={mid} r={half} {...look} />
          )}
          {inner && <line x1={D + inner.depthIn} x2={D + inner.depthIn} y1={mid - inner.diaIn / 2} y2={mid + inner.diaIn / 2} stroke="var(--series-3)" strokeWidth={2.5} />}
          <text x={x0 + 2} y={font} fill="var(--text-muted)">{place.offsetIn === 0 ? "straight on" : `robot ${Math.abs(place.offsetIn)} in ${place.offsetIn > 0 ? "left" : "right"} of the goal`}</text>
          <Paths shot={shot} compare={compare} x={x} y={y} />
          {frame && <PieceShape piece={piece} frame={frame} e1={[1, 0, 0]} e2={[0, 1, 0]} cx={x(frame.p)} cy={y(frame.p)} spin={spinRate(input) * frame.t} color={resultColor(result.result)} />}
        </>
      )}
    </Frame>
  );
}

/** Looking at the goal from the robot (an opening facing up: looking down into it). */
export function GoalView({ shot, spread }: { shot: ShownShot; spread: SpreadRun | null }) {
  const { input, result } = shot;
  const { goal, place, launch, piece } = input;
  const top = goal.shape === "top";
  const inner = top ? null : goal.inner;
  const { across: halfW, up: halfH } = openingHalf(goal);
  const opening = openingFrame(goal);
  const w = Math.max(halfW, halfH * 1.2) * 1.9;
  // stretch the picture when a big or badly aimed piece would be cut off
  const h = Math.max(halfH * 1.9, result.hit ? Math.abs(result.hit.up) + boundingRadiusIn(piece) * 1.1 : 0);
  const sx = (left: number) => -left;
  const sy = (up: number) => -up;
  const hex = [0, 60, 120, 180, 240, 300].map((d) => `${(halfW * Math.cos((d * Math.PI) / 180)).toFixed(2)},${(halfW * Math.sin((d * Math.PI) / 180)).toFixed(2)}`).join(" ");
  const r = Math.min(halfW, 2 * halfH);
  const arch = `M ${-halfW} ${halfH} V ${r - halfH} A ${halfW} ${r} 0 0 1 ${halfW} ${r - halfH} V ${halfH} Z`;
  const look = { fill: "none", stroke: "var(--text-primary)", strokeWidth: 1 };

  // the inner circle as it lines up from the release point: farther away, so smaller and shifted by perspective
  const k = inner ? place.distanceIn / (place.distanceIn + inner.depthIn) : 1;
  const releaseLeft = place.offsetIn;
  const releaseUp = launch.releaseIn - goal.centreIn;

  /** How far a frame is from the plane of the opening. */
  const off = (q: FlightFrame) =>
    Math.abs((q.p[0] - place.distanceIn) * opening.normal[0] + (q.p[2] - goal.centreIn) * opening.normal[2]);
  const hitFrame = result.hit ? result.frames.reduce((best, f) => (off(f) < off(best) ? f : best), result.frames[0]!) : null;
  const hexagon = goal.shape === "hexagon" || (top && goal.outline === "hexagon");
  const box = (goal.shape === "rect" && goal.outline !== "arch") || (top && goal.outline === "rect");

  return (
    <Frame box={[-w, -h, 2 * w, 2 * h]} title={top ? "What the goal sees (from above, far side up)" : "What the goal sees (from the robot)"} label="Where shots land on the goal">
      {(font) => (
        <>
          {hexagon && <polygon points={hex} {...look} />}
          {box && <rect x={-halfW} y={-halfH} width={halfW * 2} height={halfH * 2} {...look} />}
          {goal.shape === "rect" && goal.outline === "arch" && <path d={arch} {...look} />}
          {(goal.shape === "circle" || (top && !goal.outline)) && <circle r={halfW} {...look} />}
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
            <PieceShape piece={piece} frame={posed(result.frames, result.frames.indexOf(hitFrame))} e1={[0, -1, 0]} e2={opening.up} cx={sx(result.hit.left)} cy={sy(result.hit.up)} spin={0} color={resultColor(result.result)} />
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
