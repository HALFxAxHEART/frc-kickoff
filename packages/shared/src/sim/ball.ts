/** What the slap-down and straightener engines need to know about a game piece beyond its outline. */
import { shellInertiaPerMass } from "./ellipse";
import type { GamePiece } from "./game-pieces";
import { outlineInertia, type Outline } from "./outline";
import { INCH_TO_M, LB_TO_KG } from "./units";

export const pieceMassKg = (p: GamePiece): number => Math.max(p.weightLb * LB_TO_KG, 0.02);

/**
 * Moment of inertia per unit mass (m²) for the outline being simulated. Balls and footballs are thin hollow shells,
 * pipes and rings use their outside and hole sizes, inflated cubes are a hollow skin, everything else is solid.
 * `yaw` = seen from above, spinning flat on the floor.
 */
export function pieceInertiaPerMass(p: GamePiece, view: Outline, yaw: boolean): number {
  const round = view.kind === "ellipse" && view.a === view.b;
  if (p.kind === "ball" || p.kind === "football") {
    const shell = shellInertiaPerMass((p.lengthIn / 2) * INCH_TO_M, (p.widthIn / 2) * INCH_TO_M);
    return !yaw && round ? shell.long : shell.across;
  }
  const m2 = INCH_TO_M * INCH_TO_M;
  if (p.kind === "tube" || p.kind === "disc") {
    const radii = ((p.widthIn / 2) ** 2 + (p.holeIn / 2) ** 2) * m2;
    // looking down the axle
    if (round) return radii / 2;
    const along = (p.kind === "tube" ? p.lengthIn : p.heightIn) * INCH_TO_M;
    return radii / 4 + (along * along) / 12;
  }
  const skin = p.kind === "box" && p.stiffnessNPerM < 5000 ? 5 / 3 : 1;
  return outlineInertia(view) * skin * m2;
}

/**
 * A time step short enough for this mass and spring: light, stiff pieces need a shorter one or the maths blows up.
 * Never shorter than 10 microseconds, which keeps a sweep quick.
 */
export const stableDt = (base: number, massKg: number, stiffnessNPerM: number): number => Math.max(1e-5, Math.min(base, 0.08 * Math.sqrt(massKg / stiffnessNPerM)));

/**
 * When a flat face touches on two corners they share one spring, split by how deep each is. Two equal corners push
 * like one, and a corner that has only just touched takes next to nothing, so there is no jump.
 */
export function depthShares<T extends { depth: number }>(hits: T[]): [T, number][] {
  const sum = hits.reduce((s, h) => s + h.depth, 0);
  return hits.map((h) => [h, h.depth / sum]);
}
