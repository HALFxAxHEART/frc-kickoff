/**
 * The one list of game pieces that every lab uses. Sizes and weights come from the official game manuals unless `weightKnown` is false.
 * Stiffness, grip, carpet friction and squeeze are ESTIMATES: nobody publishes them, so measure yours.
 */
import { z } from "zod";
import type { Vec } from "./ellipse";
import { boxOutline, type Outline } from "./outline";

export const PIECE_KINDS = ["ball", "football", "tube", "disc", "box", "cone"] as const;
export type PieceKind = (typeof PIECE_KINDS)[number];
export const PIECE_KIND_LABEL: Record<PieceKind, string> = { ball: "Ball", football: "Football", tube: "Pipe", disc: "Disc or ring", box: "Box or cube", cone: "Cone" };

const inch = (max: number) => z.number().min(0.1).max(max);
export const gamePieceSchema = z.object({
  id: z.string().max(40),
  name: z.string().max(80),
  kind: z.enum(PIECE_KINDS),
  /** Ball: diameter. Football, pipe: length. Disc: outside diameter. Box: length. Cone: height. */
  lengthIn: inch(40),
  /** Ball: diameter. Football, pipe: diameter. Disc: outside diameter. Box: width. Cone: base width. */
  widthIn: inch(40),
  /** Disc: thickness. Box: height. Cone: width at the tip. Others: diameter. */
  heightIn: inch(40),
  /** Disc and pipe: hole diameter, 0 = none. */
  holeIn: z.number().min(0).max(40),
  weightLb: z.number().min(0.02).max(20),
  weightKnown: z.boolean(),
  /** A soft ring that can follow a curved path. */
  bends: z.boolean(),
  stiffnessNPerM: z.number().min(500).max(400000),
  gripMu: z.number().min(0.05).max(3),
  carpetMu: z.number().min(0).max(3),
  /** How far rollers normally press into it. */
  squeezeIn: z.number().min(0).max(4),
  note: z.string().max(300),
});
export type GamePiece = z.infer<typeof gamePieceSchema>;

type Feel = Pick<GamePiece, "stiffnessNPerM" | "gripMu" | "carpetMu" | "squeezeIn">;
const FEEL = {
  foam: { stiffnessNPerM: 6000, gripMu: 1, carpetMu: 0.6, squeezeIn: 0.75 },
  thinFoam: { stiffnessNPerM: 6000, gripMu: 1, carpetMu: 0.6, squeezeIn: 0.35 },
  inflated: { stiffnessNPerM: 6000, gripMu: 1, carpetMu: 0.6, squeezeIn: 1 },
  leather: { stiffnessNPerM: 20000, gripMu: 0.9, carpetMu: 0.7, squeezeIn: 0.5 },
  hard: { stiffnessNPerM: 200000, gripMu: 1, carpetMu: 0.4, squeezeIn: 0.5 },
  crate: { stiffnessNPerM: 30000, gripMu: 0.8, carpetMu: 0.4, squeezeIn: 0.5 },
  rubber: { stiffnessNPerM: 10000, gripMu: 1.1, carpetMu: 0.8, squeezeIn: 0.5 },
} satisfies Record<string, Feel>;

const make = (id: string, name: string, kind: PieceKind, [lengthIn, widthIn, heightIn]: [number, number, number], weightLb: number, feel: Feel, note: string, extra: Partial<GamePiece> = {}): GamePiece => ({
  id, name, kind, lengthIn, widthIn, heightIn, holeIn: 0, weightLb, weightKnown: true, bends: false, ...feel, note, ...extra,
});
const ball = (id: string, name: string, dia: number, weightLb: number, feel: Feel, note: string, extra: Partial<GamePiece> = {}) => make(id, name, "ball", [dia, dia, dia], weightLb, feel, note, extra);
const guess = { weightKnown: false };

