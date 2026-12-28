import { bigint, boolean, customType, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, type AnyPgColumn } from "drizzle-orm/pg-core";
import type { Contact, FactMeta, FactsSnapshot, ResumeContent } from "@/lib/resume/types";
import type { GapReport, JobAnalysis } from "@/lib/ai/schemas";
import type { Finding, JudgeName } from "@/lib/ai/judging";

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });
const id = () => text("id").primaryKey().$defaultFn(() => crypto.randomUUID());
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

/* Accounts (shape required by better-auth) */
export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: createdAt(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
export const session = pgTable("session", {
  id: text("id").primaryKey(),
  token: text("token").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  createdAt: createdAt(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("session_by_user").on(t.userId)]);
export const account = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
  scope: text("scope"),
  password: text("password"),
  createdAt: createdAt(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("account_by_user").on(t.userId)]);
export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

const owner = () => text("user_id").notNull().references(() => user.id, { onDelete: "cascade" });

/* The uploaded file */
export const resumes = pgTable("resumes", {
  id: id(),
  userId: owner(),
  filename: text("filename").notNull(),
  kind: text("kind").$type<"docx" | "pdf">().notNull(),
  file: bytea("file").notNull(),
  /** the profile this file belongs to; empty until a first upload has been read */
  profileId: text("profile_id").references((): AnyPgColumn => profiles.id, { onDelete: "set null" }),
  /** what the file said when it was read, before any edits */
  parsed: jsonb("parsed").$type<FactsSnapshot>(),
  status: text("status").$type<"parsing" | "ready" | "failed">().notNull().default("parsing"),
  error: text("error"),
  createdAt: createdAt(),
}, (t) => [index("resumes_user").on(t.userId, t.createdAt), index("resumes_profile").on(t.profileId)]);

/* One source resume: a name, contact details, and the facts that point to it */
export const profiles = pgTable("profiles", {
  id: id(),
  userId: owner(),
  name: text("name").notNull(),
  /** the file it was last read from */
  resumeId: text("resume_id").references((): AnyPgColumn => resumes.id, { onDelete: "set null" }),
  contact: jsonb("contact").$type<Contact>().notNull(),
  createdAt: createdAt(),
}, (t) => [index("profiles_user").on(t.userId, t.createdAt)]);

/* Everything known to be true about the user. The writer may only use these. */
export const facts = pgTable("facts", {
  id: id(),
  userId: owner(),
  /** empty for a skill the user confirmed, which counts for all their resumes */
  profileId: text("profile_id").references(() => profiles.id, { onDelete: "cascade" }),
  parentId: text("parent_id"),
  kind: text("kind").$type<FactsSnapshot["facts"][number]["kind"]>().notNull(),
  source: text("source").$type<"resume" | "confirmed" | "edited">().notNull().default("resume"),
  text: text("text").notNull(),
  meta: jsonb("meta").$type<FactMeta>().notNull().default({}),
  position: integer("position").notNull(),
}, (t) => [index("facts_user").on(t.userId, t.position), index("facts_profile").on(t.profileId, t.position)]);

export const jobs = pgTable("jobs", {
  id: id(),
  userId: owner(),
  /** the resume it is tailored from; empty once that resume is deleted */
  profileId: text("profile_id").references(() => profiles.id, { onDelete: "set null" }),
  url: text("url"),
  rawText: text("raw_text").notNull(),
  status: text("status").$type<"analyzing" | "ready" | "failed">().notNull().default("analyzing"),
  error: text("error"),
  analysis: jsonb("analysis").$type<JobAnalysis>(),
  gaps: jsonb("gaps").$type<GapReport>(),
  confirmedSkills: jsonb("confirmed_skills").$type<string[]>().notNull().default([]),
  /** when it was last sent to be read */
  queuedAt: timestamp("queued_at", { withTimezone: true }).notNull().defaultNow(),
  createdAt: createdAt(),
}, (t) => [index("jobs_user").on(t.userId, t.createdAt), index("jobs_profile").on(t.profileId)]);

/** What a run was tailored to. The job itself may since have been read again or compared with another resume. */
export type RunBasis = { analysis: JobAnalysis; gaps: GapReport; confirmedSkills: string[] };
export type Progress = { step: string; state: "running" | "done" | "failed"; note?: string }[];

export const runs = pgTable("runs", {
  id: id(),
  userId: owner(),
  jobId: text("job_id").notNull().references(() => jobs.id, { onDelete: "cascade" }),
  resumeId: text("resume_id").references(() => resumes.id, { onDelete: "set null" }),
  /** the source resume's name at the time */
  resumeName: text("resume_name"),
  basis: jsonb("basis").$type<RunBasis>(),
  layout: text("layout").notNull(),
  status: text("status").$type<"queued" | "running" | "done" | "failed">().notNull().default("queued"),
  error: text("error"),
  progress: jsonb("progress").$type<Progress>().notNull().default([]),
  snapshot: jsonb("snapshot").$type<FactsSnapshot>().notNull(),
  /** the attempt working on it. If a worker stalls and another takes over, the first one's results are ignored. */
  claim: text("claim"),
  inputTokens: integer("input_tokens").notNull().default(0),
  outputTokens: integer("output_tokens").notNull().default(0),
  createdAt: createdAt(),
}, (t) => [index("runs_user").on(t.userId, t.createdAt), index("runs_job").on(t.jobId, t.createdAt)]);

/* One row per draft, revision or manual edit */
export const versions = pgTable("versions", {
  id: id(),
  runId: text("run_id").notNull().references(() => runs.id, { onDelete: "cascade" }),
  round: integer("round").notNull(),
  origin: text("origin").$type<"draft" | "revision" | "stripped" | "edit">().notNull(),
  /** for a manual edit: the version whose reviews still apply */
  reviewedId: text("reviewed_id"),
  chosen: boolean("chosen").notNull().default(false),
  content: jsonb("content").$type<ResumeContent>().notNull(),
  createdAt: createdAt(),
}, (t) => [index("versions_run").on(t.runId, t.round)]);

export const reviews = pgTable("reviews", {
  id: id(),
  versionId: text("version_id").notNull().references(() => versions.id, { onDelete: "cascade" }),
  judge: text("judge").$type<JudgeName>().notNull(),
  score: integer("score").notNull(),
  passed: boolean("passed").notNull(),
  summary: text("summary").notNull(),
  findings: jsonb("findings").$type<Finding[]>().notNull().default([]),
}, (t) => [uniqueIndex("reviews_version_judge").on(t.versionId, t.judge)]);

/* Finished files, so a preview does not run LibreOffice twice */
export const renders = pgTable("renders", {
  id: id(),
  versionId: text("version_id").notNull().references(() => versions.id, { onDelete: "cascade" }),
  layout: text("layout").notNull(),
  docx: bytea("docx").notNull(),
  pdf: bytea("pdf").notNull(),
  pages: integer("pages").notNull(),
  notes: jsonb("notes").$type<string[]>().notNull().default([]),
}, (t) => [uniqueIndex("renders_version_layout").on(t.versionId, t.layout)]);

/* Sign-in attempts, counted here so that several copies of the website share one count */
export const rateLimit = pgTable("rate_limit", {
  id: text("id").primaryKey(),
  key: text("key").notNull().unique(),
  count: integer("count").notNull(),
  lastRequest: bigint("last_request", { mode: "number" }).notNull(),
});

/* When each background program last said it was running */
export const heartbeats = pgTable("heartbeats", {
  name: text("name").primaryKey(),
  seenAt: timestamp("seen_at", { withTimezone: true }).notNull().defaultNow(),
});

/* Counts toward daily limits. Kept apart so deleting a job does not hand back its cost. */
export const usageEvents = pgTable("usage_events", {
  id: id(),
  userId: owner(),
  kind: text("kind").$type<"runs" | "reads">().notNull(),
  createdAt: createdAt(),
}, (t) => [index("usage_user").on(t.userId, t.kind, t.createdAt)]);
