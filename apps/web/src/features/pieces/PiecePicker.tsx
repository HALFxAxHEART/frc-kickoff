import { GAME_PIECES, OWN_PIECE_ID, PIECE_KINDS, PIECE_KIND_LABEL, editPiece, findPiece, outlinePoints, pieceLies, type GamePiece, type Outline, type PieceKind } from "@frckickoff/shared";
import { useId } from "react";
import { Num } from "../intake-lab/Num";
import { NPM_TO_LB_PER_IN } from "../intake-lab/labState";

/** The names of the three sizes for each kind. null = follows from the others. */
const SIZES: Record<PieceKind, [string, string | null, string | null]> = {
  ball: ["Diameter (in)", null, null],
  football: ["Length (in)", "Width across (in)", null],
  tube: ["Length (in)", "Outside diameter (in)", null],
  disc: ["Outside diameter (in)", null, "Thickness (in)"],
  box: ["Length (in)", "Width (in)", "Height (in)"],
  cone: ["Height (in)", "Base width (in)", "Tip width (in)"],
};

/** Picks any past game piece, or "my own". The same control in every lab. */
export function PieceSelect({ piece, onChange, label = "Game piece" }: { piece: GamePiece; onChange: (p: GamePiece) => void; label?: string }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={piece.id} onChange={(e) => onChange(findPiece(e.target.value) ?? editPiece(piece, {}))}>
        {GAME_PIECES.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
        <option value={OWN_PIECE_ID}>{piece.id === OWN_PIECE_ID ? piece.name : "My own piece…"}</option>
      </select>
    </div>
  );
}

/** Which way the piece lies. Hidden when there is only one way. */
export function LieSelect({ piece, lie, onChange, label = "How it lies" }: { piece: GamePiece; lie: string; onChange: (id: string) => void; label?: string }) {
  const id = useId();
  const all = pieceLies(piece);
  if (all.length < 2) return null;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={all.some((q) => q.id === lie) ? lie : all[0]!.id} onChange={(e) => onChange(e.target.value)}>
        {all.map((q) => (
          <option key={q.id} value={q.id}>
            {q.label}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Every number of the piece. Changing one turns it into "my own piece". `feel` adds grip, floor friction and stiffness. */
export function PieceFields({ piece, onChange, feel = true }: { piece: GamePiece; onChange: (p: GamePiece) => void; feel?: boolean }) {
  const kindId = useId();
  const set = (patch: Partial<GamePiece>) => onChange(editPiece(piece, patch));
  const size = (v: number) => Math.min(40, Math.max(0.1, v));
  const names = SIZES[piece.kind];
  const keys = ["lengthIn", "widthIn", "heightIn"] as const;
  return (
    <>
      <div className="pv-controls">
        <div className="field">
          <label htmlFor={kindId}>Shape</label>
          <select id={kindId} value={piece.kind} onChange={(e) => set({ kind: PIECE_KINDS.find((k) => k === e.target.value) ?? piece.kind })}>
            {PIECE_KINDS.map((k) => (
              <option key={k} value={k}>
                {PIECE_KIND_LABEL[k]}
              </option>
            ))}
          </select>
        </div>
        {keys.map((k, i) =>
          names[i] ? (
            <label key={k} className="field">
              <span>{names[i]}</span>
              <Num value={piece[k]} min={0.1} step={0.25} onChange={(v) => set({ [k]: size(v) })} />
            </label>
          ) : null,
        )}
        {(piece.kind === "disc" || piece.kind === "tube") && (
          <label className="field">
            <span>Hole (in, 0 = none)</span>
            <Num value={piece.holeIn} min={0} step={0.25} onChange={(v) => set({ holeIn: Math.max(0, v) })} />
          </label>
        )}
        <label className="field">
          <span>Weight (lb{piece.weightKnown ? "" : ", our guess"})</span>
          <Num value={piece.weightLb} min={0.02} step={0.05} onChange={(v) => set({ weightLb: Math.min(20, Math.max(0.02, v)) })} />
        </label>
        {feel && (
          <>
            <label className="field">
              <span>Grip (estimate, 1 = normal)</span>
              <Num value={piece.gripMu} min={0.05} step={0.05} onChange={(v) => set({ gripMu: Math.min(3, Math.max(0.05, v)) })} />
            </label>
            <label className="field">
              <span>Floor friction (estimate)</span>
              <Num value={piece.carpetMu} min={0} step={0.05} onChange={(v) => set({ carpetMu: Math.min(3, Math.max(0, v)) })} />
            </label>
            <label className="field">
              <span>Stiffness, lb per in (estimate)</span>
              <Num value={Math.round(piece.stiffnessNPerM * NPM_TO_LB_PER_IN)} min={3} step={5} onChange={(v) => set({ stiffnessNPerM: Math.min(400000, Math.max(500, v / NPM_TO_LB_PER_IN)) })} />
            </label>
          </>
        )}
        {piece.kind === "disc" && (
          <label className="field" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <input type="checkbox" checked={piece.bends} onChange={(e) => set({ bends: e.target.checked })} />
            <span>Soft, bends round corners</span>
          </label>
        )}
      </div>
      <p className="muted">{piece.note}</p>
    </>
  );
}

/** SVG path data for an outline in its own frame, y up. Flip with scale(1,-1) or pass `flip`. */
export function outlinePath(o: Outline, scale = 1, flip = false): string {
  return `${outlinePoints(o).map((p, i) => `${i ? "L" : "M"}${(p.x * scale).toFixed(3)} ${(p.y * scale * (flip ? -1 : 1)).toFixed(3)}`).join("")}Z`;
}