export const GAME_PIECES: GamePiece[] = [
  ball("fuel-2026", "2026 Fuel (foam ball)", 5.91, 0.474, FEEL.foam, "2026 manual 5.10.1: 5.91 in, 0.448 to 0.500 lb."),
  make("coral-2025", "2025 Coral (pipe)", "tube", [11.875, 4.5, 4.5], 1.45, FEEL.hard, "2025 manual 5.7.1: 11 7/8 in long, 4 1/2 in outside, 1.1 to 1.8 lb.", { holeIn: 4 }),
  ball("algae-2025", "2025 Algae (big ball)", 16.25, 1.5, FEEL.inflated, "2025 manual 5.7.2: 16.25 in. Weight is our guess.", guess),
  make("note-2024", "2024 Note (foam ring)", "disc", [14, 14, 2], 0.52, FEEL.thinFoam, "2024 manual 5.7: 14 in outside, 10 in hole, 2 in thick, 8.3 oz.", { holeIn: 10, bends: true }),
  make("cone-2023", "2023 Cone", "cone", [12.81, 8.375, 2.5], 1.44, FEEL.rubber, "AndyMark: 12 13/16 in tall, 8 3/8 in square base, 1 lb 7 oz. Tip width is approximate."),
  make("cube-2023", "2023 Cube (inflated)", "box", [9.5, 9.5, 9.5], 0.156, { ...FEEL.inflated, stiffnessNPerM: 2500 }, "2023 manual 5.8.2: 9.5 in, 2.5 oz, rounded corners."),
  ball("cargo-2022", "2022 Cargo (tennis-style ball)", 9.5, 0.594, FEEL.inflated, "2022 manual 5.7: 9.5 in, 9.5 oz."),
  ball("powercell-2020", "2020 Power Cell (foam ball)", 7, 0.31, FEEL.foam, "2020 manual 3.6: 7 in. Weight is unverified.", guess),
  make("hatch-2019", "2019 Hatch Panel (thin disc)", "disc", [19, 19, 0.1875], 2, { ...FEEL.hard, squeezeIn: 0.05 }, "2019 manual 4: 19 in, 6 in hole, 3/16 in thick. Weight is our guess.", { ...guess, holeIn: 6 }),
  ball("cargo-2019", "2019 Cargo (playground ball)", 13, 1.2, FEEL.inflated, "2019 manual 4: 13 in. Weight is our guess.", guess),
  make("cube-2018", "2018 Power Cube (crate)", "box", [13, 13, 11], 3.25, FEEL.crate, "2018 manual: 13 x 13 x 11 in, about 3 1/4 lb."),
  make("gear-2017", "2017 Gear", "disc", [11, 11, 2], 1, FEEL.hard, "2017 manual 3.12.2: 11 in, 2 in thick. Drawn round, without teeth. Weight is our guess.", guess),
  ball("fuel-2017", "2017 Fuel (plastic ball)", 5, 0.1625, { ...FEEL.hard, stiffnessNPerM: 40000 }, "2017 manual 3.12.1: 5 in, 2.6 oz."),
  ball("boulder-2016", "2016 Boulder (foam ball)", 10, 0.65, FEEL.foam, "2016 manual 2.3: 10 in. Weight is our guess.", guess),
  ball("ball-2014", "2014 Exercise ball", 24, 2.5, { ...FEEL.inflated, stiffnessNPerM: 2500 }, "2014 manual 2.2.9: about 2 ft. Weight is our guess.", guess),
  make("disc-2013", "2013 Flying disc", "disc", [11, 11, 1.4], 0.397, { ...FEEL.hard, stiffnessNPerM: 30000, squeezeIn: 0.25 }, "2013 manual 2.2.10: 11 in, 1.4 in tall, 180 g."),
  make("football", "Football (practice piece)", "football", [11.42, 7.52, 7.52], 1, FEEL.leather, "11.42 x 7.52 in, 1 lb."),
  make("amfootball", "American football", "football", [11, 6.64, 6.64], 0.9, FEEL.leather, "280 mm long, 530 mm around, 410 g (Alam et al. 2011)."),
  ball("basketball", "Basketball", 9.4, 1.37, { ...FEEL.inflated, stiffnessNPerM: 15000 }, "A size 7 ball, from memory. Foam ones are much lighter.", guess),
];

export const DEFAULT_PIECE: GamePiece = GAME_PIECES.find((p) => p.id === "football")!;
export const OWN_PIECE_ID = "own";
export const findPiece = (id: string): GamePiece | undefined => GAME_PIECES.find((p) => p.id === id);

/** Keeps the three sizes consistent after an edit, and marks the piece as the user's own. */
export function editPiece(p: GamePiece, patch: Partial<GamePiece>): GamePiece {
  const n: GamePiece = { ...p, ...patch, id: OWN_PIECE_ID, name: p.id === OWN_PIECE_ID ? (patch.name ?? p.name) : "My own piece", note: "Your own numbers.", weightKnown: true };
  if (n.kind === "ball") n.widthIn = n.heightIn = n.lengthIn = patch.lengthIn ?? patch.widthIn ?? n.lengthIn;
  if (n.kind === "disc") n.widthIn = n.lengthIn = patch.lengthIn ?? patch.widthIn ?? n.lengthIn;
  if (n.kind === "tube") n.heightIn = n.widthIn;
  if (n.kind === "football") {
    n.heightIn = n.widthIn;
    if (n.lengthIn < n.widthIn) patch.widthIn !== undefined ? (n.lengthIn = n.widthIn) : (n.widthIn = n.heightIn = n.lengthIn);
  }
  if (n.kind === "cone") n.heightIn = Math.min(n.heightIn, n.widthIn);
  n.holeIn = n.kind === "disc" || n.kind === "tube" ? Math.min(n.holeIn, n.widthIn * 0.95) : 0;
  n.bends = n.kind === "disc" && n.bends;
  return n;
}

