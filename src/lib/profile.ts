import { and, asc, eq, gte, sql } from "drizzle-orm";
import { db, facts, profiles, usageEvents, type Tx } from "@/db";
import { UserError } from "@/lib/ai/client";
import type { FactsSnapshot } from "@/lib/resume/types";

export async function getSnapshot(userId: string): Promise<FactsSnapshot | null> {
  const [p] = await db.select().from(profiles).where(eq(profiles.userId, userId));
  if (!p) return null;
  const rows = await db.select().from(facts).where(eq(facts.userId, userId)).orderBy(asc(facts.position));
  return { contact: p.contact, facts: rows.map(({ id, parentId, kind, source, text, meta }) => ({ id, parentId, kind, source, text, meta })) };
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
