import { z } from "zod";
import { count, desc, eq, notInArray } from "drizzle-orm";
import { router, publicProcedure } from "../trpc";
import { db, schema } from "@frckickoff/db";
import { PRIVATE_SETUP_TOOLS, SETUP_TOOLS, isPrivateSetupTool, setupCapMessage, setupDataSchema, setupNameSchema, type SetupTool } from "@frckickoff/shared";
import { NotFoundError, ValidationError } from "../../lib/errors";
import { hasPreview, requirePreview } from "../../preview/gate";
import type { Context } from "../context";

const id = z.string().uuid();
const toolSchema = z.enum(SETUP_TOOLS);

async function assertRoomForSetup(tool: SetupTool): Promise<void> {
  const [row] = await db.select({ n: count() }).from(schema.simSetups).where(eq(schema.simSetups.tool, tool));
  const message = setupCapMessage(row?.n ?? 0);
  if (message) throw new ValidationError(message);
}

async function assertConceptExists(conceptId: string | null | undefined): Promise<void> {
  if (!conceptId) return;
  const [c] = await db.select({ id: schema.concepts.id }).from(schema.concepts).where(eq(schema.concepts.id, conceptId));
  if (!c) throw new NotFoundError("Concept");
}

/** A private setup looks like it does not exist to anyone without the preview code. */
function assertVisible(ctx: Context, tool: string): void {
  if (isPrivateSetupTool(tool) && !hasPreview(ctx)) throw new NotFoundError("Setup");
}

export const simSetupsRouter = router({
  /** Concept names for the optional "belongs to concept" link. */
  concepts: publicProcedure.query(async () => {
    return db.select({ id: schema.concepts.id, name: schema.concepts.name }).from(schema.concepts).orderBy(schema.concepts.name);
  }),

  list: publicProcedure.input(z.object({ tool: toolSchema.optional() })).query(async ({ ctx, input }) => {
    if (input.tool && isPrivateSetupTool(input.tool)) requirePreview(ctx);
    const q = db.select().from(schema.simSetups);
    const filter = input.tool
      ? eq(schema.simSetups.tool, input.tool)
      : hasPreview(ctx)
        ? undefined
        : notInArray(schema.simSetups.tool, [...PRIVATE_SETUP_TOOLS]);
    const rows = await q.where(filter).orderBy(desc(schema.simSetups.updatedAt));
    return rows;
  }),

  get: publicProcedure.input(z.object({ id })).query(async ({ ctx, input }) => {
    const [row] = await db.select().from(schema.simSetups).where(eq(schema.simSetups.id, input.id));
    if (!row) throw new NotFoundError("Setup");
    assertVisible(ctx, row.tool);
    return row;
  }),

  create: publicProcedure
    .input(z.object({ name: setupNameSchema, data: setupDataSchema, conceptId: id.nullable().optional() }))
    .mutation(async ({ ctx, input }) => {
      if (isPrivateSetupTool(input.data.tool)) requirePreview(ctx);
      await assertConceptExists(input.conceptId);
      await assertRoomForSetup(input.data.tool);
      const [row] = await db
        .insert(schema.simSetups)
        .values({ tool: input.data.tool, name: input.name, data: input.data, conceptId: input.conceptId ?? null })
        .returning();
      return row;
    }),

  update: publicProcedure
    .input(z.object({ id, name: setupNameSchema.optional(), data: setupDataSchema.optional(), conceptId: id.nullable().optional() }))
    .mutation(async ({ ctx, input }) => {
      const [existing] = await db.select({ tool: schema.simSetups.tool }).from(schema.simSetups).where(eq(schema.simSetups.id, input.id));
      if (!existing) throw new NotFoundError("Setup");
      assertVisible(ctx, existing.tool);
      if (input.data && input.data.tool !== existing.tool) throw new ValidationError(`Setup is a ${existing.tool} setup, not ${input.data.tool}`);
      await assertConceptExists(input.conceptId);
      const [row] = await db
        .update(schema.simSetups)
        .set({
          updatedAt: new Date(),
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.data !== undefined ? { data: input.data } : {}),
          ...(input.conceptId !== undefined ? { conceptId: input.conceptId } : {}),
        })
        .where(eq(schema.simSetups.id, input.id))
        .returning();
      return row;
    }),

  duplicate: publicProcedure.input(z.object({ id })).mutation(async ({ ctx, input }) => {
    const [src] = await db.select().from(schema.simSetups).where(eq(schema.simSetups.id, input.id));
    if (!src) throw new NotFoundError("Setup");
    assertVisible(ctx, src.tool);
    await assertRoomForSetup(src.tool);
    const name = `${src.name} (copy)`.slice(0, 80);
    const [row] = await db.insert(schema.simSetups).values({ tool: src.tool, name, data: src.data, conceptId: src.conceptId }).returning();
    return row;
  }),

  delete: publicProcedure.input(z.object({ id })).mutation(async ({ ctx, input }) => {
    const [row] = await db.select({ tool: schema.simSetups.tool }).from(schema.simSetups).where(eq(schema.simSetups.id, input.id));
    // same answer whether the id is unknown or private: nothing is said and nothing is deleted
    if (!row || (isPrivateSetupTool(row.tool) && !hasPreview(ctx))) return { ok: true };
    await db.delete(schema.simSetups).where(eq(schema.simSetups.id, input.id));
    return { ok: true };
  }),
});
