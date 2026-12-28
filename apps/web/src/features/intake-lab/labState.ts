import { z } from "zod";
import {
  barContact,
  DEFAULT_FRAME_HEIGHT_IN,
  findPiece,
  gamePieceSchema,
  OWN_PIECE_ID,
  rollerLie,
  ROLLER_SURFACES,
  type GamePiece,
  type ArmAnalysis,
  type IntakeArmDrive,
  type IntakeBar,
  type IntakeLabConfig,
  type IntakeLinkage,
  type RollerSurfaceSpec,
} from "@frckickoff/shared";

/** Everything the Intake Lab remembers between visits (saved in this browser only). */
export interface LabState {
  /** the piece being tested: one from the shared list, or the user's own */
  piece: GamePiece;
  /** how it lies (rollerLies ids) */
  lie: string;
  /** the user's own pieces kept for later */
  myPieces: GamePiece[];
  pieceStartXIn: number;
  bars: IntakeBar[];
  driveSpeedFtPerSec: number;
  rollerMotorId: string;
  rollerOutput: number;
  bumper: { depthIn: number; bottomIn: number; topIn: number };
  surfaces: RollerSurfaceSpec[];
  linkage: IntakeLinkage;
  armDrive: IntakeArmDrive;
  /** underside of the frame above the carpet. Bars and joints are STORED as drawn at the default height: see liftedLab. */
  frameHeightIn: number;
  /** false = the bumpers keep their own height when the frame is raised */
  bumpersMove: boolean;
}

const bar = (id: string, xIn: number, yIn: number, passes: IntakeBar["passes"]): IntakeBar => ({
  id,
  xIn,
  yIn,
  tubeOdIn: 2,
  tubeSurface: "poly-grip",
  wheelOdIn: 0,
  wheelSurface: "flex-wheel",
  ratio: 2,
  passes,
});

/** A layout that pulls a 2025 coral in at 2-15 ft/s (checked in the simulator), all 2 in polycarb tubes with grip tape. */
export const DEFAULT_BARS: IntakeBar[] = [
  bar("B1", 13, 5, "under"),
  bar("B2", 6.5, 1.6, "over"),
  bar("B3", 7.5, 11, "under"),
  bar("B4", 3.3, 7.2, "over"),
  bar("B5", -1, 11.5, "under"),
];

/** A buildable 4-bar for the default bars (found by searching layouts in the simulator): links 4-10 in,
 *  stows inside the frame, clears the bumper and the fixed roller B5, folds up when hit, stays 40+ degrees from toggle. */
export function defaultLinkage(): IntakeLinkage {
  return { a: { x: -6.8, y: 11.5 }, b: { x: -9.8, y: 14.5 }, c: { x: 3.1, y: 14.5 }, d: { x: -1.7, y: 18.7 }, stowedDriverDeg: 141.5, barsFixed: ["B5"] };
}

export function defaultArmDrive(): IntakeArmDrive {
  return { motorId: "kraken-x60", numMotors: 1, ratio: 45, statorLimitA: 60, efficiency: 0.85, plateMassLb: 5, barMassLb: 0.8, linkMassLb: 1 };
}

export function defaultLabState(): LabState {
  return {
    piece: { ...findPiece("coral-2025")! },
    lie: "across",
    myPieces: [],
    pieceStartXIn: 22,
    bars: DEFAULT_BARS.map((b) => ({ ...b })),
    driveSpeedFtPerSec: 8,
    rollerMotorId: "kraken-x60",
    rollerOutput: 0.8,
    bumper: { depthIn: 3.5, bottomIn: 1, topIn: 6 },
    surfaces: ROLLER_SURFACES.map((s) => ({ ...s })),
    linkage: defaultLinkage(),
    armDrive: defaultArmDrive(),
    frameHeightIn: DEFAULT_FRAME_HEIGHT_IN,
    bumpersMove: false,
  };
}

export const MIN_FRAME_HEIGHT_IN = 0.25;
export const MAX_FRAME_HEIGHT_IN = 10;

