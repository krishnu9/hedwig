import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, facts, jobs, profiles, resumes, reviews, runs, session, usageEvents, verification, versions, type Progress } from "@/db";
import { judgeKeywords, judgeManager, judgeRecruiter, judgeTruth, judgeWriting } from "@/lib/ai/agents/judges";
import { analyzeJob, findGaps, parseResume } from "@/lib/ai/agents/readers";
import { reviseResume, writeResume, type WriterInput } from "@/lib/ai/agents/writer";
import type { Usage } from "@/lib/ai/client";
import { UserError } from "@/lib/ai/errors";
import { AI } from "@/lib/ai/config";
import { JUDGES, keywordTargets, type Review } from "@/lib/ai/judging";
import { log } from "@/lib/log";
import { QUEUES, type Work } from "@/lib/queue";
import { NotTruthful, tailor } from "@/lib/pipeline";
import { findRole, freeName, getSnapshot, roleOf } from "@/lib/profile";
import { atsReview } from "@/lib/resume/ats-check";
import { pdfText, readLines, toFacts } from "@/lib/resume/parse";
import { renderVersion } from "@/lib/resume/render";
import type { Layout, ResumeContent } from "@/lib/resume/types";
import { readJobLink } from "./ingest";

const STOPPED = "This stopped unexpectedly. Try again.";
const explain = (e: unknown, what: string) => {
  if (e instanceof UserError) return e.message;
  log.error(`Failed while ${what}`, e);
  return `Something went wrong while ${what}. Try again.`;
};

/** Thrown when another attempt has taken over this work, or it was deleted. Whatever this one still does must not be saved. */
class Superseded extends Error {}
/** Thrown when this call has done its one step. What it made is saved, and the next call goes on from there. */
class Paused extends Error {}

export async function handleParse(id: string) {
  const [r] = await db.select().from(resumes).where(eq(resumes.id, id));
  if (r?.status !== "parsing") return;
  try {
    const lines = await readLines(r.file, r.kind);
    const parsed = toFacts(await parseResume(lines), lines);
    if (!parsed.facts.some((f) => f.kind === "experience" || f.kind === "education" || f.kind === "project")) {
      throw new UserError("No experience or education was found. Check that this file is a resume.");
    }
    await db.transaction(async (tx) => {
      const [now] = await tx.select({ status: resumes.status, profileId: resumes.profileId }).from(resumes).where(eq(resumes.id, id)).for("update");
      if (now?.status !== "parsing") throw new Superseded();
      let profileId = now.profileId;
      if (profileId) {
        // A new file for this resume replaces its lines. Shared skills stay, and follow their position if it is still there.
        const mine = and(eq(facts.userId, r.userId), eq(facts.profileId, profileId));
        const old = await tx.select().from(facts).where(mine);
        const shared = await tx.select().from(facts).where(and(eq(facts.userId, r.userId), isNull(facts.profileId)));
        for (const s of shared) {
          const was = old.find((o) => o.id === s.parentId);
          const now = was && findRole(parsed.facts, roleOf(was));
          if (now) await tx.update(facts).set({ parentId: now.id }).where(eq(facts.id, s.id));
        }
        await tx.delete(facts).where(mine);
        await tx.update(profiles).set({ resumeId: r.id, contact: parsed.contact }).where(eq(profiles.id, profileId));
      } else {
        const taken = await tx.select({ name: profiles.name }).from(profiles).where(eq(profiles.userId, r.userId));
        const name = freeName(r.filename.replace(/\.(docx|pdf)$/i, ""), taken.map((t) => t.name));
        const [p] = await tx.insert(profiles).values({ userId: r.userId, name, resumeId: r.id, contact: parsed.contact }).returning({ id: profiles.id });
        profileId = p!.id;
      }
      await tx.insert(facts).values(parsed.facts.map((f, position) => ({ ...f, userId: r.userId, profileId, position })));
      await tx.update(resumes).set({ status: "ready", parsed, profileId, error: null }).where(eq(resumes.id, id));
    });
  } catch (e) {
    if (e instanceof Superseded) return;
    await db.update(resumes).set({ status: "failed", error: explain(e, "reading your resume") }).where(and(eq(resumes.id, id), eq(resumes.status, "parsing")));
  }
}

