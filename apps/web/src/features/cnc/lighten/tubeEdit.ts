/** Pure helpers for the tube page: clamp snapping, copying a face's settings, the face -> 3D placement. */
import type { TubeFaceSpec, TubeSpec } from "@frckickoff/shared";
import type { TubeFaceName } from "@frckickoff/shared";

export const FACE_ORDER: readonly TubeFaceName[] = ["top", "bottom", "front", "back"];

/** Nearest odd whole inch (1, 3, 5 ...) inside [1, length - 1]; the jig clamps sit on odd inches. */
export function snapOddInch(x: number, length: number): number {
  const maxOdd = Math.max(1, 2 * Math.floor((length - 1 - 1) / 2) + 1);
  const odd = 2 * Math.round((x - 1) / 2) + 1;
  return Math.max(1, Math.min(maxOdd, odd));
}

/** Move clamp `index` to `x` (snapped). Keeps the list sorted, and refuses to put two clamps on the same inch. */
export function moveClamp(clamps: number[], index: number, x: number, length: number): number[] {
  const snapped = snapOddInch(x, length);
  if (clamps.some((c, i) => i !== index && Math.abs(c - snapped) < 1e-6)) return clamps;
  return clamps.map((c, i) => (i === index ? snapped : c)).sort((a, b) => a - b);
}

/** Copy one face's pattern and offsets onto every other chosen face (the face names stay). */
export function copyFaceToAll(faces: TubeFaceSpec[], from: TubeFaceName): TubeFaceSpec[] {
  const src = faces.find((f) => f.face === from);
  if (!src) return faces;
  // pattern and offsets are copied; each face keeps its own text
  const { texts: _own, ...rest } = src;
  return faces.map((f) => (f.face === from ? f : { ...rest, face: f.face, ...(f.texts ? { texts: f.texts } : {}) }));
}

export function faceWidthOf(spec: Pick<TubeSpec, "width" | "height">, face: TubeFaceName): number {
  return face === "top" || face === "bottom" ? spec.width : spec.height;
}

/** Length of a tube in the order the user thinks of it: "1 in from the bottom, 2 in from the top" => start 1, far 2. */
export function usableRange(length: number, f: Pick<TubeFaceSpec, "startOffset" | "endOffset">): [number, number] {
  return [f.startOffset, Math.max(f.startOffset, length - f.endOffset)];
}

/**
 * Place a point of a face frame (x along the tube, y across from the face's front edge) in tube space:
 * X along the tube, Y across the 2 in width (0 = the front side), Z up (0 = bottom). The 3D picture is a model of the
 * faces, so "front" is the side that faces the viewer's start position.
 */
export function faceToTube(spec: Pick<TubeSpec, "width" | "height">, face: TubeFaceName, x: number, y: number): [number, number, number] {
  const { width: W, height: H } = spec;
  switch (face) {
    case "top": return [x, y, H];
    case "bottom": return [x, y, 0];
    case "front": return [x, 0, y];
    case "back": return [x, W, y];
  }
}

/** Isometric-ish projection with a yaw (0, 90, 180, 270 deg turns of the tube) and a fixed tilt. Screen y points down. */
export function project(p: [number, number, number], yawDeg: number, cx: number, cy: number): { x: number; y: number; depth: number } {
  const a = (yawDeg * Math.PI) / 180;
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  // centre the model first so it turns about its middle
  const x = p[0] - cx;
  const y = p[1] - cy;
  const rx = x * ca - y * sa;
  const ry = x * sa + y * ca;
  const tilt = 0.6; // sin of the camera elevation
  const k = Math.sqrt(1 - tilt * tilt);
  return { x: rx, y: ry * tilt - p[2] * k, depth: ry };
}

/** Outward normal of each face in tube space, to decide which faces are visible after a turn. */
export function faceNormal(face: TubeFaceName): [number, number, number] {
  switch (face) {
    case "top": return [0, 0, 1];
    case "bottom": return [0, 0, -1];
    case "front": return [0, -1, 0];
    case "back": return [0, 1, 0];
  }
}

/** A face is visible when its normal points toward the camera: up, or toward the viewer after the yaw. */
export function faceVisible(face: TubeFaceName, yawDeg: number): boolean {
  const n = faceNormal(face);
  if (n[2] > 0) return true;
  if (n[2] < 0) return false;
  const a = (yawDeg * Math.PI) / 180;
  const ry = n[0] * Math.sin(a) + n[1] * Math.cos(a);
  return ry > 1e-9;
}

/** Same test for any outward normal (the two end faces of the tube). */
export function normalVisible(n: [number, number, number], yawDeg: number): boolean {
  if (n[2] > 0) return true;
  if (n[2] < 0) return false;
  const a = (yawDeg * Math.PI) / 180;
  return n[0] * Math.sin(a) + n[1] * Math.cos(a) > 1e-9;
}