/** One way a piece can lie or be held. `side` is the view from the robot's side (x = travel, y = up), `top` from above (x = travel, y = across). */
export interface PieceLie {
  id: string;
  label: string;
  side: Outline;
  top: Outline;
  /** Is the side view / top view a full circle? Then its turn angle means nothing. */
  roundSide: boolean;
  roundTop: boolean;
}

const oval = (a: number, b: number): Outline => ({ kind: "ellipse", a, b });

/** Cone lying or standing: `tip` points along +x, or up. Built round its middle height. */
function coneOutline(p: GamePiece, tip: "x" | "up"): Outline {
  const h = p.lengthIn / 2;
  const r = Math.min(0.4, p.heightIn / 3);
  const base = p.widthIn / 2 - r;
  const top = p.heightIn / 2 - r;
  const pts: Vec[] = [{ x: -h + r, y: -base }, { x: h - r, y: -top }, { x: h - r, y: top }, { x: -h + r, y: base }];
  return { kind: "poly", corner: r, pts: tip === "x" ? pts : pts.map((q) => ({ x: -q.y, y: q.x })) };
}

/** Every pose worth testing, most likely one first. */
export function pieceLies(p: GamePiece): PieceLie[] {
  const L = p.lengthIn / 2;
  const W = p.widthIn / 2;
  const H = p.heightIn / 2;
  const pose = (id: string, label: string, side: Outline, top: Outline, roundSide = false, roundTop = false): PieceLie => ({ id, label, side, top, roundSide, roundTop });
  switch (p.kind) {
    case "ball":
      return [pose("ball", "Any way (round)", oval(L, L), oval(L, L), true, true)];
    case "football":
      return [pose("across", "Lying side-on", oval(W, W), oval(W, L), true), pose("nose", "Nose first", oval(L, W), oval(L, W))];
    case "tube": {
      const c = 0.1;
      return [
        pose("across", "Lying side-on", oval(W, W), boxOutline(W, L, c), true),
        pose("end", "End first", boxOutline(L, W, c), boxOutline(L, W, c)),
        pose("standing", "Standing up", boxOutline(W, L, c), oval(W, W), false, true),
      ];
    }
    case "disc": {
      const c = p.bends ? H * 0.95 : Math.min(H * 0.5, 0.2);
      return [
        pose("flat", "Lying flat", boxOutline(L, H, c), oval(L, L), false, true),
        pose("rolling", "On edge, rolling in", oval(L, L), boxOutline(L, H, c), true),
        pose("edge", "On edge, face first", boxOutline(H, L, c), boxOutline(H, L, c)),
      ];
    }
    case "box": {
      const c = p.stiffnessNPerM < 5000 ? Math.min(L, W, H) * 0.35 : 0.4;
      const flat = pose("flat", "Sitting flat", boxOutline(L, H, c), boxOutline(L, W, c));
      const out = [flat];
      if (Math.abs(L - W) > 0.05) out.push(pose("cross", "Turned a quarter", boxOutline(W, H, c), boxOutline(W, L, c)));
      if (Math.abs(L - H) > 0.05) out.push(pose("end", "Standing on its end", boxOutline(H, L, c), boxOutline(H, W, c)));
      return out;
    }
    case "cone":
      return [
        pose("standing", "Standing up", coneOutline(p, "up"), boxOutline(W, W, 0.4)),
        pose("tip", "Lying, tip first", coneOutline(p, "x"), coneOutline(p, "x")),
        pose("base", "Lying, base first", mirrorX(coneOutline(p, "x")), mirrorX(coneOutline(p, "x"))),
        pose("across", "Lying side-on", boxOutline(W, W, 0.4), coneOutline(p, "up")),
      ];
  }
}

function mirrorX(o: Outline): Outline {
  return o.kind === "ellipse" ? o : { ...o, pts: o.pts.map((q) => ({ x: -q.x, y: q.y })).reverse() };
}

export const lieOf = (p: GamePiece, id: string): PieceLie => {
  const all = pieceLies(p);
  return all.find((q) => q.id === id) ?? all[0]!;
};
