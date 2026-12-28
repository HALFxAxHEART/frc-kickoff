import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { exitXIn, straightenerWalls, type StraightContact, type StraightenerConfig } from "@frckickoff/shared";

export type StraightTarget = { kind: "wheel"; pair: number; side: "left" | "right" } | { kind: "ball" };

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
  const A = cfg.ball.halfLengthIn;
  const B = cfg.ball.halfWidthIn;
  const half = cfg.laneWidthIn / 2;
  const walls = straightenerWalls(cfg, Math.max(18, exitXIn(cfg) + 6));
  const live = { halfW: Math.max(half + 7.5, 15.5), bottom: -15, top: Math.max(17, exitXIn(cfg) + 7) };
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

  const ellipse = (xIn: number, yIn: number, angleDeg: number, className: string) => (
    // on screen the long axis of a nose-first ball points up; +angle turns it toward the right
    <g transform={`rotate(${angleDeg} ${yIn} ${-xIn})`}>
      <ellipse cx={yIn} cy={-xIn} rx={B} ry={A} className={className} />
      <line x1={yIn} y1={-xIn} x2={yIn} y2={-xIn - A * 0.85} className="il-piece-mark" />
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
      <g className="pv-entry" onPointerDown={start({ kind: "ball" })}>
        {ellipse(entry.xIn, entry.yIn, entry.angleDeg, "il-start")}
      </g>
      {ellipse(ball.xIn, ball.yIn, (ball.angleRad * 180) / Math.PI, "il-piece pv-ball")}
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
