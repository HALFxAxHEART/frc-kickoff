import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { FRAME_BOX, rotateAbout, sideViewAxes, type BallLie, type SlapContact, type SlapdownConfig } from "@frckickoff/shared";

type Target = { kind: "pivot" } | { kind: "roller"; id: string };

interface Props {
  cfg: SlapdownConfig;
  lie: BallLie;
  /** arm angle to draw now */
  armDeg: number;
  ball: { xIn: number; yIn: number; angleRad: number } | null;
  contacts: SlapContact[];
  time: number;
  onPivot: (x: number, y: number) => void;
  onRoller: (id: string, x: number, y: number) => void;
  onDragging: (dragging: boolean) => void;
}

const round1 = (v: number) => Math.round(v * 10) / 10;

/** Side view in inches. SVG's y axis points down, so every y is drawn as -y. */
export function SlapCanvas({ cfg, lie, armDeg, ball, contacts, time, onPivot, onRoller, onDragging }: Props) {
  const svg = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<Target | null>(null);
  const axes = sideViewAxes(cfg.ball, lie);
  const pivot = cfg.arm.pivot;

  const down = cfg.rollers.map((r) => ({ ...r, ...rotateAbout(pivot, r, cfg.arm.deployDeg) }));
  const up = cfg.rollers.map((r) => ({ ...r, ...rotateAbout(pivot, r, cfg.arm.stowDeg) }));
  const now = cfg.rollers.map((r) => ({ ...r, ...rotateAbout(pivot, r, armDeg) }));
  const xs = [-11, ...[...down, ...up].flatMap((r) => [r.x - r.r - 1, r.x + r.r + 1]), Math.max(...down.map((r) => r.x)) + 2 * axes.a + 3];
  const ys = [22, cfg.bumper.topIn + 3, ...[...down, ...up].map((r) => r.y + r.r + 2), pivot.y + 4];
  const live = { minX: Math.min(...xs), maxX: Math.max(...xs), maxY: Math.max(...ys) };
  // the view holds still while dragging, or the thing being dragged would slide away from the finger
  const frozen = useRef(live);
  const view = drag ? frozen.current : live;

  function start(target: Target) {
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
    const x = Math.min(Math.max(p.x, view.minX + 0.5), view.maxX - 0.5);
    const y = Math.min(Math.max(-p.y, 0.8), view.maxY - 0.5); // heights here are the real ones, frame height included
    if (drag.kind === "pivot") onPivot(round1(x), round1(y));
    else {
      // rollers are stored as drawn at arm angle 0
      const base = rotateAbout(pivot, { x, y }, -armDeg);
      onRoller(drag.id, round1(base.x), round1(base.y));
    }
  }

  function end() {
    if (!drag) return;
    setDrag(null);
    onDragging(false);
  }

  const box = (b: { x0: number; x1: number; y0: number; y1: number }) => ({ x: b.x0, y: -b.y1, width: b.x1 - b.x0, height: b.y1 - b.y0 });

  return (
    <svg
      ref={svg}
      className={"il-canvas pv-canvas" + (drag ? " dragging" : "")}
      viewBox={`${view.minX} ${-view.maxY} ${view.maxX - view.minX} ${view.maxY + 2.5}`}
      role="img"
      aria-label="Side view of the intake"
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
    >
      <rect x={view.minX} y={-view.maxY} width={-view.minX} height={view.maxY} className="il-robot" />
      <line x1={0} y1={-view.maxY} x2={0} y2={0} className="il-perimeter" />
      <text x={0.3} y={-view.maxY + 1.4} className="pv-text">
        frame edge
      </text>
      <line x1={view.minX} y1={0} x2={view.maxX} y2={0} className="il-floor" />
      {Array.from({ length: Math.ceil((view.maxX - view.minX) / 4) }, (_, i) => Math.ceil(view.minX / 4) * 4 + i * 4).map((x) => (
        <text key={x} x={x} y={1.8} className="il-axis" textAnchor="middle">
          {x}
        </text>
      ))}
      <rect {...box({ ...(cfg.frame ?? FRAME_BOX), x0: view.minX })} className="pv-frame" />
      <rect {...box(cfg.ramp)} className="pv-ramp" />
      <rect x={0} y={-cfg.bumper.topIn} width={cfg.bumper.depthIn} height={Math.max(0.1, cfg.bumper.topIn - cfg.bumper.bottomIn)} rx={0.6} className="il-bumper" />

      {/* folded-up position and the path each roller takes */}
      {cfg.rollers.map((r, i) => {
        const pts = Array.from({ length: 31 }, (_, k) => rotateAbout(pivot, r, cfg.arm.deployDeg + ((cfg.arm.stowDeg - cfg.arm.deployDeg) * k) / 30));
        const folded = up[i]!;
        return (
          <g key={r.id}>
            <polyline points={pts.map((p) => `${p.x},${-p.y}`).join(" ")} className="pv-arc" />
            <circle cx={folded.x} cy={-folded.y} r={r.r} className="il-bar-ghost" />
          </g>
        );
      })}

      {now.map((r) => (
        <line key={r.id} x1={pivot.x} y1={-pivot.y} x2={r.x} y2={-r.y} className="pv-arm" />
      ))}

      {ball && (
        <g transform={`rotate(${(-ball.angleRad * 180) / Math.PI} ${ball.xIn} ${-ball.yIn})`}>
          <ellipse cx={ball.xIn} cy={-ball.yIn} rx={axes.a} ry={axes.b} className="il-piece pv-ball" />
          <line x1={ball.xIn} y1={-ball.yIn} x2={ball.xIn + axes.a * 0.85} y2={-ball.yIn} className="il-piece-mark" />
        </g>
      )}

      {now.map((r) => {
        const spin = time * 900 * (r.spin === "under" ? 1 : -1);
        return (
          <g key={r.id} className="il-bar" onPointerDown={start({ kind: "roller", id: r.id })}>
            <circle cx={r.x} cy={-r.y} r={Math.max(r.r, 1.8)} className="pv-hit" />
            <circle cx={r.x} cy={-r.y} r={r.r} className="il-tube pv-roller" />
            <line x1={r.x} y1={-r.y} x2={r.x + r.r * 0.85} y2={-r.y} transform={`rotate(${spin} ${r.x} ${-r.y})`} className="il-spoke pv-roller" />
            <text x={r.x} y={-r.y - r.r - 0.4} className="il-label pv-label" textAnchor="middle">
              {r.id}
            </text>
          </g>
        );
      })}

      <g className="il-joint" onPointerDown={start({ kind: "pivot" })}>
        <circle cx={pivot.x} cy={-pivot.y} r={1.8} className="pv-hit" />
        <rect x={pivot.x - 0.5} y={-pivot.y - 0.5} width={1} height={1} rx={0.2} />
        <text x={pivot.x - 0.9} y={-pivot.y + 1.9} className="pv-text" textAnchor="end">
          pivot
        </text>
      </g>

      {contacts.map((c, i) => {
        const len = Math.hypot(c.fx, c.fy) / 20;
        if (len < 0.3) return null;
        const k = Math.min(len, 6) / len / 20;
        return <line key={i} x1={c.xIn} y1={-c.yIn} x2={c.xIn + c.fx * k} y2={-(c.yIn + c.fy * k)} className="il-force pv-force" />;
      })}
    </svg>
  );
}
