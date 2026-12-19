import { pgTable, uuid, text, jsonb, timestamp, integer, boolean, index } from "drizzle-orm/pg-core";

// CNC part checker (/cnc). One row per uploaded STEP. The files themselves live on disk under
// CNC_DATA_DIR/<id>/ (server-chosen names only); the row keeps the results and the retention state.
// jsonb columns hold plain JSON; the bun-sql driver can hand them back as a JSON string, so the server
// reads them through `parseJson` (apps/server/src/cnc/json.ts).
export const cncJobs = pgTable(
  "cnc_jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** the student's file name, sanitised display text only, never used in a path */
    filename: text("filename").notNull(),
    sha256: text("sha256").notNull(),
    bytes: integer("bytes").notNull(),
    material: text("material").notNull(),
    name: text("name").notNull(),
    /** queued -> analyzing -> done | failed */
    status: text("status").notNull().default("queued"),
    /** pass | warnings | cannot_machine, set when the job finishes */
    verdict: text("verdict"),
    /** plain-words reason when status is failed */
    error: text("error"),
    report: jsonb("report"),
    check: jsonb("check"),
    /** stock, program file names + stats, preview drawing data. No G-code text. */
    camSummary: jsonb("cam_summary"),
    keepForever: boolean("keep_forever").notNull().default(false),
    /** how many times the pipeline started this job; a job that crashes the server 3 times is failed for good */
    attempts: integer("attempts").notNull().default(0),
    /** hash of the fit offsets + speed scales the finished job was made with (same file + material + key = reuse the job) */
    settingsKey: text("settings_key"),
    /** input.step was deleted early (failed / unreadable jobs keep it only 7 days) */
    inputDeleted: boolean("input_deleted").notNull().default(false),
    /** phase 6: where a generated job came from (JobOrigin JSON); null for uploads */
    origin: jsonb("origin"),
    /** phase 6: the job a lightened plate was made from (informational, no foreign key: the source may be deleted) */
    sourceJobId: text("source_job_id"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [index("cnc_jobs_created_idx").on(t.createdAt), index("cnc_jobs_status_idx").on(t.status)],
);

// Single row (id = 1): fit corrections from the day-1 test coupon.
export const cncSettings = pgTable("cnc_settings", {
  id: integer("id").primaryKey().default(1),
  fitOffsets: jsonb("fit_offsets").notNull(),
  // per material { feedScale, docScale }, set by the team after the scrap test
  speed: jsonb("speed").notNull().default({}),
  // phase 8: the team's tube vendor (wcp_punched | swyft_grid_bearing); a job can override it
  tubeVendor: text("tube_vendor").notNull().default("wcp_punched"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  updatedBy: text("updated_by").notNull().default(""),
});
