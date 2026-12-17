CREATE TABLE "cnc_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"filename" text NOT NULL,
	"sha256" text NOT NULL,
	"bytes" integer NOT NULL,
	"material" text NOT NULL,
	"name" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"verdict" text,
	"error" text,
	"report" jsonb,
	"check" jsonb,
	"cam_summary" jsonb,
	"keep_forever" boolean DEFAULT false NOT NULL,
	"expires_at" timestamp with time zone,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "cnc_settings" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"fit_offsets" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE INDEX "cnc_jobs_created_idx" ON "cnc_jobs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "cnc_jobs_status_idx" ON "cnc_jobs" USING btree ("status");