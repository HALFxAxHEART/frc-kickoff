ALTER TABLE "cnc_jobs" ADD COLUMN "attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "cnc_jobs" ADD COLUMN "settings_key" text;--> statement-breakpoint
ALTER TABLE "cnc_jobs" ADD COLUMN "input_deleted" boolean DEFAULT false NOT NULL;