export type DriveKind = "htd5" | "gt2-3" | "chain25" | "chain35";

export interface DriveKindSpec {
  id: DriveKind;
  label: string;
  /** Pitch in inches for chain, millimetres for belts. */
  pitch: number;
  unit: "mm" | "in";
  isChain: boolean;
}

/** HTD 5 mm and GT2 3 mm are millimetre pitches by definition; ANSI #25 chain is 1/4 in pitch, #35 is 3/8 in. */
export const DRIVE_KINDS: DriveKindSpec[] = [
  { id: "htd5", label: "HTD 5mm belt", pitch: 5, unit: "mm", isChain: false },
  { id: "gt2-3", label: "GT2 3mm belt", pitch: 3, unit: "mm", isChain: false },
  { id: "chain25", label: "#25 chain", pitch: 0.25, unit: "in", isChain: true },
  { id: "chain35", label: "#35 chain", pitch: 0.375, unit: "in", isChain: true },
];

export function getDriveKind(id: DriveKind): DriveKindSpec {
  const k = DRIVE_KINDS.find((d) => d.id === id);
  if (!k) throw new Error(`Unknown drive kind: ${id}`);
  return k;
}

/**
 * Pitch circle diameter used for the centre-distance geometry: N*p/pi, for belts and chain alike. This is the
 * convention behind the standard chain length formula (equal sprockets: C = (links - teeth) / 2 pitches).
 */
export function pitchDiameter(teeth: number, pitch: number): number {
  return (teeth * pitch) / Math.PI;
}

/** True pitch diameter of a chain sprocket (the polygon the chain pins sit on), p / sin(180/N). Display only. */
export function chainSprocketPitchDiameter(teeth: number, pitch: number): number {
  return pitch / Math.sin(Math.PI / teeth);
}

/** Length of an open belt/chain loop around two pitch circles at centre distance c (all lengths same unit). */
export function loopLength(c: number, d1: number, d2: number): number {
  const half = Math.abs(d2 - d1) / 2;
  return 2 * Math.sqrt(c * c - half * half) + (Math.PI * (d1 + d2)) / 2 + Math.abs(d2 - d1) * Math.asin(half / c);
}

/**
 * Centre distance for a given loop length, solved by bisection on the exact open-belt geometry.
 * Returns null when the loop is too short to reach around both pitch circles.
 */
export function centerDistanceForLength(length: number, d1: number, d2: number): number | null {
  const lo0 = Math.abs(d2 - d1) / 2 + 1e-9;
  if (loopLength(lo0, d1, d2) > length) return null;
  let lo = lo0;
  let hi = Math.max(length, lo0 * 2);
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (loopLength(mid, d1, d2) < length) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export interface DriveInput {
  kind: DriveKind;
  teethSmall: number;
  teethLarge: number;
  /** Number of belt teeth, or chain links. */
  loopCount: number;
}

export interface DriveResult {
  /** Centre distance in pitch units converted to inches. */
  centerDistanceIn: number | null;
  ratio: number;
  /** Wrap angle of the belt/chain on the small pulley in degrees. */
  smallWrapDeg: number | null;
  /** Teeth of the small pulley that are in mesh with the belt/chain. */
  teethInMesh: number | null;
  pitchDiameterSmallIn: number;
  pitchDiameterLargeIn: number;
}

const MM_PER_IN = 25.4;

function toIn(valueInPitchUnits: number, spec: DriveKindSpec): number {
  return spec.unit === "mm" ? valueInPitchUnits / MM_PER_IN : valueInPitchUnits;
}

export function driveResult(input: DriveInput): DriveResult {
  const spec = getDriveKind(input.kind);
  const small = Math.min(input.teethSmall, input.teethLarge);
  const large = Math.max(input.teethSmall, input.teethLarge);
  const d1 = pitchDiameter(small, spec.pitch);
  const d2 = pitchDiameter(large, spec.pitch);
  const length = input.loopCount * spec.pitch;
  const c = centerDistanceForLength(length, d1, d2);
  let wrap: number | null = null;
  let mesh: number | null = null;
  if (c !== null) {
    wrap = 180 - (2 * (Math.asin((d2 - d1) / (2 * c)) * 180)) / Math.PI;
    mesh = (small * wrap) / 360;
  }
  return {
    centerDistanceIn: c === null ? null : toIn(c, spec),
    ratio: large / small,
    smallWrapDeg: wrap,
    teethInMesh: mesh,
    pitchDiameterSmallIn: toIn(spec.isChain ? chainSprocketPitchDiameter(small, spec.pitch) : d1, spec),
    pitchDiameterLargeIn: toIn(spec.isChain ? chainSprocketPitchDiameter(large, spec.pitch) : d2, spec),
  };
}

export interface LoopOption {
  loopCount: number;
  centerDistanceIn: number;
  /** Achieved minus target (in). */
  errorIn: number;
}

/**
 * The belt tooth counts (or chain link counts, even only) whose centre distance is closest to the target,
 * the two just below and two just above, so you can pick a stock size. Check what the vendor actually stocks.
 */
export function nearestLoops(input: Omit<DriveInput, "loopCount">, targetCenterIn: number): LoopOption[] {
  const spec = getDriveKind(input.kind);
  const small = Math.min(input.teethSmall, input.teethLarge);
  const large = Math.max(input.teethSmall, input.teethLarge);
  const d1 = pitchDiameter(small, spec.pitch);
  const d2 = pitchDiameter(large, spec.pitch);
  const targetPitchUnits = spec.unit === "mm" ? targetCenterIn * MM_PER_IN : targetCenterIn;
  const exactLength = loopLength(Math.max(targetPitchUnits, Math.abs(d2 - d1) / 2 + 1e-6), d1, d2);
  const exactCount = exactLength / spec.pitch;
  const stepCount = spec.isChain ? 2 : 1;
  const base = Math.floor(exactCount / stepCount) * stepCount;
  const out: LoopOption[] = [];
  for (let k = -1; k <= 2; k++) {
    const count = base + k * stepCount;
    const c = centerDistanceForLength(count * spec.pitch, d1, d2);
    if (c === null || count <= 0) continue;
    const cIn = toIn(c, spec);
    out.push({ loopCount: count, centerDistanceIn: cIn, errorIn: cIn - targetCenterIn });
  }
  return out;
}
