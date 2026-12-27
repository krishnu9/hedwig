ALTER TABLE "facts" ADD COLUMN "profile_id" text;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "profile_id" text;--> statement-breakpoint
ALTER TABLE "profiles" DROP CONSTRAINT "profiles_pkey";--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "id" text;--> statement-breakpoint
UPDATE "profiles" SET "id" = gen_random_uuid()::text;--> statement-breakpoint
ALTER TABLE "profiles" ADD PRIMARY KEY ("id");--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "name" text;--> statement-breakpoint
-- The one profile each user had becomes their first resume, named after its file.
UPDATE "profiles" p SET "name" = coalesce((SELECT nullif(trim(left(regexp_replace(r."filename", '\.(docx|pdf)$', '', 'i'), 80)), '') FROM "resumes" r WHERE r."id" = p."resume_id"), 'My resume');--> statement-breakpoint
ALTER TABLE "profiles" ALTER COLUMN "name" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "created_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "resumes" ADD COLUMN "profile_id" text;--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "resume_name" text;--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "basis" jsonb;--> statement-breakpoint
-- Confirmed skills keep an empty profile_id, which shares them between resumes, and remember their position by name.
UPDATE "facts" f SET "profile_id" = p."id" FROM "profiles" p WHERE p."user_id" = f."user_id" AND f."source" <> 'confirmed';--> statement-breakpoint
UPDATE "facts" s SET "meta" = s."meta" || jsonb_build_object('role', jsonb_strip_nulls(jsonb_build_object('kind', f."kind", 'text', f."text", 'org', f."meta"->>'org')))
FROM "facts" f WHERE f."id" = s."parent_id" AND s."source" = 'confirmed';--> statement-breakpoint
UPDATE "jobs" j SET "profile_id" = p."id" FROM "profiles" p WHERE p."user_id" = j."user_id";--> statement-breakpoint
UPDATE "resumes" r SET "profile_id" = p."id" FROM "profiles" p WHERE p."user_id" = r."user_id";--> statement-breakpoint
UPDATE "runs" r SET "basis" = jsonb_build_object('analysis', j."analysis", 'gaps', j."gaps", 'confirmedSkills', j."confirmed_skills")
FROM "jobs" j WHERE j."id" = r."job_id" AND j."analysis" IS NOT NULL AND j."gaps" IS NOT NULL;--> statement-breakpoint
UPDATE "runs" r SET "resume_name" = p."name" FROM "profiles" p WHERE p."user_id" = r."user_id" AND p."resume_id" = r."resume_id";--> statement-breakpoint
ALTER TABLE "facts" ADD CONSTRAINT "facts_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resumes" ADD CONSTRAINT "resumes_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "facts_profile" ON "facts" USING btree ("profile_id","position");--> statement-breakpoint
CREATE INDEX "profiles_user" ON "profiles" USING btree ("user_id","created_at");