const surfaceId = z.enum([
  "poly-bare",
  "poly-grip",
  "poly-silicone",
  "compliant-wheel",
  "flex-wheel",
  "star-flex-30a",
  "star-flex-45a",
  "star-flex-60a",
  "stealth-wheel",
]);
const pt = z.object({ x: z.number(), y: z.number() });
/** A piece as saved before the shared game piece list. */
const oldPieceSchema = z.object({
  id: z.string(),
  name: z.string(),
  diameterIn: z.number(),
  weightLb: z.number(),
  shape: z.enum(["tube", "ball", "ellipsoid"]),
  stiffnessNPerM: z.number(),
  carpetMu: z.number(),
  lengthIn: z.number().optional(),
});
type OldPiece = z.infer<typeof oldPieceSchema>;

const labSchema = z.object({
  piece: gamePieceSchema.optional(),
  lie: z.string().max(20).optional(),
  myPieces: z.array(gamePieceSchema).optional(),
  // older saves: their own list, the chosen id and how a long piece lay
  pieces: z.array(oldPieceSchema).optional(),
  pieceId: z.string().optional(),
  orientation: z.enum(["sideways", "end-on", "standing"]).optional(),
  pieceStartXIn: z.number(),
  bars: z.array(
    z.object({
      id: z.string(),
      xIn: z.number(),
      yIn: z.number(),
      tubeOdIn: z.number(),
      tubeSurface: surfaceId,
      wheelOdIn: z.number(),
      wheelSurface: surfaceId,
      ratio: z.number(),
      passes: z.enum(["under", "over"]),
    }),
  ),
  driveSpeedFtPerSec: z.number(),
  rollerMotorId: z.string(),
  rollerOutput: z.number(),
  bumper: z.object({ depthIn: z.number(), bottomIn: z.number(), topIn: z.number() }),
  surfaces: z.array(
    z.object({
      id: surfaceId,
      label: z.string(),
      kind: z.enum(["tube", "wheel"]),
      mu: z.number(),
      stiffnessNPerM: z.number(),
      note: z.string(),
    }),
  ),
  // added later: older saved setups don't have these, so they get the defaults
  linkage: z
    .object({
      a: pt,
      b: pt,
      c: pt,
      d: pt,
      stowedDriverDeg: z.number(),
      barsFixed: z.array(z.string()).optional(),
      // older saves listed the bars ON the arm instead (converted in loadLabState)
      barsOnArm: z.array(z.string()).optional(),
    })
    .optional(),
  armDrive: z
    .object({
      motorId: z.string(),
      numMotors: z.number(),
      ratio: z.number(),
      statorLimitA: z.number(),
      efficiency: z.number(),
      plateMassLb: z.number(),
      barMassLb: z.number(),
      linkMassLb: z.number(),
    })
    .optional()
    .transform((v) => v ?? defaultArmDrive()),
  frameHeightIn: z.number().min(MIN_FRAME_HEIGHT_IN).max(MAX_FRAME_HEIGHT_IN).optional().transform((v) => v ?? DEFAULT_FRAME_HEIGHT_IN),
  bumpersMove: z.boolean().optional().transform((v) => v ?? false),
});

const STORAGE_KEY = "intake-lab-v1";

/** The built-in pieces as they used to be: unchanged ones become the shared list's piece. */
const OLD_PRESETS: OldPiece[] = [
  { id: "coral-2025", name: "Coral (2025)", diameterIn: 4.5, weightLb: 1.5, shape: "tube", stiffnessNPerM: 200000, carpetMu: 0.4, lengthIn: 11.875 },
  { id: "cargo-2022", name: "Cargo (2022)", diameterIn: 9.5, weightLb: 0.6, shape: "ball", stiffnessNPerM: 6000, carpetMu: 0.6 },
  { id: "football", name: "Football (practice piece)", diameterIn: 7.52, lengthIn: 11.42, weightLb: 1, shape: "ellipsoid", stiffnessNPerM: 20000, carpetMu: 0.7 },
];
/** the id an earlier version used for the football */
const OLD_FOOTBALL_ID = "preview-ball";

const unchanged = (p: OldPiece): boolean => {
  const stock = OLD_PRESETS.find((q) => q.id === p.id);
  // coral saved before tubes had a length counts as unchanged
  return !!stock && (["name", "diameterIn", "weightLb", "shape", "stiffnessNPerM", "carpetMu"] as const).every((k) => stock[k] === p[k]) && (p.lengthIn === undefined || p.lengthIn === stock.lengthIn);
};

