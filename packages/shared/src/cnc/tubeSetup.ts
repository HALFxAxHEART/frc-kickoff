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
import { MACHINE } from "./machine";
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
export function tubeSetupShort(face: TubeFaceName, farEnd = false): string {
  const step: TubeStep = { face, farEnd };
  return `${NAME[face]} FACE UP, ${NAME[tubeStepFence(step)]} FACE AGAINST THE FENCE, ${farEnd ? "FAR END" : "START END"} AGAINST THE STOP`;
}

// ---------------------------------------------------------------------------------------------------------------------
// END-SWAP. A hand-cut tube is not exactly the length on the sheet, so a feature measured from the start stop is only
// right near the start end. Anything in the last MACHINE.tubeKeepOutEnd of the tube (the plug holes at the far end) is
// cut in its own program AFTER the tube is turned end for end, so that end is against the stop and those features are
// measured from the stop like start-end features. The keep-out is not relaxed.
//
// The turn is half a turn about the VERTICAL axis (the tube stays flat on the board, like a turntable). The face that
// was up stays up. Along the tube x -> length - x. Across the tube Y -> W - Y, so the face that was away from the fence
// is now against it. In each face's own frame (y = 0 at the fence edge) this is the half turn of the face about its
// normal: (x, y) -> (length - x, faceWidth - y). The fence face of a face therefore becomes the OPPOSITE one:
//   top: back   front: top   bottom: front   back: bottom
// i.e. TUBE_FENCE_FACE applied three times. Front and back swap places across the fence, as a half turn does.
// ---------------------------------------------------------------------------------------------------------------------

/** A program setup: which face is up and which end is against the stop. */
export interface TubeStep {
  face: TubeFaceName;
  /** true = the FAR end (the end that is away from the stop in the first programs) is against the stop */
  farEnd: boolean;
}

/** Order of the end-swapped programs: each is a quarter turn away from the fence from the one before (top, back, bottom, front). */
export const TUBE_FAR_ORDER: readonly TubeFaceName[] = ["top", "back", "bottom", "front"];

/** Face against the fence while `step.face` is up. */
export function tubeStepFence(step: TubeStep): TubeFaceName {
  const next = TUBE_FENCE_FACE[step.face];
  return step.farEnd ? TUBE_FENCE_FACE[TUBE_FENCE_FACE[next]] : next;
}

/** A feature centre (x along the tube from the start end) is in the far-end zone that is cut after the end-swap. */
export function isFarEndX(x: number, length: number): boolean {
  return x > length - MACHINE.tubeKeepOutEnd;
}

/** Mirror a face-frame point for the end-swapped program (half turn of the face about its normal). Rounded to 1e-6. */
export function endSwapPoint(p: readonly [number, number], length: number, faceWidth: number): [number, number] {
  const r = (v: number): number => Math.round(v * 1e6) / 1e6;
  return [r(length - p[0]), r(faceWidth - p[1])];
}

/** All the steps in run order: the normal faces first (start end on the stop), then the end-swapped ones. */
export function tubeSteps(nearFaces: readonly TubeFaceName[], farFaces: readonly TubeFaceName[]): TubeStep[] {
  const near = TUBE_FACE_ORDER.filter((f) => nearFaces.includes(f)).map((face): TubeStep => ({ face, farEnd: false }));
  const far = TUBE_FAR_ORDER.filter((f) => farFaces.includes(f)).map((face): TubeStep => ({ face, farEnd: true }));
  return [...near, ...far];
}

/** Setup text for a step when nothing has been cut yet (or for a fresh setup). */
export function tubeStepSetup(step: TubeStep): string {
  if (!step.farEnd) return tubeSetupInstruction(step.face);
  return `Put ${WHAT[step.face]} UP with the ${NAME[tubeStepFence(step)]} face against the fence and the FAR end (the end that is away from the stop in the other programs) against the stop. Clamp the SIDES only. This program cuts only the features near that end; X is measured from the stop.`;
}

/** How to get from the previous step to this one (`from` = null for the first program). */
export function tubeStepInstruction(step: TubeStep, from: TubeStep | null): string {
  if (from === null) return tubeStepSetup(step);
  if (!step.farEnd && !from.farEnd) return tubeFlipInstruction(step.face, from.face);
  let at: TubeStep = from;
  const parts: string[] = [];
  if (from.farEnd !== step.farEnd) {
    const after: TubeStep = { face: from.face, farEnd: step.farEnd };
    parts.push(
      `END-SWAP: turn the tube end for end about the VERTICAL axis, flat on the board (like a turntable, not a flip). The ${NAME[from.face]} face stays up; the ${NAME[tubeStepFence(from)]} face that was against the fence moves away from it and the ${NAME[tubeStepFence(after)]} face is now against the fence. ${step.farEnd ? "The FAR end is now against the stop." : "The start end is against the stop again."}`,
    );
    at = after;
  }
  if (at.face !== step.face) parts.push(`${rollText(at, step)} ${tubeStepSetup(step)}`);
  else parts.push(`Check: ${tubeStepSetup(step)}`);
  parts.push(CLAMP_MOVE);
  return parts.join(" ");
}

/** Roll about the tube's length (same end on the stop) from `at` to `to`. */
function rollText(at: TubeStep, to: TubeStep): string {
  const fence = tubeStepFence(at);
  const end = at.farEnd ? "far end" : "start end";
  if (to.face === fence) return `Roll the tube a quarter turn away from the fence (the ${NAME[to.face]} face was against the fence, now it comes up), ${end} still on the stop.`;
  if (to.face === TUBE_FENCE_FACE[TUBE_FENCE_FACE[at.face]]) return `Flip the tube over a half turn about its length (not end for end), ${end} still on the stop.`;
  return `Roll the tube a quarter turn TOWARD the fence (the ${NAME[at.face]} face goes against the fence, the ${NAME[to.face]} face comes up), ${end} still on the stop.`;
}
