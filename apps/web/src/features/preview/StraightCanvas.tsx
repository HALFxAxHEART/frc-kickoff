import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { exitXIn, outlineExtent, outlinePoints, straightenerWalls, straightShape, type StraightContact, type StraightenerConfig } from "@frckickoff/shared";
import { holeRadiusIn } from "./PieceShape";

export type StraightTarget = { kind: "wheel"; pair: number; side: "left" | "right" } | { kind: "piece" };

interface Props {
  cfg: StraightenerConfig;
  ball: { xIn: number; yIn: number; angleRad: number };
  /** where the ball starts */
  entry: { xIn: number; yIn: number; angleDeg: number };
  path: { xIn: number; yIn: number }[];
  contacts: StraightContact[];
  time: number;
  onDrag: (target: StraightTarget, x: number, y: number) => void;
  onDragging: (dragging: boolean) => void;
}

const round1 = (v: number) => Math.round(v * 10) / 10;

/** Top view in inches, turned so that "into the robot" is up the screen and the robot's right is right. */
export function StraightCanvas({ cfg, ball, entry, path, contacts, time, onDrag, onDragging }: Props) {
  const svg = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<StraightTarget | null>(null);
  const R = cfg.wheelDiaIn / 2;
  const outline = straightShape(cfg.piece, cfg.lie).outline;
  const nose = outlineExtent(outline, 0).right * 0.85;
  const hole = holeRadiusIn(cfg.piece, outline);
  const half = cfg.laneWidthIn / 2;
  const walls = straightenerWalls(cfg, Math.max(18, exitXIn(cfg) + 6));
  // room for the piece waiting at the entrance, whatever its size
  const reach = outlineExtent(outline, 0).right;
  const wheelOut = Math.max(...cfg.pairs.flatMap((p) => [Math.abs(p.left.y), Math.abs(p.right.y)])) + R;
  const live = { halfW: Math.max(half + 7.5, wheelOut + 2, 15.5), bottom: -Math.max(15, 2 * reach + 3), top: Math.max(17, exitXIn(cfg) + 7) };
  const frozen = useRef(live);
  const view = drag ? frozen.current : live;

  function start(target: StraightTarget) {
    return (e: ReactPointerEvent<SVGElement>) => {
      e.stopPropagation();
      svg.current?.setPointerCapture(e.pointerId);
      frozen.current = live;
      setDrag(target);
      onDragging(true);
    };
  }

  function move(e: ReactPointerEvent<SVGSVGElement>) {
    const ctm = svg.current?.getScreenCTM();
    if (!drag || !ctm) return;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
    onDrag(drag, round1(-p.y), round1(p.x));
  }

  function end() {
    if (!drag) return;
    setDrag(null);
    onDragging(false);
  }

  // on screen the robot is up, so body (x, y) lands at (y, -x) and +angle turns toward the right
  const shape = (xIn: number, yIn: number, angleDeg: number, className: string) => (
    <g transform={`rotate(${angleDeg} ${yIn} ${-xIn})`}>
      <path d={`${outlinePoints(outline).map((p, i) => `${i ? "L" : "M"}${(yIn + p.y).toFixed(3)} ${(-xIn - p.x).toFixed(3)}`).join("")}Z`} className={className} />
      {hole > 0 && <circle cx={yIn} cy={-xIn} r={hole} className="pv-hole" />}
      <line x1={yIn} y1={-xIn} x2={yIn} y2={-xIn - nose} className="il-piece-mark" />
    </g>
  );

  const wheels = cfg.pairs.flatMap((pair, i) => (["left", "right"] as const).map((side) => ({ pair: i, side, ...pair[side] })));

  return (
    <svg
      ref={svg}
      className={"il-canvas pv-canvas pv-top" + (drag ? " dragging" : "")}
      viewBox={`${-view.halfW} ${-view.top} ${2 * view.halfW} ${view.top - view.bottom}`}
      role="img"
      aria-label="Top view of the straightener"
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
    >
      <rect x={-half} y={-cfg.feedReachIn} width={2 * half} height={cfg.feedReachIn - view.bottom} className="pv-feed" />
      <text x={-view.halfW + 0.5} y={-view.bottom - 0.8} className="pv-text">
        intake side
      </text>
      <text x={-view.halfW + 0.5} y={-view.top + 1.5} className="pv-text">
        robot ↑
      </text>
      <line x1={-half} y1={-exitXIn(cfg)} x2={half} y2={-exitXIn(cfg)} className="il-limit" />
      <text x={half + 0.5} y={-exitXIn(cfg) + 0.3} className="pv-text">
        measured
      </text>
      {walls.map((w, i) => (
        <line key={i} x1={w.p0.y} y1={-w.p0.x} x2={w.p1.y} y2={-w.p1.x} className="pv-wall" />
      ))}
      <polyline points={path.map((p) => `${p.yIn},${-p.xIn}`).join(" ")} className="il-path" />
      <g className="pv-entry" onPointerDown={start({ kind: "piece" })}>
        {shape(entry.xIn, entry.yIn, entry.angleDeg, "il-start")}
      </g>
      {shape(ball.xIn, ball.yIn, (ball.angleRad * 180) / Math.PI, "il-piece pv-ball")}
      {wheels.map((w) => {
        const inward = (w.side === "left" ? cfg.leftDir : cfg.rightDir) === "in" ? 1 : -1;
        const speed = w.side === "left" ? cfg.leftSpeedFtPerSec : cfg.rightSpeedFtPerSec;
        const spin = time * speed * 60 * inward * (w.side === "left" ? 1 : -1);
        return (
          <g key={`${w.side}${w.pair}`} className="il-bar" onPointerDown={start({ kind: "wheel", pair: w.pair, side: w.side })}>
            <circle cx={w.y} cy={-w.x} r={Math.max(R, 1.8)} className="pv-hit" />
            <circle cx={w.y} cy={-w.x} r={R} className="il-wheel pv-wheel" />
            <g transform={`rotate(${spin} ${w.y} ${-w.x})`}>
              <line x1={w.y - R * 0.8} y1={-w.x} x2={w.y + R * 0.8} y2={-w.x} className="il-spoke pv-wheel" />
              <line x1={w.y} y1={-w.x - R * 0.8} x2={w.y} y2={-w.x + R * 0.8} className="il-spoke pv-wheel" />
            </g>
          </g>
        );
      })}
      {contacts.map((c, i) => {
        const len = Math.hypot(c.fx, c.fy) / 20;
        if (len < 0.3) return null;
        const k = Math.min(len, 6) / len / 20;
        return <line key={i} x1={c.yIn} y1={-c.xIn} x2={c.yIn + c.fy * k} y2={-(c.xIn + c.fx * k)} className="il-force pv-force" />;
      })}
    </svg>
  );
}
