import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import {
  pathGame,
  type PiecePose,
  pathPolyline,
  plateLines,
  poseAt,
  pulleyDiaIn,
  robotBoxes,
  rollerName,
  type Analysis,
  type BranchId,
  type PathDesign,
  type Spin,
} from "@frckickoff/shared";

export type Lane = "trunk" | "shooter" | "amp";
export type Selection = { kind: "roller"; id: string } | { kind: "point"; lane: Lane; index: number } | null;
export type Tool = "move" | "point" | "roller";

export const motorColour = (design: PathDesign, motorId: string | null): string => {
  const i = design.motors.findIndex((m) => m.id === motorId);
  return i < 0 ? "var(--text-muted)" : `var(--series-${(i % 7) + 1})`;
};

interface Props {
  design: PathDesign;
  analysis: Analysis;
  selection: Selection;
  tool: Tool;
  /** Spin arrows to draw on each roller id. */
  spins: Map<string, Spin>;
  /** Degrees each roller has turned in the playback, counter-clockwise positive. */
  angles: Map<string, number>;
  piece: { branch: BranchId; s: number; backwards: boolean } | null;
  touching: string[];
  flagged: Set<string>;
  onSelect: (s: Selection) => void;
  onMove: (s: NonNullable<Selection>, x: number, y: number) => void;
  onDragStart: () => void;
  onPlace: (x: number, y: number) => void;
}

const r2 = (v: number) => Math.round(v * 100) / 100;
const linePoints = (pts: { x: number; y: number }[]) => pts.map((p) => `${r2(p.x)},${r2(-p.y)}`).join(" ");

/** An arc with an arrow head showing which way a roller turns. Angles in maths sense; screen y is flipped. */
function SpinArrow({ cx, cy, r, spin }: { cx: number; cy: number; r: number; spin: 1 | -1 }) {
  const at = (deg: number) => ({ x: cx + r * Math.cos((deg * Math.PI) / 180), y: cy + r * Math.sin((deg * Math.PI) / 180) });
  const from = spin > 0 ? 20 : 160;
  const to = from + spin * 220;
  const pts = Array.from({ length: 12 }, (_, i) => at(from + ((to - from) * i) / 11));
  const end = at(to);
  const a = ((to + spin * 90) * Math.PI) / 180;
  const head = [0, 140, -140].map((d) => ({ x: end.x + 0.32 * Math.cos(a + (d * Math.PI) / 180), y: end.y + 0.32 * Math.sin(a + (d * Math.PI) / 180) }));
  return (
    <g className="rp-arrow">
      <polyline points={linePoints(pts)} />
      <polygon points={linePoints(head)} />
    </g>
  );
}

/** A ring or pipe's hole: a circle when you look through it, else the two walls of the bore. */
function PieceHole({ design, pose }: { design: PathDesign; pose: PiecePose }) {
  const { game, lie } = pathGame(design.piece);
  const r = game.holeIn / 2;
  if (r <= 0 || (game.kind !== "tube" && game.kind !== "disc") || design.piece.shape === "flex") return null;
  const { centre: c, dir: u } = pose;
  if (design.piece.shape === "round") return <circle cx={c.x} cy={-c.y} r={r} />;
  // standing pipe: the bore runs up and down, across the path
  const across = lie === "standing" || (game.kind === "disc" && lie === "flat");
  const half = (across ? design.piece.thickIn : design.piece.lengthIn) / 2;
  const along = across ? { x: -u.y, y: u.x } : u;
  const off = across ? u : { x: -u.y, y: u.x };
  return (
    <>
      {[-r, r].map((o) => (
        <line key={o} className="rp-bore" x1={c.x + off.x * o - along.x * half} y1={-(c.y + off.y * o - along.y * half)} x2={c.x + off.x * o + along.x * half} y2={-(c.y + off.y * o + along.y * half)} />
      ))}
    </>
  );
}

