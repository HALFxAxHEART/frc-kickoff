import { z } from "zod";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { router, publicProcedure } from "../trpc/trpc";
import { db, schema } from "@frckickoff/db";
import { BUTTONS, DESIGN_REVIEW_ITEM_IDS, type StrategyItemData, type StrategyKind } from "@frckickoff/shared";
import { NotFoundError, ValidationError } from "../lib/errors";
import { TRPCError } from "@trpc/server";
import { deletePhotoFiles } from "./photos";
import { checkTeamCode } from "./auth";

const shortText = z.string().trim().max(200);
const longText = z.string().max(4000);
const workspaceName = z.string().trim().min(1).max(60);
const firstName = z.string().trim().max(40);
const isoDate = z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]);
const subteam = z.enum(["design", "strategy", "drive", "software"]);
const int = (min: number, max: number) => z.number().int().min(min).max(max).nullable();

const [firstButton, ...otherButtons] = BUTTONS.map((b) => b.id);
if (!firstButton) throw new Error("BUTTONS is empty");
const buttonId = z.enum([firstButton, ...otherButtons]);

const robotAbility = z.object({
  name: shortText,
  reliabilityPct: z.number().min(0).max(100),
  cycles: z.record(z.string().max(60), z.object({ auto: z.number().min(0).max(500), teleopMode: z.enum(["pieces", "cycle"]), teleop: z.number().min(0).max(5000) })),
  autoActions: z.array(z.string().max(60)).max(20),
  endgame: z.string().max(60),
});

/** An http(s) link only: never javascript: or data: URLs, since the link is shown to other people as clickable. */
const httpUrl = z
  .string()
  .trim()
  .max(500)
  .refine((v) => v === "" || /^https?:\/\/[^\s]+$/i.test(v), "Links must start with http:// or https://");

const itemData = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("spec"),
    requirement: longText,
    priority: z.enum(["must", "should", "could"]),
    target: z.number().min(-1e9).max(1e9).nullable(),
    unit: shortText.max(30),
    test: longText,
    status: z.enum(["notStarted", "prototyped", "proven"]),
    owner: firstName,
  }),
  z.object({ kind: z.literal("canDevice"), device: shortText, type: shortText, canId: int(0, 255), pdhChannel: int(0, 255), breaker: int(0, 500), subsystem: shortText }),
  z.object({ kind: z.literal("binding"), controller: z.enum(["driver", "operator"]), button: buttonId, action: shortText }),
  z.object({
    kind: z.literal("auto"),
    name: shortText,
    steps: longText,
    expectedPoints: z.number().min(0).max(9999).nullable(),
    runs: z.array(z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), result: z.enum(["pass", "fail"]), note: shortText })).max(500),
  }),
  z.object({
    kind: z.literal("softwareSub"),
    subsystem: shortText,
    done: z.array(z.enum(["manual", "limits", "tuned", "automated", "driverTested"])).max(5),
    owner: firstName,
    note: longText,
  }),
  z.object({
    kind: z.literal("prototype"),
    mechanism: shortText,
    question: longText,
    testNumbers: longText,
    verdict: z.enum(["untested", "works", "needsChange", "deadEnd"]),
    learned: longText,
    photos: z.array(z.string().uuid()).max(8),
  }),
  z.object({
    kind: z.literal("review"),
    subsystem: shortText,
    checked: z.array(z.string().max(40)).max(100),
    signoff: firstName,
    signoffDate: isoDate,
  }),
  z.object({
    kind: z.literal("update"),
    number: shortText.max(30),
    date: isoDate,
    link: httpUrl,
    summary: longText,
    affects: z.array(subteam).max(4),
    readBy: z.array(subteam).max(4),
  }),
  z.object({
    kind: z.literal("fieldPath"),
    name: shortText,
    points: z.array(z.object({ x: z.number().min(-100).max(2000), y: z.number().min(-100).max(2000) })).max(200),
    topSpeedFps: z.number().min(0).max(50),
    accelFps2: z.number().min(0).max(200),
    stopAtPoints: z.boolean(),
  }),
  z.object({ kind: z.literal("alliance"), name: shortText, robots: z.array(robotAbility).length(3) }),
]) satisfies z.ZodType<StrategyItemData>;

/** Pass the transaction (`tx`) when called inside one, so it uses the same connection. */
/** Throws FORBIDDEN / TOO_MANY_REQUESTS unless the request carries the right team code (or none is configured). */
export function requireTeamCode(ctx: { ip: string; teamCode?: string | null }): void {
  const denied = checkTeamCode(ctx.teamCode ?? null, ctx.ip);
  if (denied) throw new TRPCError({ code: denied.status === 429 ? "TOO_MANY_REQUESTS" : "FORBIDDEN", message: denied.message });
}

async function nextSort(workspace: string, executor: Pick<typeof db, "select"> = db): Promise<number> {
  const [row] = await executor
    .select({ max: sql<number | null>`max(${schema.strategyItems.sort})` })
    .from(schema.strategyItems)
    .where(eq(schema.strategyItems.workspace, workspace));
  return (row?.max ?? -1) + 1;
}

