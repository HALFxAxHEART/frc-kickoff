CREATE TABLE "sim_setups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tool" text NOT NULL,
	"name" text NOT NULL,
	"data" jsonb NOT NULL,
	"concept_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sim_setups" ADD CONSTRAINT "sim_setups_concept_id_concepts_id_fk" FOREIGN KEY ("concept_id") REFERENCES "public"."concepts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sim_setups_tool_idx" ON "sim_setups" USING btree ("tool");--> statement-breakpoint
CREATE INDEX "sim_setups_concept_idx" ON "sim_setups" USING btree ("concept_id");