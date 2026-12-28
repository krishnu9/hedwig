import { asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { db, facts, jobs, pool, profiles, resumes, reviews, runs, user, versions } from "@/db";
import { giveUp, handleAnalyze, handleGenerate, handleParse } from "@/lib/jobs/handlers";
import { getSnapshot } from "@/lib/profile";
import { SAMPLE_JOB, sampleDocx } from "./fixtures";

/* On Vercel a run is done one step per call. Needs the test database, like the browser tests. */
const userId = `steps-${Date.now()}`;
let start: () => Promise<string>;

beforeAll(async () => {
  await db.insert(user).values({ id: userId, name: "Jordan Avery", email: `${userId}@example.com`, emailVerified: false });
  const [r] = await db.insert(resumes).values({ userId, filename: "cv.docx", kind: "docx", file: await sampleDocx() }).returning();
  await handleParse(r!.id);
  const [p] = await db.select().from(profiles).where(eq(profiles.userId, userId));
  const [j] = await db.insert(jobs).values({ userId, profileId: p!.id, rawText: SAMPLE_JOB }).returning();
  await handleAnalyze(j!.id);
  const [job] = await db.select().from(jobs).where(eq(jobs.id, j!.id));
  const snapshot = (await getSnapshot(userId, p!.id))!;
  start = async () => (await db.insert(runs).values({ userId, jobId: job!.id, resumeId: r!.id, layout: "classic", snapshot, basis: { analysis: job!.analysis!, gaps: job!.gaps!, confirmedSkills: [] } }).returning())[0]!.id;
});
afterAll(async () => { await db.delete(facts).where(eq(facts.userId, userId)); await db.delete(user).where(eq(user.id, userId)); await pool.end(); });

const outcome = async (id: string) => {
  const [run] = await db.select().from(runs).where(eq(runs.id, id));
  const vs = await db.select().from(versions).where(eq(versions.runId, id)).orderBy(asc(versions.round));
  const judged = await Promise.all(vs.map(async (v) => (await db.select().from(reviews).where(eq(reviews.versionId, v.id))).map((r) => `${r.judge} ${r.score}`).sort()));
  return { status: run!.status, steps: run!.progress.map((p) => `${p.step} ${p.state}`), versions: vs.map((v) => [v.round, v.origin, v.chosen, v.content]), judged };
};

it("ends the same whether done in one go or one step per call", async () => {
  const whole = await start(), stepped = await start();
  expect(await handleGenerate(whole)).toBeUndefined();
  let calls = 1;
  while ((await handleGenerate(stepped, { oneStep: true })) === "more") if (++calls > 20) throw new Error("never ends");
  const a = await outcome(whole), b = await outcome(stepped);
  expect(a.status).toBe("done");
  expect(a.versions.length).toBeGreaterThan(1); // the canned first draft has a false claim, so there is a revision
  expect(calls).toBe(a.versions.length * 2); // each version is one call to write it and one to judge it
  expect({ ...b, steps: [...b.steps].sort() }).toEqual({ ...a, steps: [...a.steps].sort() });
});

it("judges a version again when the call that judged it was cut off", async () => {
  const id = await start();
  await handleGenerate(id, { oneStep: true });
  await db.update(runs).set({ progress: [{ step: "Writing the first draft", state: "done" }, { step: "Truthfulness", state: "running" }] }).where(eq(runs.id, id));
  expect(await handleGenerate(id)).toBeUndefined();
  const { status, steps, judged } = await outcome(id);
  expect(status).toBe("done");
  expect(new Set(steps).size).toBe(steps.length);
  expect(judged.every((j) => j.length === 6)).toBe(true);
});

it("ends work that keeps being cut off, and leaves finished work alone", async () => {
  const id = await start();
  await giveUp("generate-resume", id);
  expect((await outcome(id)).status).toBe("failed");
  const done = await start();
  await handleGenerate(done);
  await giveUp("generate-resume", done);
  expect((await outcome(done)).status).toBe("done");
});
