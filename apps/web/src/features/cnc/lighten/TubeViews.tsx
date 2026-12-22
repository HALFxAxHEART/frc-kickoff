import { useRef } from "react";
import { type TubeFaceName, type TubeFaceSpec, type TubeResult, type TubeSpec } from "@frckickoff/shared";
import { circlePoints, loopPoints, loopsPath } from "./svgPath";
import { FACE_ORDER, faceToTube, faceWidthOf, moveClamp, normalVisible, project, usableRange } from "./tubeEdit";
import { useSvgUnit } from "./useSvgUnit";
import { textZonePath } from "./textSpot";

export const FACE_LABEL: Record<TubeFaceName, string> = { top: "Top", bottom: "Bottom", front: "Front", back: "Back" };
const FACE_COLOR: Record<TubeFaceName, string> = { top: "#3b5870", bottom: "#2c4153", front: "#35506a", back: "#2f485f" };

/* -- cross-section: which face is which, and where the START end is -- */
export function CrossSection({ spec }: { spec: Pick<TubeSpec, "width" | "height" | "wall"> }) {
  const s = 46 / Math.max(spec.width, spec.height);
  const W = spec.width * s;
  const H = spec.height * s;
  const ox = 40;
  const oy = 34;
  const t = Math.max(2, spec.wall * s);
  return (
    <svg viewBox="0 0 250 110" className="lt-xsec" role="img" aria-label="Tube end view: top, bottom, front and back faces, and the start end against the jig stop">
      <rect x={ox} y={oy} width={W} height={H} rx="4" fill="#2c4153" stroke="#9fb7c9" strokeWidth="1.5" />
      <rect x={ox + t} y={oy + t} width={W - 2 * t} height={H - 2 * t} rx="2" fill="#12181d" />
      <g fontSize="10" fill="#dbe6ee" textAnchor="middle">
        <text x={ox + W / 2} y={oy - 6}>TOP</text>
        <text x={ox + W / 2} y={oy + H + 14}>BOTTOM</text>
        <text x={ox - 18} y={oy + H / 2 + 3}>BACK</text>
        <text x={ox + W + 20} y={oy + H / 2 + 3}>FRONT</text>
      </g>
      <g transform="translate(150 34)">
        <text x="0" y="-8" fontSize="9" fill="#9aa7b2">Side view</text>
        <rect x="0" y="0" width="90" height="26" fill="#2c4153" stroke="#9fb7c9" />
        <rect x="-8" y="-4" width="8" height="34" fill="#e8b84a" />
        <text x="-4" y="46" fontSize="9" fill="#e8b84a" textAnchor="start">START end</text>
        <text x="-4" y="57" fontSize="8.5" fill="#9aa7b2" textAnchor="start">(against the jig stop)</text>
        <text x="90" y="40" fontSize="9" fill="#9aa7b2" textAnchor="end">far end</text>
      </g>
    </svg>
  );
}

