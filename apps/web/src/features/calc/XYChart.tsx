import { useEffect, useRef, useState, type PointerEvent } from "react";

export interface Series {
  label: string;
  color: string;
  points: { x: number; y: number | null }[];
  dashed?: boolean;
}

export interface Mark {
  x: number;
  y: number;
  label: string;
  color: string;
}

function niceStep(span: number, count: number): number {
  const raw = span / count;
  const pow = 10 ** Math.floor(Math.log10(raw));
  return ([1, 2, 2.5, 5, 10].find((m) => m * pow >= raw) ?? 10) * pow;
}

function ticks(lo: number, hi: number, count: number): number[] {
  const step = niceStep(hi - lo, count);
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-6; v += step) out.push(Math.abs(v) < step * 1e-6 ? 0 : v);
  return out;
}

const fmt = (v: number) => (Math.abs(v) >= 100 ? v.toFixed(0) : Number(v.toFixed(2)).toString());

/** A small line chart drawn at its real pixel width, so the text stays readable on a phone. */
export function XYChart({
  series,
  marks = [],
  xLabel,
  yLabel,
  height = 240,
  logX = false,
}: {
  series: Series[];
  marks?: Mark[];
  xLabel: string;
  yLabel: string;
  height?: number;
  logX?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [hoverX, setHoverX] = useState<number | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => setWidth(Math.max(240, entries[0]?.contentRect.width ?? 600)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const all = series.flatMap((s) => s.points.filter((p): p is { x: number; y: number } => p.y !== null && Number.isFinite(p.y)));
  if (all.length < 2) {
    return (
      <div className="xy" ref={box}>
        <p className="muted">Nothing to plot with these inputs.</p>
      </div>
    );
  }
  const xs = all.map((p) => p.x).concat(marks.map((m) => m.x));
  const ys = all.map((p) => p.y).concat(marks.map((m) => m.y));
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs, x0 + 1e-6);
  let y0 = Math.min(0, ...ys);
  let y1 = Math.max(0, ...ys);
  if (y1 - y0 < 1e-9) y1 = y0 + 1;
  y1 += (y1 - y0) * 0.08;
  if (y0 < 0) y0 -= (y1 - y0) * 0.05;
  const L = 46;
  const R = 12;
  const T = 10;
  const B = 34;
  const tx = (x: number) => (logX ? Math.log(x) : x);
  const px = (x: number) => L + ((tx(x) - tx(x0)) / (tx(x1) - tx(x0))) * (width - L - R);
  const py = (y: number) => T + (1 - (y - y0) / (y1 - y0)) * (height - T - B);
  const xTicks = logX ? [2, 3, 5, 8, 10, 15, 20, 30, 40, 60, 100, 150, 200, 300].filter((v) => v >= x0 && v <= x1) : ticks(x0, x1, width < 420 ? 4 : 8);

  const path = (s: Series) => {
    let pen = false;
    return s.points
      .map((p) => {
        if (p.y === null || !Number.isFinite(p.y)) {
          pen = false;
          return "";
        }
        const cmd = `${pen ? "L" : "M"}${px(p.x).toFixed(1)} ${py(p.y).toFixed(1)}`;
        pen = true;
        return cmd;
      })
      .join(" ");
  };

  const nearest = (s: Series, x: number) =>
    s.points.reduce<{ x: number; y: number | null } | null>((b, p) => (b === null || Math.abs(tx(p.x) - tx(x)) < Math.abs(tx(b.x) - tx(x)) ? p : b), null);

  const move = (e: PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const f = Math.min(1, Math.max(0, (e.clientX - rect.left - L) / (width - L - R)));
    const t = tx(x0) + f * (tx(x1) - tx(x0));
    setHoverX(logX ? Math.exp(t) : t);
  };
  const first = series[0];
  const snapped = hoverX !== null && first ? (nearest(first, hoverX)?.x ?? null) : null;

  return (
    <div className="xy" ref={box}>
      {series.length > 1 && (
        <div className="xy-legend">
          {series.map((s) => (
            <span key={s.label}>
              <i style={{ background: s.color }} />
              {s.label}
            </span>
          ))}
        </div>
      )}
      <svg height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${yLabel} against ${xLabel}`} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setHoverX(null)}>
        {ticks(y0, y1, 5).map((v) => (
          <g key={`y${v}`}>
            <line className="grid" x1={L} x2={width - R} y1={py(v)} y2={py(v)} />
            <text x={L - 6} y={py(v) + 4} textAnchor="end">
              {fmt(v)}
            </text>
          </g>
        ))}
        {xTicks.map((v) => (
          <text key={`x${v}`} x={px(v)} y={height - 18} textAnchor="middle">
            {fmt(v)}
          </text>
        ))}
        <line className="ax" x1={L} x2={width - R} y1={py(0)} y2={py(0)} />
        <text x={(L + width - R) / 2} y={height - 3} textAnchor="middle">
          {xLabel}
        </text>
        {series.map((s) => (
          <path key={s.label} d={path(s)} fill="none" stroke={s.color} strokeWidth={2} strokeDasharray={s.dashed ? "5 4" : undefined} />
        ))}
        {marks.map((m, i) => (
          <g key={m.label}>
            <circle cx={px(m.x)} cy={py(m.y)} r={5} fill={m.color} stroke="var(--surface)" strokeWidth={2} />
            <text x={Math.min(width - R - 4, Math.max(L + 4, px(m.x)))} y={marks.slice(0, i).some((o) => Math.abs(px(o.x) - px(m.x)) < 80) ? py(m.y) + 18 : Math.max(T + 10, py(m.y) - 10)} textAnchor={px(m.x) > width * 0.7 ? "end" : px(m.x) < width * 0.3 ? "start" : "middle"} style={{ fill: "var(--text-primary)" }}>
              {m.label}
            </text>
          </g>
        ))}
        {snapped !== null && <line x1={px(snapped)} x2={px(snapped)} y1={T} y2={height - B} stroke="var(--text-muted)" />}
      </svg>
      <div className="xy-read">
        {snapped !== null
          ? `${xLabel} ${fmt(snapped)}: ${series.map((s) => `${series.length > 1 ? `${s.label} ` : `${yLabel} `}${nearest(s, snapped)?.y?.toFixed(2) ?? "n/a"}`).join(", ")}`
          : `Vertical: ${yLabel}`}
      </div>
    </div>
  );
}
