CREATE TABLE "heartbeats" (
	"name" text PRIMARY KEY NOT NULL,
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "queued_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
UPDATE "jobs" SET "queued_at" = "created_at";--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "claim" text;--> statement-breakpoint
CREATE INDEX "account_by_user" ON "account" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "jobs_profile" ON "jobs" USING btree ("profile_id");--> statement-breakpoint
CREATE INDEX "resumes_profile" ON "resumes" USING btree ("profile_id");--> statement-breakpoint
CREATE INDEX "runs_job" ON "runs" USING btree ("job_id","created_at");--> statement-breakpoint
CREATE INDEX "session_by_user" ON "session" USING btree ("user_id");