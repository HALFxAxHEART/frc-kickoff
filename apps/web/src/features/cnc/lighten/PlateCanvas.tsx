import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { CutShape, LightenIssue, LightenSource, PlateLayout, PlateLightenParams, PlateLightenResult, Point2 } from "@frckickoff/shared";
import { loopsBox, loopsPath, slotPath, type Frame } from "./svgPath";
import { textZonePath } from "./textSpot";
import { addRib, deleteNode, deleteRib, moveNode, moveShape, nearestOnSegment, rectKeepOut, shapeCenter, splitRib, type KeepOut } from "./layoutEdit";

export type Mode = "select" | "addRib" | "keepOut";
export type Selection =
  | { kind: "node"; id: string }
  | { kind: "rib"; index: number }
  | { kind: "shape"; id: string }
  | { kind: "keep"; index: number }
  | null;

export interface ViewBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Props {
  source: LightenSource;
  params: PlateLightenParams;
  layout: PlateLayout;
  result: PlateLightenResult | null;
  mode: Mode;
  selection: Selection;
  highlight: LightenIssue | null;
  /** a change while the pointer is still down (no undo step yet) */
  onLive: (layout: PlateLayout) => void;
  /** the pointer was released after live changes: one undo step */
  onDragEnd: () => void;
  /** a discrete edit (one undo step) */
  onEdit: (layout: PlateLayout) => void;
  onKeepOut: (k: KeepOut) => void;
  onSelect: (s: Selection) => void;
  /** a text handle is dragged (live, no undo step yet) / released (one undo step) */
  onTextMove: (index: number, at: Point2) => void;
  onTextEnd: () => void;
  selectedText: number | null;
  onTextSelect: (i: number | null) => void;
  /** pan target requested by clicking an issue */
  focus: { at: Point2; stamp: number } | null;
}

type Drag =
  | { kind: "node"; id: string }
  | { kind: "shape"; id: string; last: Point2 }
  | { kind: "text"; index: number }
  | { kind: "pan"; startClient: [number, number]; startBox: ViewBox }
  | { kind: "rect"; from: Point2; to: Point2 };

const SEV_COLOR = { error: "#ff5d62", warning: "#ffb020", info: "#9aa7b2" } as const;