export async function handleAnalyze(id: string) {
  const [j] = await db.select().from(jobs).where(eq(jobs.id, id));
  if (j?.status !== "analyzing") return;
  const mine = and(eq(jobs.id, id), eq(jobs.status, "analyzing")); // not if another attempt already finished it
  try {
    const snap = await getSnapshot(j.userId, j.profileId);
    if (!snap) throw new UserError("The resume for this job was deleted. Choose another one.");
    let rawText = j.rawText;
    if (!rawText && j.url) {
      rawText = await readJobLink(j.url);
      await db.update(jobs).set({ rawText }).where(eq(jobs.id, id));
    }
    // Choosing another resume clears only the comparison, so the posting is not read twice.
    const analysis = j.analysis && !j.gaps ? j.analysis : await analyzeJob(rawText);
    if (!analysis.isJobPosting || !analysis.requirements.length) throw new UserError("This does not read like a job description. Paste the full text of the posting.");
    const gaps = await findGaps(analysis, snap);
    await db.update(jobs).set({ analysis, gaps, status: "ready", error: null }).where(mine);
  } catch (e) {
    await db.update(jobs).set({ status: "failed", error: explain(e, "reading the job") }).where(mine);
  }
}

/** Goes on from the drafts and reviews already saved. With oneStep it stops after one new draft or one round of reviews, and answers "more" until the run has ended. */
export async function handleGenerate(id: string, { oneStep = false } = {}): Promise<"more" | undefined> {
  const [row] = await db.select().from(runs).innerJoin(jobs, eq(jobs.id, runs.jobId)).where(eq(runs.id, id));
  if (!row || !["queued", "running"].includes(row.runs.status)) return;
  const { runs: run, jobs: job } = row;
  const { analysis, gaps, confirmedSkills } = run.basis ?? { analysis: job.analysis!, gaps: job.gaps!, confirmedSkills: job.confirmedSkills };
  const claim = crypto.randomUUID();
  const mine = and(eq(runs.id, id), eq(runs.claim, claim));
  const usage: Usage = { input: run.inputTokens, output: run.outputTokens };
  const progress: Progress = run.progress.filter((p) => p.state === "done");
  // Parallel judges report progress at the same time; writes go out one after another so the newest wins.
  let queue: Promise<unknown> = Promise.resolve();
  const save = () => {
    const copy = structuredClone(progress);
    queue = queue.then(async () => {
      const saved = await db.update(runs).set({ progress: copy, inputTokens: usage.input, outputTokens: usage.output }).where(mine).returning({ id: runs.id });
      if (!saved.length) throw new Superseded();
    });
    return queue;
  };
  const step = async <T,>(name: string, fn: () => Promise<T>, note?: (v: T) => string): Promise<T> => {
    const p: Progress[number] = { step: name, state: "running" };
    const before = progress.findIndex((o) => o.step === name); // done by an attempt that was cut off before its result was saved
    if (before < 0) progress.push(p); else progress[before] = p;
    await save();
    try { const v = await fn(); p.state = "done"; if (note) p.note = note(v); return v; }
    catch (e) { p.state = "failed"; throw e; } finally { await save(); }
  };
  try {
    await db.update(runs).set({ status: "running", claim }).where(eq(runs.id, id));
    const saved = await db.select().from(versions).where(eq(versions.runId, id)).orderBy(asc(versions.createdAt));
    const judged = saved.length ? await db.select().from(reviews).where(inArray(reviews.versionId, saved.map((v) => v.id))) : [];
    let worked = false;
    const newWork = () => { if (oneStep && worked) throw new Paused(); worked = true; };
    const add = async (round: number, origin: "draft" | "revision" | "stripped", content: ResumeContent) => {
      const [v] = await db.insert(versions).values({ runId: id, round, origin, content }).returning();
      saved.push(v!);
      return content;
    };
    /** The saved draft of a round, or a new one, saved before it is judged. */
    const draft = async (round: number, origin: "draft" | "revision", make: () => Promise<ResumeContent>) => {
      const made = saved.find((v) => v.round === round);
      if (made) return made.content;
      newWork();
      return add(round, origin, await make());
    };
    const layout = run.layout as Layout;
    const input: WriterInput = { job: analysis, snap: run.snapshot, targets: keywordTargets(analysis, gaps, confirmedSkills) };
    const ids = new Map<number, string>();
    const verdict = (r: Review) => `${r.score}${r.passed ? "" : ", needs work"}`;

    const best = await tailor({
      write: () => draft(0, "draft", () => step("Writing the first draft", () => writeResume(input, usage))),
      revise: (cur, fixes, round) => draft(round, "revision", () => step(`Revision ${round}`, () => reviseResume(input, cur, fixes, usage), () => `fixing ${fixes.map((f) => f.judge.toLowerCase()).join(", ")}`)),
      review: async (content, round, origin) => {
        if (!saved.some((v) => v.round === round)) await add(round, origin, content);
        const v = saved.find((v) => v.round === round)!;
        ids.set(round, v.id);
        const already = judged.filter((r) => r.versionId === v.id);
        if (already.length) return already;
        newWork();
        const tag = (n: keyof typeof JUDGES) => `${JUDGES[n].label}${round ? `, check ${round + 1}` : ""}`;
        const rs = await Promise.all([
          step(tag("truth"), () => judgeTruth(content, input, usage), verdict),
          step(tag("ats"), async () => {
            const r = await renderVersion(v.id, layout);
            return atsReview(await pdfText(r.pdf), r.pages, content, run.snapshot, layout);
          }, verdict),
          step(tag("keywords"), () => judgeKeywords(content, input, usage), verdict),
          step(tag("recruiter"), () => judgeRecruiter(content, input, usage), verdict),
          step(tag("manager"), () => judgeManager(content, input, usage), verdict),
          step(tag("writing"), () => judgeWriting(content, input, usage), verdict),
        ]);
        await db.insert(reviews).values(rs.map((r) => ({ ...r, versionId: v.id })));
        return rs;
      },
    });
    await queue;
    await db.transaction(async (tx) => {
      const done = await tx.update(runs).set({ status: "done", error: null, inputTokens: usage.input, outputTokens: usage.output }).where(mine).returning({ id: runs.id });
      if (!done.length) throw new Superseded();
      await tx.update(versions).set({ chosen: true }).where(eq(versions.id, ids.get(best.round)!));
    });
  } catch (e) {
    await queue.catch(() => {});
    if (e instanceof Superseded) return;
    if (e instanceof Paused) return "more";
    const error = e instanceof NotTruthful ? "No version passed the truthfulness check, so nothing was kept. Check that your profile lists your experience in full, then try again." : explain(e, "tailoring your resume");
    await db.update(runs).set({ status: "failed", error }).where(mine);
  }
}