/* -- the unfolded strip view with dimensions, end offsets and draggable clamp markers -- */
export function TubeStrip({ spec, result, onClamps, onTextMove, selectedText, onTextSelect }: { spec: TubeSpec; result: TubeResult | null; onClamps: (c: number[]) => void; onTextMove: (face: TubeFaceName, index: number, at: [number, number]) => void; selectedText: { face: TubeFaceName; index: number } | null; onTextSelect: (s: { face: TubeFaceName; index: number } | null) => void }) {
  // faces with a pattern, plus faces that only carry plug holes
  const faces = FACE_ORDER.filter((f) => spec.faces.some((x) => x.face === f) || result?.faces.some((x) => x.face === f));
  const L = spec.length;
  // room for the face names on the left: 64 screen pixels, whatever the zoom or screen width.
  // (padL is in drawing units; solve padL = 64 * vbW / pxWidth with vbW = L + padL + padR.)
  const { ref, pxWidth } = useSvgUnit(1);
  const padR = 0.6;
  const padL = Math.max(1.2, (64 * (L + padR)) / Math.max(pxWidth - 64, 64));
  const vbW = L + padL + padR;
  const u = vbW / pxWidth;
  const rowGap = 1.1 * Math.max(u * 14, 0.55);
  const label = u * 12;
  const heights = faces.map((f) => faceWidthOf(spec, f));
  const top0 = u * 48; // room for the START / far end captions above the clamp numbers
  const rows: { face: TubeFaceName; y0: number; h: number }[] = [];
  let y = top0;
  for (let i = 0; i < faces.length; i++) {
    const f = faces[i]!;
    rows.push({ face: f, y0: y, h: heights[i]! });
    y += heights[i]! + rowGap;
  }
  const vbH = y + u * 22;
  const drag = useRef<number | null>(null);
  const textDrag = useRef<{ face: TubeFaceName; index: number; y0: number; h: number } | null>(null);

  function toXY(e: React.PointerEvent): [number, number] {
    const el = ref.current;
    const m = el?.getScreenCTM();
    if (!el || !m) return [0, 0];
    const pt = el.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const q = pt.matrixTransform(m.inverse());
    return [q.x - padL, q.y];
  }
  const toX = (e: React.PointerEvent): number => toXY(e)[0];

  return (
    <svg
      ref={ref}
      className="lt-strip"
      viewBox={`0 0 ${vbW} ${vbH}`}
      role="img"
      aria-label="Unfolded view of the tube faces with the pattern, the end offsets and the side clamp positions"
      onPointerMove={(e) => {
        if (drag.current !== null) onClamps(moveClamp(spec.clampX, drag.current, toX(e), L));
        const td = textDrag.current;
        if (td) {
          const [x, y] = toXY(e);
          const r2 = (v: number) => Math.round(v * 100) / 100;
          onTextMove(td.face, td.index, [r2(Math.min(L, Math.max(0, x))), r2(Math.min(td.h, Math.max(0, td.y0 + td.h - y)))]);
        }
      }}
      onPointerUp={() => { drag.current = null; textDrag.current = null; }}
      onPointerCancel={() => { drag.current = null; textDrag.current = null; }}
    >
      <g transform={`translate(${padL} 0)`}>
        {rows.map(({ face, y0, h }) => {
          const fs: TubeFaceSpec = spec.faces.find((x) => x.face === face) ?? { face, pattern: { kind: "grid_holes", diameter: 0.201, rows: 1, every: 1 }, startOffset: 0, endOffset: 0, edgeMargin: 0.125 };
          const feat = result?.faces.find((x) => x.face === face);
          const [from, to] = usableRange(L, fs);
          const yy = (v: number) => y0 + h - v; // face y (from the front edge) up
          return (
            <g key={face}>
              <rect x={0} y={y0} width={L} height={h} fill={FACE_COLOR[face]} stroke="#9fb7c9" strokeWidth={u * 1.2} />
              <rect x={0} y={y0 + (h - Math.max(0, h - 2 * fs.edgeMargin)) / 2 - 0} width={L} height={Math.max(0, h - 2 * fs.edgeMargin)} fill="none" stroke="#9fb7c9" strokeWidth={u} strokeDasharray={`${u * 3} ${u * 3}`} opacity="0.5" />
              <path d={`M0 ${y0}H${from}V${y0 + h}H0Z M${to} ${y0}H${L}V${y0 + h}H${to}Z`} fill="rgba(232,184,74,0.18)" />
              {feat?.holes.map((hole, i) => {
                const plug = feat.plugHoles?.some((p) => p.center[0] === hole.center[0] && p.center[1] === hole.center[1]);
                return <circle key={i} cx={hole.center[0]} cy={yy(hole.center[1])} r={hole.diameter / 2} fill="#0d1216" stroke={plug ? "#ff9f43" : "#bfe7ff"} strokeWidth={plug ? u * 2 : u} data-plug={plug ? "1" : undefined} />;
              })}
              {(fs.texts ?? []).map((t, i) => {
                const zone = textZonePath(t, y0 + h, true);
                return zone ? <path key={`z${i}`} d={zone} className="lt-zone" fill="none" strokeWidth={u * 1.4} strokeDasharray={`${u * 5} ${u * 4}`} pointerEvents="none" /> : null;
              })}
              {feat && feat.loops.length > 0 && <path d={loopsPath({ top: y0 + h }, feat.loops).replace(/NaN/g, "0")} fill="#0d1216" stroke="#bfe7ff" strokeWidth={u} />}
              {feat?.textCuts && feat.textCuts.length > 0 && (
                <path d={loopsPath({ top: y0 + h }, feat.textCuts.flatMap((c) => [c.loop, ...c.islands])).replace(/NaN/g, "0")} fillRule="evenodd" fill="#0d1216" stroke="#bfe7ff" strokeWidth={u} pointerEvents="none" />
              )}
              {(fs.texts ?? []).map((t, i) => (
                <g key={`t${i}`} className="lt-clamp" style={{ cursor: "grab" }} onPointerDown={(e) => { textDrag.current = { face, index: i, y0, h }; onTextSelect({ face, index: i }); ref.current?.setPointerCapture(e.pointerId); }}>
                  <circle cx={t.at[0]} cy={yy(t.at[1])} r={u * 16} fill="transparent" />
                  <rect x={t.at[0] - u * 6} y={yy(t.at[1]) - u * 6} width={u * 12} height={u * 12} fill="#ffd166" stroke={selectedText?.face === face && selectedText.index === i ? "#ffffff" : "#0b0f12"} strokeWidth={u * 2} />
                  <text x={t.at[0] + u * 9} y={yy(t.at[1]) - u * 8} fontSize={u * 11} fill="#ffd166" pointerEvents="none">T{i + 1}</text>
                </g>
              ))}
              <text x={-u * 6} y={y0 + h / 2 + label / 3} fontSize={label} fill="#dbe6ee" textAnchor="end" fontWeight="700">{FACE_LABEL[face]}</text>
              <Dim x1={0} x2={from} y={y0 + h + rowGap * 0.45} u={u} text={`${fmt(fs.startOffset)} in`} side="left" />
              <Dim x1={to} x2={L} y={y0 + h + rowGap * 0.45} u={u} text={`${fmt(fs.endOffset)} in`} side="right" />
            </g>
          );
        })}
        {spec.clampX.map((x, i) => (
          <g
            key={i}
            className="lt-clamp"
            tabIndex={0}
            role="slider"
            aria-label={`Clamp ${i + 1}`}
            aria-valuemin={1}
            aria-valuemax={L - 1}
            aria-valuenow={x}
            aria-valuetext={`${x} inches from the start end`}
            transform={`translate(${x} ${top0 - u * 8})`}
            onPointerDown={(e) => {
              drag.current = i;
              ref.current?.setPointerCapture(e.pointerId);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                e.preventDefault();
                onClamps(moveClamp(spec.clampX, i, x + (e.key === "ArrowLeft" ? -2 : 2), L));
              }
            }}
          >
            <rect x={-u * 16} y={-u * 20} width={u * 32} height={u * 40} fill="transparent" />
            <path d={`M${-u * 9} ${-u * 14}H${u * 9}L0 ${u * 4}Z`} fill="#9fb7c9" stroke="#0b0f12" strokeWidth={u} />
            <text y={-u * 18} fontSize={u * 11} textAnchor="middle" fill="#c9d8e4">{x}</text>
          </g>
        ))}
        <text x={0} y={u * 10} fontSize={u * 11} fill="#e8b84a">◀ START end (jig stop)</text>
        <text x={L} y={u * 10} fontSize={u * 11} fill="#9aa7b2" textAnchor="end">far end</text>
      </g>
    </svg>
  );
}

