import { pgTable, uuid, text, jsonb, timestamp, index } from "drizzle-orm/pg-core";
import type { SetupData } from "@frckickoff/shared";
import { concepts } from "./concepts";

/** Named, saved setups for the Simulate tabs. One table for every tab: `tool` + `data` (see shared/setups.ts). */
export const simSetups = pgTable(
  "sim_setups",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tool: text("tool").$type<SetupData["tool"]>().notNull(),
    name: text("name").notNull(),
    data: jsonb("data").$type<SetupData>().notNull(),
    conceptId: uuid("concept_id").references(() => concepts.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("sim_setups_tool_idx").on(t.tool), index("sim_setups_concept_idx").on(t.conceptId)],
);
