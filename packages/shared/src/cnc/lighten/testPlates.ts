/** Synthetic plates for the lightening tests and proof (no private CAD). */
import { rectLoop } from "../testFactory";
import type { LightenSource } from "./contract";

export function mkPlate(kind: "bearing" | "grid40" | "plain"): LightenSource {
  const base = { jobId: "t", name: kind, material: "al6061" as const, thickness: 0.125, cutouts: [], pockets: [] };
  if (kind === "plain") return { ...base, outline: rectLoop(0, 0, 8, 6), holes: [], volume: 8 * 6 * 0.125 };
  if (kind === "bearing") {
    const holes = [{ id: "bore", center: [4, 4] as [number, number], diameter: 1.125, through: true }];
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 + 0.3;
      holes.push({ id: `b${i}`, center: [4 + 1.5 * Math.cos(a), 4 + 1.5 * Math.sin(a)], diameter: 0.201, through: true });
    }
    for (const [x, y] of [[0.75, 0.75], [7.25, 0.75], [0.75, 7.25], [7.25, 7.25]] as [number, number][]) holes.push({ id: `c${holes.length}`, center: [x, y], diameter: 0.201, through: true });
    return { ...base, outline: rectLoop(0, 0, 8, 8), holes, volume: 64 * 0.125 };
  }
  const holes: LightenSource["holes"] = [];
  for (let i = 0; i < 8; i++) for (let j = 0; j < 5; j++) holes.push({ id: `h${holes.length}`, center: [1 + i * 1.4 + (j % 2) * 0.3, 1.2 + j * 2.4], diameter: 0.201, through: true });
  return { ...base, outline: rectLoop(0, 0, 12, 12), holes, volume: 144 * 0.125 };
}
