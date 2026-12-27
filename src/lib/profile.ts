import { and, asc, desc, eq, gte, isNull, or, sql } from "drizzle-orm";
import { db, facts, jobs, profiles, resumes, usageEvents, type Tx } from "@/db";
import { UserError } from "@/lib/ai/errors";
import type { Fact, FactMeta, FactsSnapshot } from "@/lib/resume/types";

type Role = NonNullable<FactMeta["role"]>;
export const roleOf = (f: Fact): Role => ({ kind: f.kind, text: f.text, ...(f.meta.org ? { org: f.meta.org } : {}) });
/** The position with the same title and employer, if this resume has one. */
export const findRole = (facts: Fact[], role?: Role) =>
  role && facts.find((f) => f.kind === role.kind && f.text === role.text && (f.meta.org ?? "") === (role.org ?? ""));

/** One resume's contact details and facts, plus the skills shared by all of the user's resumes. */
export async function getSnapshot(userId: string, profileId: string | null): Promise<FactsSnapshot | null> {
  if (!profileId) return null;
  const [p] = await db.select().from(profiles).where(and(eq(profiles.id, profileId), eq(profiles.userId, userId)));
  if (!p) return null;
  const rows = await db.select().from(facts).where(and(eq(facts.userId, userId), or(eq(facts.profileId, profileId), isNull(facts.profileId)))).orderBy(asc(facts.position));
  const plain = (f: (typeof rows)[number]): Fact => ({ id: f.id, parentId: f.parentId, kind: f.kind, source: f.source, text: f.text, meta: f.meta });
  return { contact: p.contact, facts: placeShared(rows.filter((f) => f.profileId).map(plain), rows.filter((f) => !f.profileId).map(plain)) };
}

/** Puts each shared skill under its position in this resume, or in the general list when the resume has no such position. */
export function placeShared(own: Fact[], shared: Fact[]): Fact[] {
  const ids = new Set(own.map((f) => f.id));
  return [...own, ...shared.map((f) => ({ ...f, parentId: f.parentId && ids.has(f.parentId) ? f.parentId : findRole(own, f.meta.role)?.id ?? null }))];
}

/** The user's resumes, oldest first. */
export const listProfiles = (userId: string) =>
  db.select({ id: profiles.id, name: profiles.name, createdAt: profiles.createdAt, filename: resumes.filename, kind: resumes.kind })
    .from(profiles).leftJoin(resumes, eq(resumes.id, profiles.resumeId)).where(eq(profiles.userId, userId)).orderBy(asc(profiles.createdAt), asc(profiles.id));

/** The resume to suggest for a new job: the one used last, or else the newest. */
export async function suggestedProfile(userId: string, list: { id: string }[]) {
  const recent = await db.select({ id: jobs.profileId }).from(jobs).where(eq(jobs.userId, userId)).orderBy(desc(jobs.createdAt)).limit(50);
  return recent.find((r) => list.some((p) => p.id === r.id))?.id ?? list.at(-1)?.id;
}

export const NAME_MAX = 80;
/** A name the user has not used yet: "Backend", then "Backend 2". */
export function freeName(wanted: string, taken: string[]): string {
  const used = new Set(taken.map((t) => t.toLowerCase()));
  const base = wanted.trim().slice(0, NAME_MAX).trim() || "My resume";
  for (let n = 1; ; n++) {
    const name = n === 1 ? base : `${base.slice(0, NAME_MAX - 5)} ${n}`;
    if (!used.has(name.toLowerCase())) return name;
  }
}

const limit = (name: string, fallback: number) => { const n = Number(process.env[name]); return Number.isFinite(n) && n > 0 ? n : fallback; };
export const LIMITS = { get runs() { return limit("RUNS_PER_DAY", 10); }, get reads() { return limit("READS_PER_DAY", 30); } };

/** Runs fn if the user is under today's limit. The lock stops parallel requests from slipping past it. */
export async function withinLimit<T>(userId: string, kind: "runs" | "reads", fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${userId}))`);
    const [row] = await tx.select({ n: sql<number>`count(*)::int` }).from(usageEvents)
      .where(and(eq(usageEvents.userId, userId), eq(usageEvents.kind, kind), gte(usageEvents.createdAt, sql`now() - interval '24 hours'`)));
    const used = row!.n;
    if (used >= LIMITS[kind]) throw new UserError(kind === "runs"
      ? `You have reached the limit of ${LIMITS.runs} tailored resumes in 24 hours.`
      : `You have reached the limit of ${LIMITS.reads} uploads and job postings in 24 hours.`);
    await tx.insert(usageEvents).values({ userId, kind });
    return fn(tx);
  });
}