export function PathCanvas({ design, analysis, selection, tool, spins, angles, piece, touching, flagged, onSelect, onMove, onDragStart, onPlace }: Props) {
  const svg = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<Selection>(null);
  const { lanes } = analysis;
  const half = design.robot.frameLengthIn / 2;

  // the view only follows the robot, so it does not jump while something is being dragged
  const x0 = -half - design.robot.bumperDepthIn - 2;
  const x1 = half + design.robot.bumperDepthIn + 3;
  const top = design.robot.maxHeightIn + 3;
  const view = `${x0} ${-top} ${x1 - x0} ${top + 3}`;

  const world = (e: PointerEvent): { x: number; y: number } | null => {
    const matrix = svg.current?.getScreenCTM();
    if (!matrix) return null;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse());
    return { x: r2(p.x), y: r2(-p.y) };
  };

  const grab = (target: NonNullable<Selection>) => (e: PointerEvent) => {
    if (tool !== "move") return;
    e.stopPropagation();
    e.preventDefault();
    svg.current?.setPointerCapture(e.pointerId);
    onSelect(target);
    onDragStart();
    setDrag(target);
  };

  const nudge = (target: NonNullable<Selection>, x: number, y: number) => (e: KeyboardEvent) => {
    const step = e.shiftKey ? 1 : 0.25;
    const move: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    const by = move[e.key];
    if (by) {
      e.preventDefault();
      onDragStart();
      onMove(target, r2(x + by[0]), r2(y + by[1]));
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onSelect(target);
    }
  };

  const pose = piece ? poseAt(piece.branch === "amp" && lanes.amp ? lanes.amp : lanes.shooter, piece.s, design.piece) : null;
  const pulley = pulleyDiaIn(design.belt.kind, design.belt.teeth) / 2;
  const handles = (lane: Lane, list: { x: number; y: number }[]) =>
    list.map((p, index) => {
      const target = { kind: "point", lane, index } as const;
      const fork = lane === "trunk" && index === list.length - 1;
      const on = selection?.kind === "point" && selection.lane === lane && selection.index === index;
      const label = fork ? "Fork point" : `${lane === "trunk" ? "Trunk" : lane === "shooter" ? "Shooter" : "Amp"} point ${index + 1}`;
      return (
        <g key={`${lane}${index}`} role="button" tabIndex={0} aria-label={`${label} at ${p.x}, ${p.y}. Arrow keys move it.`} className={`rp-handle rp-${lane}${on ? " on" : ""}`} onPointerDown={grab(target)} onKeyDown={nudge(target, p.x, p.y)} onFocus={() => onSelect(target)}>
          <circle cx={p.x} cy={-p.y} r={1.3} className="rp-hit" />
          <rect x={p.x - 0.45} y={-p.y - 0.45} width={0.9} height={0.9} transform={fork ? `rotate(45 ${p.x} ${-p.y})` : undefined} />
        </g>
      );
    });

  return (
    <svg
      ref={svg}
      className={`il-canvas rp-canvas${drag ? " dragging" : ""}${tool === "move" ? "" : " placing"}`}
      viewBox={view}
      role="group"
      aria-label="Side view of the roller path. The front of the robot is on the right."
      onPointerDown={(e) => {
        const p = world(e);
        if (!p) return;
        if (tool === "move") onSelect(null);
        else onPlace(p.x, p.y);
      }}
      onPointerMove={(e) => {
        if (!drag) return;
        const p = world(e);
        if (p) onMove(drag, p.x, p.y);
      }}
      onPointerUp={() => setDrag(null)}
      onPointerCancel={() => setDrag(null)}
    >
      <line x1={x0} x2={x1} y1={0} y2={0} className="il-floor" />
      {robotBoxes(design.robot).map((b) => (
        <rect key={b.name} x={b.x0} y={-b.y1} width={b.x1 - b.x0} height={b.y1 - b.y0} className={b.name.includes("bumper") ? "il-bumper" : "rp-rail"} />
      ))}
      <path d={`M ${-half} ${-design.robot.railBottomIn} V ${-design.robot.frameHeightIn} H ${half} V ${-design.robot.railBottomIn}`} className="il-perimeter" fill="none" />
      {/* under the line when the height limit label is in the way */}
      <text x={-half + 0.4} y={-design.robot.frameHeightIn + (design.robot.maxHeightIn - design.robot.frameHeightIn < 2 ? 1.2 : -0.4)} className="rp-note">frame height {design.robot.frameHeightIn} in</text>
      <line x1={x0} x2={x1} y1={-design.robot.maxHeightIn} y2={-design.robot.maxHeightIn} className="il-limit" />
      <text x={x0 + 0.5} y={-design.robot.maxHeightIn - 0.5} className="rp-note">height limit {design.robot.maxHeightIn} in</text>
      <text x={x1 - 0.5} y={2} textAnchor="end" className="rp-note">front →</text>

      {plateLines(design, lanes).map((run, i) => (
        <polyline key={i} points={linePoints(run)} className="rp-plate" />
      ))}
      <polyline points={linePoints(pathPolyline(lanes.shooter))} className="rp-path rp-shooter" />
      {lanes.amp && <polyline points={linePoints(pathPolyline(lanes.amp))} className="rp-path rp-amp" />}

      {analysis.belts.map((b, i) => (
        <line key={i} x1={b.a.x} y1={-b.a.y} x2={b.b.x} y2={-b.b.y} className={`rp-belt${b.method === "belt" ? "" : " flip"}`} style={{ stroke: motorColour(design, b.motorId) }} />
      ))}

      {design.rollers.map((r) => {
        const target = { kind: "roller", id: r.id } as const;
        const on = selection?.kind === "roller" && selection.id === r.id;
        const spin = spins.get(r.id) ?? 0;
        const angle = ((angles.get(r.id) ?? 0) * Math.PI) / 180;
        const colour = motorColour(design, r.motorId);
        return (
          <g
            key={r.id}
            role="button"
            tabIndex={0}
            aria-label={`Roller ${rollerName(r.id)} at ${r.x}, ${r.y}. Arrow keys move it.`}
            className={`rp-roller${on ? " on" : ""}${flagged.has(r.id) ? " flagged" : ""}${touching.includes(r.id) ? " touching" : ""}`}
            onPointerDown={grab(target)}
            onKeyDown={nudge(target, r.x, r.y)}
            onFocus={() => onSelect(target)}
          >
            <circle cx={r.x} cy={-r.y} r={r.r} className="rp-body" style={{ stroke: colour, strokeDasharray: r.motorId ? undefined : "0.3 0.25" }} />
            <line x1={r.x} y1={-r.y} x2={r.x + r.r * Math.cos(angle)} y2={-r.y - r.r * Math.sin(angle)} style={{ stroke: colour }} className="il-spoke" />
            {r.motorId && <circle cx={r.x} cy={-r.y} r={pulley} className="rp-pulley" />}
            {spin !== 0 && <SpinArrow cx={r.x} cy={r.y} r={r.r * 0.68} spin={spin} />}
            <text x={r.x + r.r * 0.75} y={-r.y - r.r * 0.75} className="il-label">
              {rollerName(r.id)}
            </text>
          </g>
        );
      })}

      {pose && (
        <g className="rp-piece">
          <polygon points={linePoints(pose.outline)} />
          <PieceHole design={design} pose={pose} />
          {piece && (
            <line
              x1={pose.centre.x}
              y1={-pose.centre.y}
              x2={pose.centre.x + pose.dir.x * (piece.backwards ? -3 : 3)}
              y2={-pose.centre.y - pose.dir.y * (piece.backwards ? -3 : 3)}
              markerEnd="url(#rp-head)"
            />
          )}
        </g>
      )}
      <defs>
        <marker id="rp-head" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="4" markerHeight="4" orient="auto">
          <path d="M0 0L10 5L0 10z" fill="var(--text-primary)" />
        </marker>
      </defs>

      {handles("trunk", design.trunk)}
      {handles("shooter", design.shooter)}
      {handles("amp", design.amp)}
    </svg>
  );
}