/** Ends work that was cut off several times in a row. */
export async function giveUp(queue: Work["queue"], id: string) {
  const end = { status: "failed" as const, error: STOPPED };
  if (queue === QUEUES.parse) await db.update(resumes).set(end).where(and(eq(resumes.id, id), eq(resumes.status, "parsing")));
  if (queue === QUEUES.analyze) await db.update(jobs).set(end).where(and(eq(jobs.id, id), eq(jobs.status, "analyzing")));
  if (queue === QUEUES.generate) await db.update(runs).set(end).where(and(eq(runs.id, id), inArray(runs.status, ["queued", "running"])));
}

/** Marks work that died with a worker as failed, so nobody waits on it forever. */
export async function failStale() {
  const old = sql`now() - interval '1 minute' * ${AI.jobMinutes + 10}`;
  const error = STOPPED;
  await db.update(runs).set({ status: "failed", error }).where(and(inArray(runs.status, ["queued", "running"]), sql`${runs.createdAt} < ${old}`));
  await db.update(jobs).set({ status: "failed", error }).where(and(eq(jobs.status, "analyzing"), sql`${jobs.queuedAt} < ${old}`));
  await db.update(resumes).set({ status: "failed", error }).where(and(eq(resumes.status, "parsing"), sql`${resumes.createdAt} < ${old}`));
}

/** Removes records with no further use: old usage counts, and sign-ins that have run out. */
export async function cleanUp() {
  await db.delete(usageEvents).where(sql`${usageEvents.createdAt} < now() - interval '30 days'`);
  await db.delete(session).where(sql`${session.expiresAt} < now()`);
  await db.delete(verification).where(sql`${verification.expiresAt} < now()`);
}