const within = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** An old-style piece the user changed or made, as a shared-format piece with the same numbers. */
function convertPiece(p: OldPiece): GamePiece {
  const coral = p.id === "coral-2025";
  const d = within(p.diameterIn, 0.1, 40);
  const length = p.shape === "ball" ? d : within(Math.max(p.lengthIn ?? (coral ? 11.875 : d), p.shape === "ellipsoid" ? d : 0.1), 0.1, 40);
  return {
    id: OWN_PIECE_ID,
    name: p.name.slice(0, 80),
    kind: p.shape === "ellipsoid" ? "football" : p.shape === "tube" ? "tube" : "ball",
    lengthIn: length,
    widthIn: d,
    heightIn: d,
    holeIn: coral ? Math.min(4, d * 0.95) : 0,
    weightLb: within(p.weightLb, 0.02, 20),
    weightKnown: true,
    bends: false,
    stiffnessNPerM: within(p.stiffnessNPerM, 500, 400000),
    gripMu: p.id === "football" ? 0.9 : 1,
    carpetMu: within(p.carpetMu, 0, 3),
    squeezeIn: 0.5,
    note: "Your own numbers.",
  };
}

const oldLie = (piece: GamePiece, orientation: "sideways" | "end-on" | "standing"): string => {
  if (orientation === "standing") return rollerLie(piece, "standing").id;
  if (orientation === "end-on") return rollerLie(piece, piece.kind === "football" ? "nose" : "end").id;
  return rollerLie(piece, "across").id;
};

function pieceFields(raw: z.infer<typeof labSchema>): Pick<LabState, "piece" | "lie" | "myPieces"> {
  if (raw.piece) return { piece: raw.piece, lie: rollerLie(raw.piece, raw.lie).id, myPieces: raw.myPieces ?? [] };
  const old = raw.pieces ?? [];
  const id = raw.pieceId === OLD_FOOTBALL_ID ? "football" : raw.pieceId;
  const chosen = old.find((p) => p.id === id) ?? (id && findPiece(id) ? undefined : old[0]);
  const piece = chosen && !unchanged(chosen) ? convertPiece(chosen) : { ...(findPiece(chosen?.id ?? id ?? "") ?? findPiece("coral-2025")!) };
  return { piece, lie: oldLie(piece, raw.orientation ?? "sideways"), myPieces: old.filter((p) => !unchanged(p)).map(convertPiece) };
}

export function loadLabState(): LabState {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return defaultLabState();
  try {
    const parsed = labSchema.safeParse(JSON.parse(raw));
    if (parsed.success) {
      const raw = parsed.data;
      // Linkage: older saves listed the bars ON the arm, so bars added later were left behind. Now every bar rides the arm
      // unless it's fixed to the robot; a bar counts as fixed only if it wasn't on the arm AND sits inside the frame (x <= 0).
      const savedLinkage = raw.linkage;
      const { barsOnArm, barsFixed, ...joints } = savedLinkage ?? { ...defaultLinkage(), barsOnArm: undefined };
      const linkage: IntakeLinkage = savedLinkage
        ? {
            ...joints,
            barsFixed: barsFixed ?? raw.bars.filter((b) => !(barsOnArm ?? []).includes(b.id) && b.xIn <= 0).map((b) => b.id),
          }
        : defaultLinkage();
      const { pieces: _oldPieces, pieceId: _oldId, orientation: _oldWay, piece: _piece, lie: _lie, myPieces: _mine, ...rest } = raw;
      // surfaces added after this setup was saved (e.g. WCP Star Flex) get their default numbers
      const missing = ROLLER_SURFACES.filter((d) => !raw.surfaces.some((s) => s.id === d.id)).map((d) => ({ ...d }));
      return { ...rest, ...pieceFields(raw), linkage, surfaces: [...raw.surfaces, ...missing] };
    }
    console.warn("Intake Lab: saved setup didn't match the current format, starting fresh", parsed.error);
  } catch (err) {
    console.warn("Intake Lab: couldn't read saved setup, starting fresh", err);
  }
  return defaultLabState();
}

