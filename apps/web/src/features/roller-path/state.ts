import { z } from "zod";
import { DRIVE_KINDS, gamePieceSchema, MAX_ROLLERS, MOTOR_SPECS, type PathDesign } from "@frckickoff/shared";

const num = (min: number, max: number) => z.number().min(min).max(max);
const point = z.object({ x: num(-60, 60), y: num(-10, 90) });

export const pathSchema: z.ZodType<PathDesign> = z.object({
  piece: z.object({
    id: z.string().max(40),
    name: z.string().max(80),
    lengthIn: num(0.1, 40),
    thickIn: num(0.1, 40),
    shape: z.enum(["round", "box", "ellipse", "flex"]),
    minRadiusIn: num(0, 60),
    squeezeIn: num(0, 4),
    // shapes and the shared piece came later: older saves have neither
    outline: z.array(z.object({ x: num(-30, 30), y: num(-30, 30) })).max(80).optional(),
    game: gamePieceSchema.optional(),
    lie: z.string().max(20).optional(),
  }),
  trunk: z.array(point).min(2).max(20),
  shooter: z.array(point).min(1).max(20),
  amp: z.array(point).max(20),
  backUpIn: num(0, 30),
  rollers: z.array(z.object({ id: z.string().regex(/^r\d+$/), x: num(-60, 60), y: num(-10, 90), r: num(0.25, 6), motorId: z.string().max(10).nullable() })).max(MAX_ROLLERS),
  motors: z.array(z.object({ id: z.string().max(10), name: z.string().max(30), motor: z.string().refine((id) => MOTOR_SPECS.some((m) => m.id === id)), ratio: num(0.2, 100) })).max(12),
  mode: z.enum(["both", "left", "right"]),
  rollerDiaIn: num(0.75, 8),
  robot: z.object({
    frameLengthIn: num(10, 48),
    railBottomIn: num(-60, 20),
    frontRailCut: z.boolean(),
    bumperBottomIn: num(-60, 20),
    bumperTopIn: num(-60, 30),
    bumperDepthIn: num(0, 8),
    frameHeightIn: num(2, 90),
    maxHeightIn: num(5, 90),
  }),
  slip: num(0, 0.8),
  belt: z.object({
    kind: z.enum(DRIVE_KINDS.map((k) => k.id) as [(typeof DRIVE_KINDS)[number]["id"], ...(typeof DRIVE_KINDS)[number]["id"][]]),
    teeth: z.number().int().min(8).max(72),
    insidePlates: z.boolean(),
  }),
});
