import { outlineExtent, type GamePiece, type Outline } from "@frckickoff/shared";
import { outlinePath } from "../pieces/PiecePicker";

/** The hole of a ring or pipe, when this view looks straight down it. 0 = none to see. */
export const holeRadiusIn = (piece: GamePiece, outline: Outline): number =>
  (piece.kind === "disc" || piece.kind === "tube") && outline.kind === "ellipse" && outline.a === outline.b ? Math.min(piece.holeIn / 2, outline.a * 0.95) : 0;

/** A piece at the origin of an SVG group, its travel direction toward +x, with a line marking which way that is. */
export function PieceShape({ piece, outline, className = "il-piece pv-ball" }: { piece: GamePiece; outline: Outline; className?: string }) {
  const hole = holeRadiusIn(piece, outline);
  return (
    <>
      <path d={outlinePath(outline, 1, true)} className={className} />
      {hole > 0 && <circle r={hole} className="pv-hole" />}
      <line x1={0} y1={0} x2={outlineExtent(outline, 0).right * 0.85} y2={0} className="il-piece-mark" />
    </>
  );
}
