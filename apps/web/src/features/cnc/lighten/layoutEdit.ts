/**
 * Pure edits of a plate layout (rib graph or cut shapes) and of the keep-out list. Every function returns a new value
 * and never mutates its input, so the undo stack can just keep the old objects. The server re-validates everything.
 */
import { LIGHTEN_LIMITS, type CutShape, type PlateLayout, type PlateLightenParams, type RibGraph } from "@frckickoff/shared";
import type { Point2 } from "@frckickoff/shared";

export type KeepOut = PlateLightenParams["keepOuts"][number];

export const NUDGE_SMALL = 0.01;
export const NUDGE_BIG = 0.1;

export function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

export function nextId(existing: Iterable<string>, prefix: string): string {
  let max = 0;
  for (const id of existing) {
    if (id.startsWith(prefix)) {
      const n = Number(id.slice(prefix.length));
      if (Number.isInteger(n) && n > max) max = n;
    }
  }
  return `${prefix}${max + 1}`;
}

export function moveNode(g: RibGraph, id: string, at: Point2): RibGraph {
  return { ...g, nodes: g.nodes.map((n) => (n.id === id ? { id, at: [round3(at[0]), round3(at[1])] } : n)) };
}

export function nudgeNode(g: RibGraph, id: string, dx: number, dy: number): RibGraph {
  const n = g.nodes.find((x) => x.id === id);
  return n ? moveNode(g, id, [n.at[0] + dx, n.at[1] + dy]) : g;
}

export function ribExists(g: RibGraph, a: string, b: string): boolean {
  return g.ribs.some((r) => (r.a === a && r.b === b) || (r.a === b && r.b === a));
}

/** Add a rib between two existing nodes. Same node twice, a missing node, a duplicate or the size cap = no change. */
export function addRib(g: RibGraph, a: string, b: string): RibGraph {
  if (a === b || ribExists(g, a, b) || g.ribs.length >= LIGHTEN_LIMITS.maxRibs) return g;
  const ids = new Set(g.nodes.map((n) => n.id));
  if (!ids.has(a) || !ids.has(b)) return g;
  return { ...g, ribs: [...g.ribs, { a, b }] };
}

export function deleteRib(g: RibGraph, index: number): RibGraph {
  if (index < 0 || index >= g.ribs.length) return g;
  return { ...g, ribs: g.ribs.filter((_, i) => i !== index) };
}

/** Put a new node on rib `index` at `at` and replace the rib by two. Returns the new graph and the new node's id. */
export function splitRib(g: RibGraph, index: number, at: Point2): { graph: RibGraph; nodeId: string } | null {
  const rib = g.ribs[index];
  if (!rib || g.nodes.length >= LIGHTEN_LIMITS.maxNodes || g.ribs.length + 1 > LIGHTEN_LIMITS.maxRibs) return null;
  const nodeId = nextId(g.nodes.map((n) => n.id), "u");
  const ribs = g.ribs.filter((_, i) => i !== index);
  ribs.push({ a: rib.a, b: nodeId }, { a: nodeId, b: rib.b });
  return { graph: { nodes: [...g.nodes, { id: nodeId, at: [round3(at[0]), round3(at[1])] }], ribs }, nodeId };
}

/** Delete a node and every rib that touches it. */
export function deleteNode(g: RibGraph, id: string): RibGraph {
  return { nodes: g.nodes.filter((n) => n.id !== id), ribs: g.ribs.filter((r) => r.a !== id && r.b !== id) };
}

/** Nearest point on the segment p-q to `at`, and the distance. */
export function nearestOnSegment(p: Point2, q: Point2, at: Point2): { point: Point2; dist: number; t: number } {
  const dx = q[0] - p[0];
  const dy = q[1] - p[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((at[0] - p[0]) * dx + (at[1] - p[1]) * dy) / len2));
  const point: Point2 = [p[0] + t * dx, p[1] + t * dy];
  return { point, dist: Math.hypot(at[0] - point[0], at[1] - point[1]), t };
}

/* shapes ----------------------------------------------------------------------------------------------------------- */

export function moveShape(shapes: CutShape[], id: string, dx: number, dy: number): CutShape[] {
  return shapes.map((s) => {
    if (s.id !== id) return s;
    if (s.kind === "circle") return { ...s, center: [round3(s.center[0] + dx), round3(s.center[1] + dy)] };
    return { ...s, a: [round3(s.a[0] + dx), round3(s.a[1] + dy)], b: [round3(s.b[0] + dx), round3(s.b[1] + dy)] };
  });
}

export function deleteShape(shapes: CutShape[], id: string): CutShape[] {
  return shapes.filter((s) => s.id !== id);
}

export function shapeCenter(s: CutShape): Point2 {
  return s.kind === "circle" ? s.center : [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2];
}

/* keep-outs -------------------------------------------------------------------------------------------------------- */

/** A rectangle from two opposite corners, in any order. Rejects slivers under 0.05 in. */
export function rectKeepOut(p: Point2, q: Point2): KeepOut | null {
  const min: Point2 = [round3(Math.min(p[0], q[0])), round3(Math.min(p[1], q[1]))];
  const max: Point2 = [round3(Math.max(p[0], q[0])), round3(Math.max(p[1], q[1]))];
  if (max[0] - min[0] < 0.05 || max[1] - min[1] < 0.05) return null;
  return { kind: "rect", min, max };
}

export function addKeepOut(list: KeepOut[], k: KeepOut): KeepOut[] {
  return list.length >= LIGHTEN_LIMITS.maxKeepOuts ? list : [...list, k];
}

export function deleteKeepOut(list: KeepOut[], index: number): KeepOut[] {
  return list.filter((_, i) => i !== index);
}

export function layoutOf(layout: PlateLayout): { graph: RibGraph | null; shapes: CutShape[] | null } {
  return layout.kind === "ribs" ? { graph: layout.graph, shapes: null } : { graph: null, shapes: layout.shapes };
}
