import type { PlatePattern, PlateLightenParams } from "@frckickoff/shared";

export interface PatternInfo {
  id: PlatePattern;
  label: string;
  line: string;
  standard?: boolean;
  /** which size controls the pattern uses, and what they are called */
  size: { cell?: string; cell2?: string; cell2Min?: number; cell2Max?: number; cell2Step?: number; angle: boolean; offset: boolean };
}

/** One line each, from .cnc-build/phase6/research-patterns.md. */
export const PATTERNS: readonly PatternInfo[] = [
  { id: "truss", label: "Truss", standard: true, line: "Ribs run between the holes, so the load goes hole to hole. What the best teams cut.", size: { angle: false, offset: false } },
  { id: "isogrid", label: "Isogrid", line: "Even triangles over the whole plate. Good on big plates (over about 6 × 6 in), looks great, slower to cut.", size: { cell: "Triangle size", angle: true, offset: true } },
  { id: "hex", label: "Honeycomb", line: "Hexagon pockets. Rare in FRC; fine for looks and for flat panels.", size: { cell: "Hexagon size", angle: true, offset: true } },
  { id: "radial", label: "Spokes", line: "Spokes out from a bearing bore with a ring, the lightning-wheel look.", size: { cell2: "Number of spokes", cell2Min: 3, cell2Max: 12, cell2Step: 1, angle: true, offset: false } },
  { id: "circles", label: "Round holes", line: "Standards: triangles, not swiss cheese. Fast to cut, weak per pound; fine for belly pans.", size: { cell: "Hole diameter", cell2: "Hole spacing", cell2Min: 0.4, cell2Max: 12, cell2Step: 0.05, angle: true, offset: true } },
  { id: "slots", label: "Slots", line: "Long rounded slots. Good for tube and for plates that bend one way.", size: { cell: "Slot width", cell2: "Slot length", cell2Min: 0.5, cell2Max: 24, cell2Step: 0.05, angle: true, offset: true } },
] as const;

export function patternInfo(id: PlatePattern): PatternInfo {
  return PATTERNS.find((p) => p.id === id) ?? PATTERNS[0]!;
}

/** Params that change WHERE the pattern puts its ribs/shapes (so the layout must be rebuilt), vs only how thick things are. */
export function layoutChanging(a: PlateLightenParams, b: PlateLightenParams): boolean {
  return a.pattern !== b.pattern || a.cellSize !== b.cellSize || a.cellSize2 !== b.cellSize2 || a.angleDeg !== b.angleDeg || a.offset[0] !== b.offset[0] || a.offset[1] !== b.offset[1];
}

/** Tiny icon for the picker (24 x 24). */
export function PatternIcon({ id }: { id: PlatePattern }) {
  const s = { stroke: "currentColor", strokeWidth: 1.6, fill: "none", strokeLinecap: "round", strokeLinejoin: "round" } as const;
  return (
    <svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true" focusable="false">
      <rect x="2" y="2" width="20" height="20" rx="2" {...s} opacity="0.5" />
      {id === "truss" && <path d="M5 19 L12 6 L19 19 M5 19 H19 M8.5 12.5 H15.5 M12 6 V19" {...s} />}
      {id === "isogrid" && <path d="M4 9 H20 M4 15 H20 M8 4 L4 15 M12 4 L8 20 M16 4 L12 20 M20 4 L16 20 M8 4 L16 20 M12 4 L20 15" {...s} strokeWidth="1.2" />}
      {id === "hex" && <path d="M8 6 L11 6 L12.5 8.6 L11 11.2 L8 11.2 L6.5 8.6 Z M14 12 L17 12 L18.5 14.6 L17 17.2 L14 17.2 L12.5 14.6 Z M8 14 L11 14 L12.5 16.6 L11 19 L8 19 L6.5 16.6 Z" {...s} />}
      {id === "radial" && <><circle cx="12" cy="12" r="2.2" {...s} /><path d="M12 9.8 V4 M14.2 12 H20 M12 14.2 V20 M9.8 12 H4" {...s} /><circle cx="12" cy="12" r="6.5" {...s} opacity="0.6" /></>}
      {id === "circles" && <><circle cx="8" cy="8" r="2.4" {...s} /><circle cx="16" cy="8" r="2.4" {...s} /><circle cx="8" cy="16" r="2.4" {...s} /><circle cx="16" cy="16" r="2.4" {...s} /></>}
      {id === "slots" && <><rect x="5" y="6" width="14" height="4" rx="2" {...s} /><rect x="5" y="14" width="14" height="4" rx="2" {...s} /></>}
    </svg>
  );
}
