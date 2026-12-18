import type { PlatePattern, PlateLightenParams } from "@frckickoff/shared";

export interface PatternInfo {
  id: PlatePattern;
  label: string;
  line: string;
  standard?: boolean;
  /** which size controls the pattern uses, and what they are called */
  /** slow to generate: the editor waits for a pause in dragging before rebuilding */
  slow?: boolean;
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
  { id: "diamonds", label: "Diamonds", line: "A square lattice turned 45°: diamond pockets with crossing ribs.", size: { cell: "Diamond side", angle: true, offset: true } },
  { id: "x_truss", label: "X-truss", line: "Square cells with both diagonals in every cell. Stiff in every direction.", size: { cell: "Square side", angle: true, offset: true } },
  { id: "chevrons", label: "Chevrons", slow: true, line: "Zigzag bands. Slowest pattern to draw: it updates when you pause.", size: { cell: "V half-width and rise", cell2: "Band pitch", cell2Min: 0.25, cell2Max: 24, cell2Step: 0.05, angle: true, offset: true } },
  { id: "alt_triangles", label: "Alternating triangles", line: "A Warren truss between two rails: up, down, up, down.", size: { cell: "Triangle base", cell2: "Row height (0 = equilateral)", cell2Min: 0, cell2Max: 24, cell2Step: 0.05, angle: true, offset: true } },
  { id: "double_triangles", label: "Double triangles", line: "Alternating triangles plus a vertical rib on every second row.", size: { cell: "Triangle base", cell2: "Row height (0 = equilateral)", cell2Min: 0, cell2Max: 24, cell2Step: 0.05, angle: true, offset: true } },
  { id: "nested_triangles", label: "Nested triangles", line: "Each triangle holds a half-size one tied to its corners. Needs big triangles (3.5 in or more).", size: { cell: "Outer triangle side", angle: true, offset: true } },
  { id: "stagger_circles", label: "Staggered circles", line: "Big round holes in a staggered grid, small holes in the gaps when they fit.", size: { cell: "Big hole diameter", cell2: "Spacing, centre to centre", cell2Min: 0.25, cell2Max: 24, cell2Step: 0.05, angle: true, offset: true } },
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
      {id === "isogrid" && <path d="M4 18 L8 8 L12 18 L16 8 L20 18 M4 18 H20 M8 8 H16 M6 13 H18" {...s} />}
      {id === "hex" && <path d="M8 6 L11 6 L12.5 8.6 L11 11.2 L8 11.2 L6.5 8.6 Z M14 12 L17 12 L18.5 14.6 L17 17.2 L14 17.2 L12.5 14.6 Z M8 14 L11 14 L12.5 16.6 L11 19 L8 19 L6.5 16.6 Z" {...s} />}
      {id === "radial" && <><circle cx="12" cy="12" r="2.2" {...s} /><path d="M12 9.8 V4 M14.2 12 H20 M12 14.2 V20 M9.8 12 H4" {...s} /><circle cx="12" cy="12" r="6.5" {...s} opacity="0.6" /></>}
      {id === "circles" && <><circle cx="8" cy="8" r="2.4" {...s} /><circle cx="16" cy="8" r="2.4" {...s} /><circle cx="8" cy="16" r="2.4" {...s} /><circle cx="16" cy="16" r="2.4" {...s} /></>}
      {id === "diamonds" && <path d="M12 3 L21 12 L12 21 L3 12 Z M7.5 7.5 L16.5 16.5 M16.5 7.5 L7.5 16.5" {...s} />}
      {id === "x_truss" && <path d="M4 4 H20 V20 H4 Z M4 4 L20 20 M20 4 L4 20" {...s} />}
      {id === "chevrons" && <path d="M4 8 L12 4 L20 8 M4 14 L12 10 L20 14 M4 20 L12 16 L20 20" {...s} />}
      {id === "alt_triangles" && <path d="M3 18 H21 M3 6 H21 M3 18 L7.5 6 L12 18 L16.5 6 L21 18" {...s} />}
      {id === "double_triangles" && <path d="M3 18 H21 M3 6 H21 M3 18 L7.5 6 L12 18 L16.5 6 L21 18 M12 6 V18" {...s} />}
      {id === "nested_triangles" && <path d="M12 3.5 L21 19 H3 Z M12 10 L16.5 17.5 H7.5 Z" {...s} />}
      {id === "stagger_circles" && <><circle cx="7" cy="8" r="3" {...s} /><circle cx="17" cy="8" r="3" {...s} /><circle cx="12" cy="16" r="3" {...s} /></>}
      {id === "slots" && <><rect x="5" y="6" width="14" height="4" rx="2" {...s} /><rect x="5" y="14" width="14" height="4" rx="2" {...s} /></>}
    </svg>
  );
}

/** Nested triangles drop out below about this outer side (the inner kites get narrower than the 1/8 in bit). */
export const NESTED_MIN_SIDE = 3.5;
