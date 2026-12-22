import { z } from "zod";
import { count, desc, eq } from "drizzle-orm";
import { router, publicProcedure } from "../trpc";
import { db, schema } from "@frckickoff/db";
import { SETUP_TOOLS, setupCapMessage, setupDataSchema, setupNameSchema, type SetupTool } from "@frckickoff/shared";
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

export const simSetupsRouter = router({
  /** Concept names for the optional "belongs to concept" link. */
  concepts: publicProcedure.query(async () => {
    return db.select({ id: schema.concepts.id, name: schema.concepts.name }).from(schema.concepts).orderBy(schema.concepts.name);
  }),

  list: publicProcedure.input(z.object({ tool: toolSchema.optional() })).query(async ({ input }) => {
    const q = db.select().from(schema.simSetups);
    const rows = await (input.tool ? q.where(eq(schema.simSetups.tool, input.tool)) : q).orderBy(desc(schema.simSetups.updatedAt));
    return rows;
  }),

  get: publicProcedure.input(z.object({ id })).query(async ({ input }) => {
    const [row] = await db.select().from(schema.simSetups).where(eq(schema.simSetups.id, input.id));
    if (!row) throw new NotFoundError("Setup");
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
    await assertRoomForSetup(src.tool);
    const name = `${src.name} (copy)`.slice(0, 80);
    const [row] = await db.insert(schema.simSetups).values({ tool: src.tool, name, data: src.data, conceptId: src.conceptId }).returning();
    return row;
  }),

  delete: publicProcedure.input(z.object({ id })).mutation(async ({ input }) => {
    await db.delete(schema.simSetups).where(eq(schema.simSetups.id, input.id));
    return { ok: true };
  }),
});
