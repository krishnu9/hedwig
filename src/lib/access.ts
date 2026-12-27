import { and, desc, eq, inArray } from "drizzle-orm";
import { db, jobs, profiles, reviews, runs, versions } from "@/db";

/* Every read by id goes through here, so a row belonging to someone else looks like a missing one. */
export const ownJob = async (userId: string, id: string) =>
  (await db.select().from(jobs).where(and(eq(jobs.id, id), eq(jobs.userId, userId))))[0] ?? null;
export const ownProfile = async (userId: string, id: string) =>
  (await db.select().from(profiles).where(and(eq(profiles.id, id), eq(profiles.userId, userId))))[0] ?? null;
export const ownRun = async (userId: string, id: string) =>
  (await db.select().from(runs).where(and(eq(runs.id, id), eq(runs.userId, userId))))[0] ?? null;

/** The version in use, and the reviews of the last version the judges saw. */
export async function chosenVersion(runId: string) {
  const all = await db.select().from(versions).where(eq(versions.runId, runId)).orderBy(desc(versions.createdAt));
  const current = all.find((v) => v.chosen);
  if (!current) return null;
  const rs = await db.select().from(reviews).where(inArray(reviews.versionId, all.map((v) => v.id)));
  const reviewed = all.find((v) => v.id === (current.reviewedId ?? current.id))!;
  return { current, reviewed, drafts: all.filter((v) => v.origin !== "edit").length, reviews: rs.filter((r) => r.versionId === reviewed.id) };
}