export const strategyRouter = router({
  workspaces: publicProcedure.query(async () => {
    const [a, b] = await Promise.all([
      db.selectDistinct({ workspace: schema.strategyItems.workspace }).from(schema.strategyItems),
      db.selectDistinct({ workspace: schema.kickoffItems.workspace }).from(schema.kickoffItems),
    ]);
    return [...new Set([...a, ...b].map((r) => r.workspace))].sort();
  }),

  items: publicProcedure
    .input(z.object({ workspace: workspaceName, kinds: z.array(z.string().max(30)).max(12).optional() }))
    .query(async ({ input }) => {
      const where = input.kinds?.length
        ? and(eq(schema.strategyItems.workspace, input.workspace), inArray(schema.strategyItems.kind, input.kinds as StrategyKind[]))
        : eq(schema.strategyItems.workspace, input.workspace);
      return db.select().from(schema.strategyItems).where(where).orderBy(asc(schema.strategyItems.sort), asc(schema.strategyItems.createdAt));
    }),

  create: publicProcedure.input(z.object({ workspace: workspaceName, data: itemData })).mutation(async ({ input }) => {
    // Photos only arrive through the upload endpoint, so a new prototype card always starts with none.
    const data = input.data.kind === "prototype" ? { ...input.data, photos: [] } : input.data;
    const [row] = await db
      .insert(schema.strategyItems)
      .values({ workspace: input.workspace, kind: data.kind, sort: await nextSort(input.workspace), data })
      .returning();
    return row;
  }),

  update: publicProcedure.input(z.object({ id: z.string().uuid(), data: itemData })).mutation(async ({ input }) => {
    return db.transaction(async (tx) => {
      const [existing] = await tx.select().from(schema.strategyItems).where(eq(schema.strategyItems.id, input.id)).for("update");
      if (!existing) throw new NotFoundError("Item");
      if (existing.kind !== input.data.kind) throw new ValidationError(`Item is a ${existing.kind}, not a ${input.data.kind}`);
      // The photo list belongs to the upload and remove-photo calls; an edit never changes it.
      const data = input.data.kind === "prototype" && existing.data.kind === "prototype" ? { ...input.data, photos: existing.data.photos } : input.data;
      if (data.kind === "review") {
        const unknown = data.checked.filter((id) => !DESIGN_REVIEW_ITEM_IDS.includes(id));
        if (unknown.length) throw new ValidationError(`Unknown checklist item: ${unknown.join(", ")}`);
      }
      const [row] = await tx.update(schema.strategyItems).set({ data, updatedAt: new Date() }).where(eq(schema.strategyItems.id, input.id)).returning();
      return row;
    });
  }),

  delete: publicProcedure.input(z.object({ id: z.string().uuid() })).mutation(async ({ input, ctx }) => {
    // Deleting a card that has photos deletes the photos too, so it needs the same team code as removing one.
    const [found] = await db.select({ data: schema.strategyItems.data }).from(schema.strategyItems).where(eq(schema.strategyItems.id, input.id));
    if (found?.data.kind === "prototype" && found.data.photos.length > 0) requireTeamCode(ctx);
    const [row] = await db.delete(schema.strategyItems).where(eq(schema.strategyItems.id, input.id)).returning();
    if (row?.data.kind === "prototype") await deletePhotoFiles(row.data.photos);
    return { ok: true };
  }),

  removePhoto: publicProcedure.input(z.object({ itemId: z.string().uuid(), photoId: z.string().uuid() })).mutation(async ({ input, ctx }) => {
    requireTeamCode(ctx);
    await db.transaction(async (tx) => {
      const [row] = await tx.select().from(schema.strategyItems).where(eq(schema.strategyItems.id, input.itemId)).for("update");
      if (!row || row.data.kind !== "prototype") throw new NotFoundError("Prototype");
      const data = { ...row.data, photos: row.data.photos.filter((p) => p !== input.photoId) };
      await tx.update(schema.strategyItems).set({ data, updatedAt: new Date() }).where(eq(schema.strategyItems.id, input.itemId));
    });
    await deletePhotoFiles([input.photoId]);
    return { ok: true };
  }),

  /** Copies the Kickoff Weekend board's "Robot Will Do" items (not the cut ones) into this workspace's spec list. Items already imported are skipped. */
  importWillDo: publicProcedure.input(z.object({ workspace: workspaceName })).mutation(async ({ input }) => {
    return db.transaction(async (tx) => {
      const will = await tx
        .select()
        .from(schema.kickoffItems)
        .where(and(eq(schema.kickoffItems.workspace, input.workspace), eq(schema.kickoffItems.kind, "willDo")))
        .orderBy(asc(schema.kickoffItems.sort));
      const have = await tx
        .select()
        .from(schema.strategyItems)
        .where(and(eq(schema.strategyItems.workspace, input.workspace), eq(schema.strategyItems.kind, "spec")));
      const seen = new Set(have.map((h) => (h.data.kind === "spec" ? h.data.requirement.trim().toLowerCase() : "")));
      let sort = (await nextSort(input.workspace, tx)) - 1;
      const rows: (typeof schema.strategyItems.$inferInsert)[] = [];
      for (const w of will) {
        if (w.data.kind !== "willDo" || w.data.status === "cut") continue;
        const text = w.data.requirement.trim();
        if (!text || seen.has(text.toLowerCase())) continue;
        seen.add(text.toLowerCase());
        rows.push({
          workspace: input.workspace,
          kind: "spec",
          sort: ++sort,
          data: {
            kind: "spec",
            requirement: text.slice(0, 4000),
            priority: "must",
            target: null,
            unit: "",
            test: "",
            // "met" on the weekend board means the robot already does it, so it starts as proven.
            status: w.data.status === "met" ? "proven" : "notStarted",
            owner: "",
          },
        });
      }
      if (rows.length) await tx.insert(schema.strategyItems).values(rows);
      return { imported: rows.length, skipped: will.filter((w) => w.data.kind === "willDo" && w.data.status !== "cut").length - rows.length };
    });
  }),
});
