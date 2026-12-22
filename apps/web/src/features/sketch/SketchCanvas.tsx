import { useEffect, useRef, useState, type PointerEvent } from "react";
import {
  checkPose,
  drawConcept,
  layerBounds,
  poseValue,
  sketchLayers,
  unionBounds,
  type Block,
  type Concept,
  type Limits,
  type Pose,
  type Shape,
  type SketchView,
} from "@frckickoff/shared";

export interface CanvasEdits {
  select: (id: string | null) => void;
  /** Called once when a drag starts, so it can be undone in one step. */
  begin: () => void;
  patchBlock: (id: string, patch: Partial<Block>) => void;
  setPoseValue: (id: string, value: number) => void;
}

interface Drag {
  kind: "move" | "handle";
  id: string;
  startX: number;
  startY: number;
  block: Block;
  moved: boolean;
}

/** y is flipped here: the model has y up, SVG has y down. */
function shapeEl(s: Shape, key: number) {
  if (s.kind === "poly") return <polygon key={key} points={s.pts.map((p) => `${p.x},${-p.y}`).join(" ")} />;
  if (s.kind === "line") return <line key={key} x1={s.a.x} y1={-s.a.y} x2={s.b.x} y2={-s.b.y} />;
  if (s.kind === "circle" || s.a1 - s.a0 >= 360) return <circle key={key} cx={s.c.x} cy={-s.c.y} r={s.r} />;
  const p = (a: number) => `${s.c.x + s.r * Math.cos((a * Math.PI) / 180)} ${-(s.c.y + s.r * Math.sin((a * Math.PI) / 180))}`;
  return <path key={key} d={`M ${p(s.a0)} A ${s.r} ${s.r} 0 ${s.a1 - s.a0 > 180 ? 1 : 0} 0 ${p(s.a1)}`} />;
}

const layerClass = (name: string) => (name === "FRAME" ? "sk-frame" : name === "LIMITS" ? "sk-limits" : name === "DIMENSIONS" ? "sk-dims" : name === "PIVOTS" ? "sk-pivots" : "sk-mech");