export function PlateCanvas(p: Props) {
  const { source, params, layout, result, mode, selection, highlight } = p;
  const uid = useId().replace(/:/g, "");
  const svgRef = useRef<SVGSVGElement>(null);
  const bbox = useMemo(() => loopsBox([source.outline]), [source.outline]);
  const frame: Frame = useMemo(() => ({ top: bbox.maxY }), [bbox.maxY]);
  const fit = useMemo<ViewBox>(() => {
    const pad = Math.max(bbox.maxX - bbox.minX, bbox.maxY - bbox.minY) * 0.05 + 0.2;
    return { x: bbox.minX - pad, y: 0 - pad, w: bbox.maxX - bbox.minX + 2 * pad, h: bbox.maxY - bbox.minY + 2 * pad };
  }, [bbox]);
  const [vb, setVb] = useState<ViewBox>(fit);
  const [pxW, setPxW] = useState(800);
  const [pending, setPending] = useState<string | null>(null);
  const [rect, setRect] = useState<{ from: Point2; to: Point2 } | null>(null);
  const drag = useRef<Drag | null>(null);
  const pointers = useRef(new Map<number, [number, number]>());
  const pinch = useRef<{ dist: number; box: ViewBox } | null>(null);

  useEffect(() => setVb(fit), [fit]);
  useEffect(() => setPending(null), [mode]);

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setPxW(el.clientWidth || 800));
    ro.observe(el);
    setPxW(el.clientWidth || 800);
    return () => ro.disconnect();
  }, []);

  // pan to an issue
  useEffect(() => {
    if (!p.focus) return;
    const [x, y] = p.focus.at;
    setVb((b) => {
      const w = Math.min(b.w, Math.max(fit.w * 0.35, 3));
      const h = (w * b.h) / b.w;
      return { x: x - w / 2, y: frame.top - y - h / 2, w, h };
    });
  }, [p.focus, fit.w, frame.top]);

  const u = vb.w / pxW; // plate inches per screen pixel

  const toPlate = useCallback(
    (e: { clientX: number; clientY: number }): Point2 => {
      const el = svgRef.current;
      const m = el?.getScreenCTM();
      if (!el || !m) return [0, 0];
      const pt = el.createSVGPoint();
      pt.x = e.clientX;
      pt.y = e.clientY;
      const q = pt.matrixTransform(m.inverse());
      return [q.x, frame.top - q.y];
    },
    [frame.top],
  );

  const graph = layout.kind === "ribs" ? layout.graph : null;
  const shapes = layout.kind === "shapes" ? layout.shapes : null;
  const nodeById = useMemo(() => new Map((graph?.nodes ?? []).map((n) => [n.id, n.at] as const)), [graph]);

  function zoom(factor: number, around?: [number, number]) {
    setVb((b) => {
      const cx = around ? around[0] : b.x + b.w / 2;
      const cy = around ? around[1] : b.y + b.h / 2;
      const w = Math.min(fit.w * 6, Math.max(0.5, b.w * factor));
      const h = (w * b.h) / b.w;
      return { x: cx - ((cx - b.x) / b.w) * w, y: cy - ((cy - b.y) / b.h) * h, w, h };
    });
  }

  function onWheel(e: React.WheelEvent) {
    const q = toPlate(e);
    zoom(e.deltaY > 0 ? 1.15 : 1 / 1.15, [q[0], frame.top - q[1]]);
  }

  function down(e: React.PointerEvent<SVGSVGElement>) {
    pointers.current.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      if (a && b) pinch.current = { dist: Math.hypot(a[0] - b[0], a[1] - b[1]), box: vb };
      drag.current = null;
      return;
    }
    const target = e.target as Element;
    const hit = target.closest("[data-hit]")?.getAttribute("data-hit") ?? "";
    const at = toPlate(e);
    svgRef.current?.setPointerCapture(e.pointerId);

    if (mode === "keepOut") {
      drag.current = { kind: "rect", from: at, to: at };
      setRect({ from: at, to: at });
      return;
    }
    if (mode === "addRib") {
      if (hit.startsWith("node:")) {
        const id = hit.slice(5);
        if (pending === null) setPending(id);
        else if (pending === id) setPending(null);
        else if (graph) {
          p.onEdit({ kind: "ribs", graph: addRib(graph, pending, id) });
          setPending(null);
        }
        return;
      }
      setPending(null);
    }
    if (hit.startsWith("node:")) {
      const id = hit.slice(5);
      p.onSelect({ kind: "node", id });
      drag.current = { kind: "node", id };
      return;
    }
    if (hit.startsWith("rib:")) {
      p.onSelect({ kind: "rib", index: Number(hit.slice(4)) });
      return;
    }
    if (hit.startsWith("shape:")) {
      const id = hit.slice(6);
      p.onSelect({ kind: "shape", id });
      drag.current = { kind: "shape", id, last: at };
      return;
    }
    if (hit.startsWith("text:")) {
      const index = Number(hit.slice(5));
      p.onSelect(null);
      p.onTextSelect(index);
      drag.current = { kind: "text", index };
      return;
    }
    if (hit.startsWith("keep:")) {
      p.onSelect({ kind: "keep", index: Number(hit.slice(5)) });
      return;
    }
    p.onSelect(null);
    p.onTextSelect(null);
    drag.current = { kind: "pan", startClient: [e.clientX, e.clientY], startBox: vb };
  }

  function move(e: React.PointerEvent<SVGSVGElement>) {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, [e.clientX, e.clientY]);
    if (pinch.current && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      if (a && b) {
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        const box = pinch.current.box;
        const factor = pinch.current.dist / Math.max(d, 1);
        const w = Math.min(fit.w * 6, Math.max(0.5, box.w * factor));
        const h = (w * box.h) / box.w;
        setVb({ x: box.x + box.w / 2 - w / 2, y: box.y + box.h / 2 - h / 2, w, h });
      }
      return;
    }
    const d = drag.current;
    if (!d) return;
    const at = toPlate(e);
    if (d.kind === "node" && graph) {
      p.onLive({ kind: "ribs", graph: moveNode(graph, d.id, at) });
    } else if (d.kind === "shape" && shapes) {
      p.onLive({ kind: "shapes", shapes: moveShape(shapes, d.id, at[0] - d.last[0], at[1] - d.last[1]) });
      d.last = at;
    } else if (d.kind === "text") {
      p.onTextMove(d.index, [Math.round(at[0] * 100) / 100, Math.round(at[1] * 100) / 100]);
    } else if (d.kind === "pan") {
      const k = d.startBox.w / pxW;
      setVb({ ...d.startBox, x: d.startBox.x - (e.clientX - d.startClient[0]) * k, y: d.startBox.y - (e.clientY - d.startClient[1]) * k });
    } else if (d.kind === "rect") {
      d.to = at;
      setRect({ from: d.from, to: at });
    }
  }

  function up(e: React.PointerEvent<SVGSVGElement>) {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.kind === "node" || d.kind === "shape") p.onDragEnd();
    if (d.kind === "text") p.onTextEnd();
    if (d.kind === "rect") {
      const k = rectKeepOut(d.from, d.to);
      setRect(null);
      if (k) p.onKeepOut(k);
    }
  }

  function dbl(e: React.MouseEvent<SVGSVGElement>) {
    const hit = (e.target as Element).closest("[data-hit]")?.getAttribute("data-hit") ?? "";
    if (!hit.startsWith("rib:") || !graph) return;
    const idx = Number(hit.slice(4));
    const rib = graph.ribs[idx];
    const a = rib && nodeById.get(rib.a);
    const b = rib && nodeById.get(rib.b);
    if (!a || !b) return;
    const near = nearestOnSegment(a, b, toPlate(e)).point;
    const r = splitRib(graph, idx, near);
    if (r) {
      p.onEdit({ kind: "ribs", graph: r.graph });
      p.onSelect({ kind: "node", id: r.nodeId });
    }
  }

  const outlinePath = loopsPath(frame, [source.outline]);
  const px = (n: number) => n * u;
  const plateColor = "var(--lt-plate)";

  return (
    <div className="lt-canvas-wrap">
      <svg
        ref={svgRef}
        className={`lt-canvas lt-mode-${mode}`}
        viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
        role="img"
        aria-label={`Drawing of the plate ${source.name}. Drag the dots to move ribs.`}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onWheel={onWheel}
        onDoubleClick={dbl}
      >
        <defs>
          <pattern id={`${uid}-keep`} width={px(8)} height={px(8)} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width={px(8)} height={px(8)} fill="rgba(255,93,98,0.16)" />
            <line x1="0" y1="0" x2="0" y2={px(8)} stroke="#ff5d62" strokeWidth={px(2)} />
          </pattern>
        </defs>
        <path d={outlinePath} fill={plateColor} stroke="var(--lt-edge)" strokeWidth={px(1.5)} />
        {result && result.allowed.length > 0 && <path className="lt-allowed" d={loopsPath(frame, result.allowed)} fillRule="evenodd" />}
        {source.cutouts.length > 0 && <path d={loopsPath(frame, source.cutouts)} className="lt-cutout" strokeWidth={px(1.2)} />}
        {result && result.pockets.length > 0 && (
          <path d={loopsPath(frame, result.pockets)} className={result.depth === null ? "lt-pocket" : "lt-pocket lt-pocket-blind"} strokeWidth={px(1.2)} />
        )}
        {result?.textCuts && result.textCuts.length > 0 && (
          <path d={loopsPath(frame, result.textCuts.flatMap((c) => [c.loop, ...c.islands]))} fillRule="evenodd" className={result.textCuts.some((c) => c.depth === null) ? "lt-pocket" : "lt-pocket lt-pocket-blind"} strokeWidth={px(1)} pointerEvents="none" />
        )}
        {source.holes.map((h) => (
          <circle key={h.id} cx={h.center[0]} cy={frame.top - h.center[1]} r={h.diameter / 2} className="lt-hole" strokeWidth={px(1.2)} />
        ))}

        {params.keepOuts.map((k, i) =>
          k.kind === "rect" ? (
            <rect
              key={i}
              data-hit={`keep:${i}`}
              x={k.min[0]}
              y={frame.top - k.max[1]}
              width={k.max[0] - k.min[0]}
              height={k.max[1] - k.min[1]}
              fill={`url(#${uid}-keep)`}
              stroke="#ff5d62"
              strokeWidth={px(selection?.kind === "keep" && selection.index === i ? 3 : 1.5)}
              strokeDasharray={`${px(6)} ${px(4)}`}
            />
          ) : (
            <circle key={i} data-hit={`keep:${i}`} cx={k.center[0]} cy={frame.top - k.center[1]} r={k.radius} fill={`url(#${uid}-keep)`} stroke="#ff5d62" strokeWidth={px(1.5)} />
          ),
        )}
        {rect && (
          <rect x={Math.min(rect.from[0], rect.to[0])} y={frame.top - Math.max(rect.from[1], rect.to[1])} width={Math.abs(rect.to[0] - rect.from[0])} height={Math.abs(rect.to[1] - rect.from[1])} fill="rgba(255,93,98,0.2)" stroke="#ff5d62" strokeWidth={px(1.5)} strokeDasharray={`${px(5)} ${px(3)}`} />
        )}

        {graph && (
          <g className="lt-ribs">
            {graph.ribs.map((r, i) => {
              const a = nodeById.get(r.a);
              const b = nodeById.get(r.b);
              if (!a || !b) return null;
              const sel = selection?.kind === "rib" && selection.index === i;
              return (
                <g key={`${r.a}-${r.b}-${i}`}>
                  <line x1={a[0]} y1={frame.top - a[1]} x2={b[0]} y2={frame.top - b[1]} stroke={sel ? "#ffd166" : "var(--lt-rib)"} strokeWidth={px(sel ? 3 : 1.6)} strokeLinecap="round" />
                  <line data-hit={`rib:${i}`} x1={a[0]} y1={frame.top - a[1]} x2={b[0]} y2={frame.top - b[1]} stroke="transparent" strokeWidth={px(16)} strokeLinecap="round" className="lt-hit" />
                </g>
              );
            })}
            {graph.nodes.map((n) => {
              const sel = selection?.kind === "node" && selection.id === n.id;
              const isPending = pending === n.id;
              return (
                <g key={n.id} data-hit={`node:${n.id}`} className="lt-node">
                  <circle cx={n.at[0]} cy={frame.top - n.at[1]} r={px(13)} fill="transparent" />
                  <circle cx={n.at[0]} cy={frame.top - n.at[1]} r={px(sel || isPending ? 7 : 5)} fill={sel ? "#ffd166" : isPending ? "#7be0b0" : "var(--lt-node)"} stroke="#0b0f12" strokeWidth={px(1.5)} />
                </g>
              );
            })}
          </g>
        )}
        {shapes?.map((s) => <ShapeView key={s.id} s={s} frame={frame} u={u} selected={selection?.kind === "shape" && selection.id === s.id} />)}

        {(params.texts ?? []).map((t, i) => {
          const zone = textZonePath(t, frame.top);
          return zone ? <path key={`zone${i}`} d={zone} className="lt-zone" fill="none" strokeWidth={px(1.2)} strokeDasharray={`${px(5)} ${px(4)}`} pointerEvents="none" /> : null;
        })}
        {(params.texts ?? []).map((t, i) => (
          <g key={`text${i}`} data-hit={`text:${i}`} className="lt-node lt-texthandle">
            <circle cx={t.at[0]} cy={frame.top - t.at[1]} r={px(16)} fill="transparent" />
            <rect x={t.at[0] - px(6)} y={frame.top - t.at[1] - px(6)} width={px(12)} height={px(12)} fill="#ffd166" stroke={p.selectedText === i ? "#ffffff" : "#0b0f12"} strokeWidth={px(p.selectedText === i ? 2.5 : 1.5)} />
            <text x={t.at[0] + px(10)} y={frame.top - t.at[1] - px(8)} fontSize={px(11)} fill="#ffd166" stroke="#0b0f12" strokeWidth={px(3)} paintOrder="stroke" pointerEvents="none">T{i + 1}</text>
          </g>
        ))}
        {(result?.issues ?? []).map((i, idx) =>
          i.at ? (
            <g key={`${i.code}-${idx}`} transform={`translate(${i.at[0]} ${frame.top - i.at[1]})`} className="lt-marker" pointerEvents="none">
              {highlight === i && <circle r={px(20)} fill="none" stroke={SEV_COLOR[i.severity]} strokeWidth={px(2.5)} className="lt-pulse" />}
              <circle r={px(8)} fill={SEV_COLOR[i.severity]} stroke="#0b0f12" strokeWidth={px(1.2)} />
              <text y={px(3.6)} textAnchor="middle" fontSize={px(11)} fontWeight="700" fill="#0b0f12">{i.severity === "info" ? "i" : "!"}</text>
            </g>
          ) : null,
        )}
      </svg>
      <div className="lt-zoom" role="group" aria-label="Zoom">
        <button type="button" onClick={() => zoom(1 / 1.4)} aria-label="Zoom in">+</button>
        <button type="button" onClick={() => zoom(1.4)} aria-label="Zoom out">−</button>
        <button type="button" onClick={() => setVb(fit)} aria-label="Fit the plate in view">Fit</button>
      </div>
      {mode === "addRib" && <p className="lt-canvas-hint" role="status">{pending ? "Now click the node where the rib ends." : "Click the node where the new rib starts."}</p>}
      {mode === "keepOut" && <p className="lt-canvas-hint" role="status">Drag a box over the area that must stay solid.</p>}
    </div>
  );
}

function ShapeView({ s, frame, u, selected }: { s: CutShape; frame: Frame; u: number; selected: boolean }) {
  const c = shapeCenter(s);
  return (
    <g data-hit={`shape:${s.id}`} className="lt-shape">
      {s.kind === "circle" ? (
        <circle cx={s.center[0]} cy={frame.top - s.center[1]} r={s.diameter / 2} fill="rgba(255,255,255,0.001)" stroke={selected ? "#ffd166" : "var(--lt-rib)"} strokeWidth={u * (selected ? 3 : 1.6)} strokeDasharray={`${u * 5} ${u * 3}`} />
      ) : (
        <path d={slotPath(frame, s.a, s.b, s.width)} fill="rgba(255,255,255,0.001)" stroke={selected ? "#ffd166" : "var(--lt-rib)"} strokeWidth={u * (selected ? 3 : 1.6)} strokeDasharray={`${u * 5} ${u * 3}`} />
      )}
      <circle cx={c[0]} cy={frame.top - c[1]} r={u * 4} fill={selected ? "#ffd166" : "var(--lt-node)"} />
    </g>
  );
}

export { deleteNode, deleteRib };
