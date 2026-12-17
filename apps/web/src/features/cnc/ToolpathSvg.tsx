import { useId } from "react";
import type { CncPreview } from "./types";

type P = [number, number];

function pathD(points: P[], h: number, closed = false): string {
  return points.map((p, i) => `${i === 0 ? "M" : "L"}${p[0].toFixed(3)} ${(h - p[1]).toFixed(3)}`).join(" ") + (closed ? " Z" : "");
}

const KIND_LABEL = {
  profile: "Outside profile",
  hole: "Holes",
  cutout: "Cutouts",
  pocket: "Pockets",
  tab: "Tabs (left uncut)",
} as const;

/** Stock, hatched clamp band, part outline, cuts by type, tabs. Machine frame: front-left is (0,0), Y up. */
export function ToolpathSvg({ preview }: { preview: CncPreview }) {
  const uid = useId().replace(/:/g, "");
  const { x: w, y: h } = preview.stock;
  const band = preview.clampBand;
  const tabs = preview.cuts.filter((c) => c.kind === "tab");
  const kinds = new Set(preview.cuts.map((c) => c.kind));
  return (
    <figure className="cnc-svg-figure">
      <svg
        viewBox={`${-0.3} ${-0.3} ${w + 0.6} ${h + 0.6}`}
        role="img"
        aria-label={`Toolpath over the stock: ${w} by ${h} inches, clamp band hatched`}
        className="cnc-svg"
      >
        <defs>
          <pattern id={`hatch-${uid}`} width="0.18" height="0.18" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="0.18" stroke="var(--cnc-hatch)" strokeWidth="0.04" />
          </pattern>
          <mask id={`band-${uid}`}>
            <rect x="0" y="0" width={w} height={h} fill="white" />
            <rect x={band} y={band} width={Math.max(0, w - 2 * band)} height={Math.max(0, h - 2 * band)} fill="black" />
          </mask>
        </defs>
        <rect x="0" y="0" width={w} height={h} fill="var(--cnc-stock)" stroke="var(--cnc-stock-edge)" strokeWidth="0.05" />
        <rect x="0" y="0" width={w} height={h} fill={`url(#hatch-${uid})`} mask={`url(#band-${uid})`} />
        {preview.partOutline.map((loop, i) => (
          <path key={i} d={pathD(loop as P[], h, true)} fill="var(--cnc-part)" stroke="none" />
        ))}
        {preview.rapids.map((r, i) => (
          <path key={`r${i}`} d={pathD(r as P[], h)} fill="none" stroke="var(--cnc-rapid)" strokeWidth="0.015" strokeDasharray="0.06 0.06" />
        ))}
        {preview.cuts
          .filter((c) => c.kind !== "tab")
          .map((c, i) => (
            <path
              key={i}
              d={pathD(c.path as P[], h)}
              fill="none"
              strokeLinejoin="round"
              stroke={`var(--cnc-${c.kind})`}
              strokeWidth={c.kind === "profile" ? 0.045 : 0.03}
              strokeDasharray={c.kind === "pocket" ? "0.09 0.06" : undefined}
            />
          ))}
        {tabs.map((t, i) => {
          const p = t.path[0];
          return p ? <circle key={`t${i}`} cx={p[0]} cy={h - p[1]} r="0.09" fill="var(--cnc-stock)" stroke="var(--cnc-tab)" strokeWidth="0.04" /> : null;
        })}
      </svg>
      <figcaption className="cnc-legend">
        <span><i className="cnc-swatch cnc-swatch-band" /> Clamp band (keep clamps here)</span>
        {(["profile", "hole", "cutout", "pocket", "tab"] as const)
          .filter((k) => kinds.has(k))
          .map((k) => (
            <span key={k}>
              <i className={`cnc-swatch cnc-swatch-${k}`} /> {KIND_LABEL[k]}
            </span>
          ))}
      </figcaption>
    </figure>
  );
}