export function SketchCanvas({
  concept,
  limits,
  pose,
  view,
  selected,
  snap,
  edits,
}: {
  concept: Concept;
  limits: Limits;
  pose: Pose;
  view: SketchView;
  selected: string | null;
  snap: number;
  /** Leave out for a picture only. */
  edits?: CanvasEdits;
}) {
  const svg = useRef<SVGSVGElement>(null);
  // measured on a plain div: for an SVG element the observer reports drawing units, not screen pixels
  const box = useRef<HTMLDivElement>(null);
  const [px, setPx] = useState(600);
  const drag = useRef<Drag | null>(null);
  const [frozen, setFrozen] = useState<ReturnType<typeof layerBounds> | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => setPx(Math.max(160, entries[0]?.contentRect.width ?? 600)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const layers = sketchLayers(concept, limits, pose, view);
  // While dragging, the picture must not rescale under the pointer.
  const b = frozen ?? layerBounds(layers);
  const width = b.x1 - b.x0;
  const height = b.y1 - b.y0;
  const unit = width / px; // inches per screen pixel
  const small = px < 420;
  const drawn = drawConcept(concept, pose).filter((d) => d.type !== "frame");
  const cg = checkPose(concept, limits, pose, false).weight;

  const toWorld = (e: PointerEvent): { x: number; y: number } => {
    const el = svg.current!;
    const m = el.getScreenCTM()!.inverse();
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m);
    return { x: p.x, y: -p.y };
  };
  const round = (v: number, step: number) => Number((Math.round(v / step) * step).toFixed(4));

  const start = (e: PointerEvent, kind: Drag["kind"], id: string) => {
    if (!edits) return;
    e.stopPropagation();
    const block = concept.blocks.find((x) => x.id === id);
    if (!block) return;
    // With a finger, the first tap only selects; dragging the page still scrolls.
    if (e.pointerType === "touch" && selected !== id) {
      edits.select(id);
      return;
    }
    edits.select(id);
    const w = toWorld(e);
    drag.current = { kind, id, startX: w.x, startY: w.y, block, moved: false };
    svg.current!.setPointerCapture(e.pointerId);
    setFrozen(b);
  };

  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || !edits) return;
    const w = toWorld(e);
    const dx = w.x - d.startX;
    const dy = w.y - d.startY;
    if (!d.moved && Math.hypot(dx, dy) < 3 * unit) return;
    if (!d.moved) edits.begin();
    d.moved = true;
    const k = d.block;
    if (d.kind === "handle") {
      const now = drawn.find((x) => x.id === d.id);
      const pivot = now?.pivots[0];
      if (!pivot) return;
      if (k.type === "elevator") {
        const t = (k.tiltDeg * Math.PI) / 180;
        const startValue = poseValue(k, pose);
        const along = (w.x - pivot.x) * Math.sin(t) + (w.y - pivot.y) * Math.cos(t);
        edits.setPoseValue(k.id, Math.max(0, Math.min(k.travelIn, round(startValue + along, snap))));
      } else {
        const angle = round((Math.atan2(w.y - pivot.y, w.x - pivot.x) * 180) / Math.PI, 5);
        const lo = Math.min(k.minDeg, k.maxDeg);
        const hi = Math.max(k.minDeg, k.maxDeg);
        // atan2 runs -180..180: move by whole turns to the value nearest the arm's range
        const best = [angle - 360, angle, angle + 360].reduce((a, c) => (Math.abs(c - (lo + hi) / 2) < Math.abs(a - (lo + hi) / 2) ? c : a));
        edits.setPoseValue(k.id, k.type === "arm" ? Math.max(lo, Math.min(hi, best)) : Math.max(-90, Math.min(180, angle)));
      }
      return;
    }
    if (view === "top") edits.patchBlock(k.id, { x: round(k.x + dx, snap), z: round(k.z + dy, snap) });
    else if (k.type === "intake" && poseValue(k, pose) === 0) edits.patchBlock(k.id, { stowX: round(k.stowX + dx, snap), stowY: round(k.stowY + dy, snap) });
    else edits.patchBlock(k.id, { x: round(k.x + dx, snap), y: round(k.y + dy, snap) });
  };

  const end = () => {
    drag.current = null;
    setFrozen(null);
  };

  const gridStep = width > 160 ? 12 : 6;
  const lines = (lo: number, hi: number, step: number) => Array.from({ length: Math.floor(hi / step) - Math.ceil(lo / step) + 1 }, (_, i) => (Math.ceil(lo / step) + i) * step);
  const fine = unit < 0.2;
  const sel = concept.blocks.find((x) => x.id === selected);
  const selDrawn = drawn.find((x) => x.id === selected);
  const handle = (() => {
    if (!edits || view !== "side" || !sel || !selDrawn) return null;
    const pivot = selDrawn.pivots[0];
    if (!pivot) return null;
    if (sel.type === "elevator") return { x: pivot.x, y: pivot.y };
    if (sel.type === "arm" || sel.type === "shooter") {
      const a = (poseValue(sel, pose) * Math.PI) / 180;
      const r = sel.type === "arm" ? sel.lengthIn : sel.diaIn / 2 + sel.gapIn + 4;
      return { x: pivot.x + r * Math.cos(a), y: pivot.y + r * Math.sin(a) };
    }
    return null;
  })();

  // no taller than most of the screen: the height follows from the width
  return (
    <div ref={box} style={{ maxWidth: `max(280px, ${((72 * width) / height).toFixed(1)}vh)`, margin: "0 auto" }}>
    <svg
      ref={svg}
      className={edits ? "sk-canvas editable" : "sk-canvas"}
      viewBox={`${b.x0} ${-b.y1} ${width} ${height}`}
      style={{ touchAction: edits && selected ? "none" : "auto" }}
      role="img"
      aria-label={`${view} view of ${concept.name}, pose ${pose.name}`}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onPointerDown={() => edits?.select(null)}
    >
      <g className="sk-grid">
        {fine && lines(b.x0, b.x1, 1).map((v) => <line key={`fx${v}`} className="fine" x1={v} x2={v} y1={-b.y1} y2={-b.y0} />)}
        {fine && lines(b.y0, b.y1, 1).map((v) => <line key={`fy${v}`} className="fine" x1={b.x0} x2={b.x1} y1={-v} y2={-v} />)}
        {lines(b.x0, b.x1, gridStep).map((v) => <line key={`x${v}`} x1={v} x2={v} y1={-b.y1} y2={-b.y0} />)}
        {lines(b.y0, b.y1, gridStep).map((v) => <line key={`y${v}`} x1={b.x0} x2={b.x1} y1={-v} y2={-v} />)}
      </g>
      {layers.map((l) => (
        <g key={l.name} className={`${layerClass(l.name)}${l.dashed ? " dashed" : ""}`} style={l.name === "FRAME" || l.name === "LIMITS" || l.name === "DIMENSIONS" || l.name === "PIVOTS" ? undefined : { stroke: l.stroke }}>
          {l.shapes.map(shapeEl)}
          {!(small && l.name === "PIVOTS") &&
            l.texts.map((t, i) => (
              <text key={i} x={t.at.x} y={-t.at.y} fontSize={(small ? 9 : 11) * unit} textAnchor={l.name === "DIMENSIONS" ? "middle" : "start"}>
                {l.name === "PIVOTS" ? t.text.split(" (")[0] : t.text}
              </text>
            ))}
        </g>
      ))}
      {view === "side" && cg.totalLb > 0 && (
        <g className="sk-cg">
          <circle cx={cg.cgXIn} cy={-cg.cgZIn} r={6 * unit} />
          <path d={`M${cg.cgXIn - 9 * unit} ${-cg.cgZIn}h${18 * unit}M${cg.cgXIn} ${-cg.cgZIn - 9 * unit}v${18 * unit}`} />
          <text x={cg.cgXIn + 8 * unit} y={-cg.cgZIn + 14 * unit} fontSize={10 * unit}>
            CG
          </text>
        </g>
      )}
      {edits &&
        drawn.map((d) => {
          const block = concept.blocks.find((x) => x.id === d.id)!;
          const box = unionBounds(d.solid);
          if (!box) return null;
          const top: Shape = {
            kind: "poly",
            pts: [
              { x: box.x0, y: block.z - block.widthIn / 2 },
              { x: box.x1, y: block.z - block.widthIn / 2 },
              { x: box.x1, y: block.z + block.widthIn / 2 },
              { x: box.x0, y: block.z + block.widthIn / 2 },
            ],
          };
          return (
            <g key={d.id} data-block={d.id} className={d.id === selected ? "sk-hit selected" : "sk-hit"} onPointerDown={(e) => start(e, "move", d.id)} strokeWidth={10 * unit}>
              {view === "side" ? d.solid.map(shapeEl) : shapeEl(top, 0)}
            </g>
          );
        })}
      {handle && sel && <circle className="sk-handle" data-handle={sel.id} cx={handle.x} cy={-handle.y} r={9 * unit} onPointerDown={(e) => start(e, "handle", sel.id)} />}
    </svg>
    </div>
  );
}
