import { pgTable, uuid, text, integer, jsonb, timestamp, index } from "drizzle-orm/pg-core";
import type { StrategyItemData } from "@frckickoff/shared";

/** One row per saved thing on the season-strategy pages (spec lines, CAN devices, prototypes, ...), typed by `kind`. */
export const strategyItems = pgTable(
  "strategy_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspace: text("workspace").notNull(),
    kind: text("kind").$type<StrategyItemData["kind"]>().notNull(),
    sort: integer("sort").notNull().default(0),
    data: jsonb("data").$type<StrategyItemData>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("strategy_items_workspace_kind_idx").on(t.workspace, t.kind)],
);