function fmt(v: number): string {
  return String(Math.round(v * 100) / 100);
}

function Dim({ x1, x2, y, u, text, side }: { x1: number; x2: number; y: number; u: number; text: string; side: "left" | "right" }) {
  if (x2 - x1 < 0.01) return null;
  // A short span cannot hold its caption: hang the caption inward from the strip's end so it never lands on the face label.
  const textWidth = text.length * u * 6.5;
  const narrow = x2 - x1 < textWidth + u * 4;
  const tx = narrow ? (side === "left" ? x1 : x2) : (x1 + x2) / 2;
  const anchor = narrow ? (side === "left" ? "start" : "end") : "middle";
  return (
    <g stroke="#e8b84a" strokeWidth={u} fill="#e8b84a">
      <line x1={x1} y1={y} x2={x2} y2={y} />
      <line x1={x1} y1={y - u * 3} x2={x1} y2={y + u * 3} />
      <line x1={x2} y1={y - u * 3} x2={x2} y2={y + u * 3} />
      <text x={tx} y={y - u * 4} fontSize={u * 10.5} stroke="none" textAnchor={anchor}>{text}</text>
    </g>
  );
}

/* -- isometric 3D tube, hand-rolled projection -- */
export function TubeIso({ spec, result, yaw: turn }: { spec: TubeSpec; result: TubeResult | null; yaw: number }) {
  // the tube is shown from a corner (28 deg off square) so two sides and an end are visible; `turn` adds the 90 deg steps
  const yaw = turn + 28;
  const { width: W, height: H, length: L, wall } = spec;
  const cx = L / 2;
  const cy = W / 2;
  const P = (p: [number, number, number]) => project(p, yaw, cx, cy);
  const pts = (list: [number, number, number][]) => list.map((p) => { const q = P(p); return `${q.x.toFixed(3)},${q.y.toFixed(3)}`; }).join(" ");
  // bounds from all 8 corners at this yaw
  const corners: [number, number, number][] = [];
  for (const x of [0, L]) for (const y of [0, W]) for (const z of [0, H]) corners.push([x, y, z]);
  const proj = corners.map(P);
  const minX = Math.min(...proj.map((q) => q.x));
  const maxX = Math.max(...proj.map((q) => q.x));
  const minY = Math.min(...proj.map((q) => q.y));
  const maxY = Math.max(...proj.map((q) => q.y));
  const pad = Math.max(maxX - minX, maxY - minY) * 0.08 + 0.3;
  const vb = `${minX - pad} ${minY - pad} ${maxX - minX + 2 * pad} ${maxY - minY + 2 * pad}`;
  const unit = (maxX - minX + 2 * pad) / 720;

  const faceSurface = (f: TubeFaceName): [number, number, number][] => {
    const fw = faceWidthOf(spec, f);
    return [faceToTube(spec, f, 0, 0), faceToTube(spec, f, L, 0), faceToTube(spec, f, L, fw), faceToTube(spec, f, 0, fw)];
  };
  const visible = FACE_ORDER.filter((f) => normalVisible(f === "top" ? [0, 0, 1] : f === "bottom" ? [0, 0, -1] : f === "front" ? [0, -1, 0] : [0, 1, 0], yaw));
  const startVisible = normalVisible([-1, 0, 0], yaw);
  const farVisible = normalVisible([1, 0, 0], yaw);
  const cap = (x: number) => (
    <g key={`cap${x}`}>
      <polygon points={pts([[x, 0, 0], [x, W, 0], [x, W, H], [x, 0, H]])} fill="#2a3b4a" stroke="#9fb7c9" strokeWidth={unit * 1.2} />
      <polygon points={pts([[x, wall, wall], [x, W - wall, wall], [x, W - wall, H - wall], [x, wall, H - wall]])} fill="#0f1519" stroke="#9fb7c9" strokeWidth={unit} />
    </g>
  );

  return (
    <svg viewBox={vb} className="lt-iso" role="img" aria-label="3D view of the tube with the pattern on the visible faces">
      {startVisible && cap(0)}
      {farVisible && cap(L)}
      {visible.map((f) => {
        const feat = result?.faces.find((x) => x.face === f);
        const poly = (pp: [number, number][]) => pts(pp.map(([a, b]) => faceToTube(spec, f, a, b)));
        return (
          <g key={f}>
            <polygon points={pts(faceSurface(f))} fill={FACE_COLOR[f]} stroke="#9fb7c9" strokeWidth={unit * 1.2} />
            {feat?.holes.map((h, i) => (
              <polygon key={`h${i}`} points={poly(circlePoints(h.center, h.diameter, 18))} fill="#0d1216" stroke={feat.plugHoles?.some((p) => p.center[0] === h.center[0] && p.center[1] === h.center[1]) ? "#ff9f43" : "#bfe7ff"} strokeWidth={unit * 0.8} />
            ))}
            {feat?.loops.map((l, i) => (
              <polygon key={`l${i}`} points={poly(loopPoints(l))} fill="#0d1216" stroke="#bfe7ff" strokeWidth={unit * 0.8} />
            ))}
            {feat?.textCuts?.map((c, i) => (
              <polygon key={`x${i}`} points={poly(loopPoints(c.loop))} fill="#0d1216" stroke="#bfe7ff" strokeWidth={unit * 0.6} />
            ))}
            <text x={P(faceToTube(spec, f, L / 2, faceWidthOf(spec, f) / 2)).x} y={P(faceToTube(spec, f, L / 2, faceWidthOf(spec, f) / 2)).y + unit * 4} fontSize={unit * 13} fill="#ffffff" opacity="0.6" textAnchor="middle" fontWeight="700" stroke="#0b1013" strokeWidth={unit * 3} paintOrder="stroke">{FACE_LABEL[f].toUpperCase()}</text>
          </g>
        );
      })}
      <g fill="#e8b84a" fontSize={unit * 13} fontWeight="700">
        <circle cx={P([0, W / 2, H]).x} cy={P([0, W / 2, H]).y} r={unit * 5} />
        <text x={P([0, W / 2, H]).x - unit * 8} y={P([0, W / 2, H]).y - unit * 10} textAnchor="middle">START</text>
      </g>
    </svg>
  );
}
