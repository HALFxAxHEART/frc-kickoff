import { z } from "zod";
import { count, desc, eq, inArray } from "drizzle-orm";
import { router, publicProcedure } from "../trpc";
import { db, schema } from "@frckickoff/db";
import { SETUP_TOOLS, isSetupTool, setupCapMessage, setupDataSchema, setupNameSchema, type SetupTool } from "@frckickoff/shared";
import { NotFoundError, ValidationError } from "../../lib/errors";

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

/** A row kept under a tool id the site no longer has looks like it does not exist. */
function assertKnownTool(tool: string): asserts tool is SetupTool {
  if (!isSetupTool(tool)) throw new NotFoundError("Setup");
}

export const simSetupsRouter = router({
  /** Concept names for the optional "belongs to concept" link. */
  concepts: publicProcedure.query(async () => {
    return db.select({ id: schema.concepts.id, name: schema.concepts.name }).from(schema.concepts).orderBy(schema.concepts.name);
  }),

  list: publicProcedure.input(z.object({ tool: toolSchema.optional() })).query(async ({ input }) => {
    const filter = input.tool ? eq(schema.simSetups.tool, input.tool) : inArray(schema.simSetups.tool, [...SETUP_TOOLS]);
    return db.select().from(schema.simSetups).where(filter).orderBy(desc(schema.simSetups.updatedAt));
  }),

  get: publicProcedure.input(z.object({ id })).query(async ({ input }) => {
    const [row] = await db.select().from(schema.simSetups).where(eq(schema.simSetups.id, input.id));
    if (!row) throw new NotFoundError("Setup");
    assertKnownTool(row.tool);
    return row;
  }),

  create: publicProcedure
    .input(z.object({ name: setupNameSchema, data: setupDataSchema, conceptId: id.nullable().optional() }))
    .mutation(async ({ input }) => {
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
    .mutation(async ({ input }) => {
      const [existing] = await db.select({ tool: schema.simSetups.tool }).from(schema.simSetups).where(eq(schema.simSetups.id, input.id));
      if (!existing) throw new NotFoundError("Setup");
      assertKnownTool(existing.tool);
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

  duplicate: publicProcedure.input(z.object({ id })).mutation(async ({ input }) => {
    const [src] = await db.select().from(schema.simSetups).where(eq(schema.simSetups.id, input.id));
    if (!src) throw new NotFoundError("Setup");
    assertKnownTool(src.tool);
    await assertRoomForSetup(src.tool);
    const name = `${src.name} (copy)`.slice(0, 80);
    const [row] = await db.insert(schema.simSetups).values({ tool: src.tool, name, data: src.data, conceptId: src.conceptId }).returning();
    return row;
  }),

  delete: publicProcedure.input(z.object({ id })).mutation(async ({ input }) => {
    const [row] = await db.select({ tool: schema.simSetups.tool }).from(schema.simSetups).where(eq(schema.simSetups.id, input.id));
    // same answer whether the id is unknown or from a removed tool: nothing is said and nothing is deleted
    if (!row || !isSetupTool(row.tool)) return { ok: true };
    await db.delete(schema.simSetups).where(eq(schema.simSetups.id, input.id));
    return { ok: true };
  }),
});
