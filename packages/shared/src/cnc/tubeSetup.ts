/**
 * How a box tube sits on the tube board for each face's program. ONE place, used by the CAM (G-code comments and the
 * spec sheet's setup notes) and by the tube generator (flipOrder), so all three say the same thing.
 *
 * Derivation (face frames: apps/geometry/cnc_geometry/tube.py, tube frame X along the tube, Y across the wide side,
 * Z up the narrow side, min corner at 0). Each face's 2D frame is "seen from outside, x along the tube, y = `up`
 * direction of reframe(x, up = normal x X, normal)":
 *   top    (n = +Z): up = +Y   -> y runs along tube Y,  y = 0 edge at Y = 0   (shared with the FRONT face)
 *   front  (n = -Y): up = +Z   -> y runs along tube Z,  y = 0 edge at Z = 0   (shared with the BOTTOM face)
 *   bottom (n = -Z): up = -Y   -> y runs along tube -Y, y = 0 edge at Y = W   (shared with the BACK face)
 *   back   (n = +Y): up = -Z   -> y runs along tube -Z, y = 0 edge at Z = H   (shared with the TOP face)
 * The program's Y0 is the fence edge and its Y grows away from the fence, so the face whose edge sits at y = 0 must be
 * the one against the fence. The faces form a ring top -> front -> bottom -> back -> top, and the fence face of each is
 * the NEXT one in the ring. So the next program (in that ring order) is always one quarter turn about the tube's
 * length: the face that was against the fence comes up. X never changes (start end stays on the stop).
 */
import type { TubeFaceName } from "./report";

/** The fixed order the programs run in. */
export const TUBE_FACE_ORDER: readonly TubeFaceName[] = ["top", "front", "bottom", "back"];

/** Face against the fence while `face` is up (the face sharing the y = 0 edge of `face`'s frame). */
export const TUBE_FENCE_FACE: Record<TubeFaceName, TubeFaceName> = { top: "front", front: "bottom", bottom: "back", back: "top" };

/** Sort faces into the fixed program order. */
export function sortTubeFaces<T extends { face: TubeFaceName }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => TUBE_FACE_ORDER.indexOf(a.face) - TUBE_FACE_ORDER.indexOf(b.face));
}

const NAME: Record<TubeFaceName, string> = { top: "TOP", front: "FRONT", bottom: "BOTTOM", back: "BACK" };
const WHAT: Record<TubeFaceName, string> = {
  top: "the TOP face (the 2 in wide face of a 2x1)",
  front: "the FRONT face (a 1 in side of a 2x1)",
  bottom: "the BOTTOM face (the other 2 in face of a 2x1)",
  back: "the BACK face (the other 1 in side of a 2x1)",
};

/** Printed with every tube program and on the spec sheet: nobody has measured the clamp height yet. */
export const CLAMP_CHECK = "Before the first run, check that the spindle clears every clamp (boot 5.5 in wide, clamp body and bolts). If anything stands above the tube, move the clamp or stop.";

/** "TOP face up, FRONT face against the fence, start end against the stop." */
export function tubeSetupInstruction(face: TubeFaceName): string {
  return `Put ${WHAT[face]} UP with the ${NAME[TUBE_FENCE_FACE[face]]} face against the fence and the start end against the stop. Clamp the SIDES only. The whole top face is cut.`;
}

/** How to get from the previous program's setup to this one. `from` = the face that was up before (null = first program). */
export function tubeFlipInstruction(face: TubeFaceName, from: TubeFaceName | null): string {
  if (from === null) return tubeSetupInstruction(face);
  return `${flipCore(face, from)} ${CLAMP_MOVE}`;
}

const CLAMP_MOVE = "If a clamp would land on a cut-out part of the wall, move the clamp to solid tube.";

function flipCore(face: TubeFaceName, from: TubeFaceName): string {
  if (TUBE_FENCE_FACE[from] === face) {
    return `Roll the tube a quarter turn away from the fence (the ${NAME[face]} face was against the fence, now it comes up), start end still on the stop. ${tubeSetupInstruction(face)}`;
  }
  if (TUBE_FENCE_FACE[TUBE_FENCE_FACE[from]] === face) {
    return `Flip the tube over a half turn about its length (not end for end), start end still on the stop. ${tubeSetupInstruction(face)}`;
  }
  if (TUBE_FENCE_FACE[TUBE_FENCE_FACE[TUBE_FENCE_FACE[from]]] === face) {
    return `Roll the tube a quarter turn TOWARD the fence (the ${NAME[from]} face goes against the fence, the ${NAME[face]} face comes up), start end still on the stop. ${tubeSetupInstruction(face)}`;
  }
  return `Turn the tube about its length (not end for end), start end still on the stop. ${tubeSetupInstruction(face)}`;
}

/** Short upper-case form for a G-code comment line. */
export function tubeSetupShort(face: TubeFaceName): string {
  return `${NAME[face]} FACE UP, ${NAME[TUBE_FENCE_FACE[face]]} FACE AGAINST THE FENCE, START END AGAINST THE STOP`;
}