export function saveLabState(state: LabState): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

/** How far the robot is raised above the height the layout was drawn at. */
export const liftIn = (state: Pick<LabState, "frameHeightIn">): number => state.frameHeightIn - DEFAULT_FRAME_HEIGHT_IN;

const round4 = (v: number) => Math.round(v * 10000) / 10000;
const raise = (p: { x: number; y: number }, by: number) => ({ x: p.x, y: round4(p.y + by) });

/**
 * The one place the frame height is applied: heights as they are on the real robot, for the simulator, the picture,
 * the number boxes and dragging. Edits are written back with the lift taken off again.
 */
export function liftedLab(state: LabState): LabState {
  const up = liftIn(state);
  if (up === 0) return state;
  const l = state.linkage;
  return {
    ...state,
    bars: state.bars.map((b) => ({ ...b, yIn: round4(b.yIn + up) })),
    linkage: { ...l, a: raise(l.a, up), b: raise(l.b, up), c: raise(l.c, up), d: raise(l.d, up) },
    bumper: state.bumpersMove ? { ...state.bumper, bottomIn: round4(state.bumper.bottomIn + up), topIn: round4(state.bumper.topIn + up) } : state.bumper,
  };
}

/** A change made in true heights, turned back into what is stored. */
export function storedBar(state: LabState, patch: Partial<IntakeBar>): Partial<IntakeBar> {
  return patch.yIn === undefined ? patch : { ...patch, yIn: round4(patch.yIn - liftIn(state)) };
}

export function storedLinkage(state: LabState, patch: Partial<IntakeLinkage>): Partial<IntakeLinkage> {
  const out = { ...patch };
  for (const key of ["a", "b", "c", "d"] as const) {
    const p = patch[key];
    if (p) out[key] = raise(p, -liftIn(state));
  }
  return out;
}

export function storedBumper(state: LabState, shown: LabState["bumper"]): LabState["bumper"] {
  const up = state.bumpersMove ? liftIn(state) : 0;
  return { depthIn: shown.depthIn, bottomIn: round4(shown.bottomIn - up), topIn: round4(shown.topIn - up) };
}

/** Highest point of the rollers, arm joints and bumper above the carpet, with the intake down and folded up. Plates are not modelled. */
export function intakeHeights(view: LabState, arm: ArmAnalysis): { downIn: number; foldedIn: number | null } {
  const top = (b: IntakeBar, y: number) => y + barContact(b, view.surfaces).radiusIn;
  const base = [view.bumper.topIn, view.frameHeightIn];
  const downIn = Math.max(...base, ...view.bars.map((b) => top(b, b.yIn)), view.linkage.c.y, view.linkage.d.y, view.linkage.a.y, view.linkage.b.y);
  const stowed = arm.feasible ? arm.samples[0]?.pose : undefined;
  if (!stowed?.feasible) return { downIn, foldedIn: null };
  const moved = view.bars.map((b) => top(b, stowed.bars.find((m) => m.id === b.id)?.y ?? b.yIn));
  return { downIn, foldedIn: Math.max(...base, ...moved, stowed.c.y, stowed.d.y, view.linkage.a.y, view.linkage.b.y) };
}

/** Pass the lifted state (see liftedLab). */
export function toConfig(state: LabState): IntakeLabConfig {
  return {
    piece: state.piece,
    lie: state.lie,
    pieceStartXIn: state.pieceStartXIn,
    bars: state.bars,
    driveSpeedFtPerSec: state.driveSpeedFtPerSec,
    rollerMotorId: state.rollerMotorId,
    rollerOutput: state.rollerOutput,
    bumper: state.bumper,
    surfaces: state.surfaces,
  };
}

/** Next unused bar name: B1, B2, ... */
export function nextBarId(bars: IntakeBar[]): string {
  for (let n = 1; ; n++) {
    const id = `B${n}`;
    if (!bars.some((b) => b.id === id)) return id;
  }
}

export const N_TO_LBF = 0.224809;
/** N/m -> lb per inch of squish */
export const NPM_TO_LB_PER_IN = 0.224809 * 0.0254;
