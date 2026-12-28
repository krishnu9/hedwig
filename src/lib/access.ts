import "server-only";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db, jobs, profiles, reviews, runs, versions, type Tx } from "@/db";

/* Every read by id goes through here, so a row belonging to someone else looks like a missing one. */
export const ownJob = async (userId: string, id: string) =>
  (await db.select().from(jobs).where(and(eq(jobs.id, id), eq(jobs.userId, userId))))[0] ?? null;
export const ownProfile = async (userId: string, id: string) =>
  (await db.select().from(profiles).where(and(eq(profiles.id, id), eq(profiles.userId, userId))))[0] ?? null;
export const ownRun = async (userId: string, id: string) =>
  (await db.select().from(runs).where(and(eq(runs.id, id), eq(runs.userId, userId))))[0] ?? null;

/** Only what the progress page shows; the full row carries the whole profile. */
export const ownRunState = async (userId: string, id: string) =>
  (await db.select({ status: runs.status, progress: runs.progress, error: runs.error }).from(runs).where(and(eq(runs.id, id), eq(runs.userId, userId))))[0] ?? null;

/** The version in use, and the reviews of the last version the judges saw. */
export async function chosenVersion(runId: string, on: Pick<Tx, "select"> = db) {
  const all = await on.select().from(versions).where(eq(versions.runId, runId)).orderBy(desc(versions.createdAt));
  const current = all.find((v) => v.chosen);
  if (!current) return null;
  const rs = await on.select().from(reviews).where(inArray(reviews.versionId, all.map((v) => v.id)));
  const reviewed = all.find((v) => v.id === (current.reviewedId ?? current.id))!;
  return { current, reviewed, drafts: all.filter((v) => v.origin !== "edit").length, reviews: rs.filter((r) => r.versionId === reviewed.id) };
}
