import type { PastSeries } from "@frckickoff/shared";
import { Source } from "./Source";

const W = 360;
const H = 210;
const LEFT = 34;
const BOTTOM = 174;
const TOP = 22;

export function BarChart({ series }: { series: PastSeries }) {
  const max = Math.max(...series.points.map((p) => p.value));
  const slot = (W - LEFT) / series.points.length;
  const y = (v: number) => BOTTOM - (v / max) * (BOTTOM - TOP);
  return (
    <figure className="card pg-chart">
      <figcaption>
        <strong>{series.title}</strong>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${series.title}. ${series.points.map((p) => `${p.year}: ${p.value}${series.unit}`).join(", ")}`}>
        <text className="pg-axis" transform={`translate(11 ${(TOP + BOTTOM) / 2}) rotate(-90)`} textAnchor="middle">
          {series.unit === "%" ? "Percent" : "Times the middle"}
        </text>
        <line className="pg-base" x1={LEFT} x2={W} y1={BOTTOM} y2={BOTTOM} />
        {series.points.map((p, i) => {
          const x = LEFT + i * slot + slot * 0.2;
          const w = slot * 0.6;
          const h = BOTTOM - y(p.value);
          const r = Math.min(4, h, w / 2);
          return (
            <g key={p.year}>
              <title>{`${p.year}: ${p.value}${series.unit}`}</title>
              <rect x={LEFT + i * slot} y={TOP} width={slot} height={BOTTOM - TOP} fill="transparent" />
              <path className="pg-bar" d={`M${x} ${BOTTOM}v${-(h - r)}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}v${h - r}z`} />
              <text className="pg-value" x={x + w / 2} y={y(p.value) - 5} textAnchor="middle">
                {p.value}
                {series.unit}
              </text>
              <text className="pg-axis" x={x + w / 2} y={BOTTOM + 14} textAnchor="middle">
                {p.year}
              </text>
            </g>
          );
        })}
        <text className="pg-axis" x={(LEFT + W) / 2} y={H - 4} textAnchor="middle">
          Season
        </text>
      </svg>
      <p className="muted">{series.axis}. No 2021 matches; 2020 appears only where week 1 data exists.</p>
      <p>{series.takeaway}</p>
      <Source text={series.source} />
    </figure>
  );
}
