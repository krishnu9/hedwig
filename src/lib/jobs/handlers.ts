import { and, eq, inArray, sql } from "drizzle-orm";
import { db, facts, jobs, profiles, resumes, reviews, runs, versions, type Progress } from "@/db";
import { judgeKeywords, judgeManager, judgeRecruiter, judgeTruth, judgeWriting } from "@/lib/ai/agents/judges";
import { analyzeJob, findGaps, parseResume } from "@/lib/ai/agents/readers";
import { reviseResume, writeResume, type WriterInput } from "@/lib/ai/agents/writer";
import { UserError, type Usage } from "@/lib/ai/client";
import { AI } from "@/lib/ai/config";
import { JUDGES, keywordTargets, type Review } from "@/lib/ai/judging";
import { NotTruthful, tailor } from "@/lib/pipeline";
import { getSnapshot } from "@/lib/profile";
import { atsReview } from "@/lib/resume/ats-check";
import { pdfText, readLines, toFacts } from "@/lib/resume/parse";
import { renderVersion } from "@/lib/resume/render";
import type { Layout } from "@/lib/resume/types";
import { readJobLink } from "./ingest";

const explain = (e: unknown, what: string) => {
  if (e instanceof UserError) return e.message;
  console.error(what, e);
  return `Something went wrong while ${what}. Try again.`;
};

export async function handleParse(id: string) {
  const [r] = await db.select().from(resumes).where(eq(resumes.id, id));
  if (!r || r.status !== "parsing") return;
  try {
    const lines = await readLines(r.file, r.kind);
    const parsed = toFacts(await parseResume(lines), lines);
    if (!parsed.facts.some((f) => f.kind === "experience" || f.kind === "education" || f.kind === "project")) {
      throw new UserError("No experience or education was found. Check that this file is a resume.");
    }
    await db.transaction(async (tx) => {
      // A new upload replaces what came from the old one. Skills the user confirmed stay.
      const old = await tx.select().from(facts).where(eq(facts.userId, r.userId));
      const have = new Set(parsed.facts.filter((f) => f.kind === "skill").map((f) => f.text.toLowerCase()));
      const keep = old.filter((f) => f.source === "confirmed" && !have.has(f.text.toLowerCase()));
      await tx.delete(facts).where(eq(facts.userId, r.userId));
      const rows = [...parsed.facts, ...keep.map((f) => {
        // Reattach a confirmed skill to the same position if it is still there.
        const was = old.find((o) => o.id === f.parentId);
        const now = was && parsed.facts.find((p) => p.kind === was.kind && p.text === was.text && p.meta.org === was.meta.org);
        return { ...f, parentId: now?.id ?? null };
      })];
      await tx.insert(facts).values(rows.map((f, position) => ({ ...f, userId: r.userId, position })));
      await tx.insert(profiles).values({ userId: r.userId, resumeId: r.id, contact: parsed.contact })
        .onConflictDoUpdate({ target: profiles.userId, set: { resumeId: r.id, contact: parsed.contact } });
      await tx.update(resumes).set({ status: "ready", parsed, error: null }).where(eq(resumes.id, id));
    });
  } catch (e) {
    await db.update(resumes).set({ status: "failed", error: explain(e, "reading your resume") }).where(eq(resumes.id, id));
  }
}

export async function handleAnalyze(id: string) {
  const [j] = await db.select().from(jobs).where(eq(jobs.id, id));
  if (!j || j.status !== "analyzing") return;
  try {
    const snap = await getSnapshot(j.userId);
    if (!snap) throw new UserError("Upload your resume first.");
    let rawText = j.rawText;
    if (!rawText && j.url) {
      rawText = await readJobLink(j.url);
      await db.update(jobs).set({ rawText }).where(eq(jobs.id, id));
    }
    const analysis = await analyzeJob(rawText);
    if (!analysis.isJobPosting || !analysis.requirements.length) throw new UserError("This does not read like a job description. Paste the full text of the posting.");
    const gaps = await findGaps(analysis, snap);
    await db.update(jobs).set({ analysis, gaps, status: "ready", error: null }).where(eq(jobs.id, id));
  } catch (e) {
    await db.update(jobs).set({ status: "failed", error: explain(e, "reading the job") }).where(eq(jobs.id, id));
  }
}

export async function handleGenerate(id: string) {
  const [row] = await db.select().from(runs).innerJoin(jobs, eq(jobs.id, runs.jobId)).where(eq(runs.id, id));
  if (!row || !["queued", "running"].includes(row.runs.status)) return;
  const { runs: run, jobs: job } = row;
  const usage: Usage = { input: 0, output: 0 };
  const progress: Progress = [];
  // Parallel judges report progress at the same time; writes go out one after another so the newest wins.
  let queue: Promise<unknown> = Promise.resolve();
  const save = () => {
    const copy = structuredClone(progress);
    queue = queue.then(() => db.update(runs).set({ progress: copy, inputTokens: usage.input, outputTokens: usage.output }).where(eq(runs.id, id)));
    return queue;
  };
  const step = async <T,>(name: string, fn: () => Promise<T>, note?: (v: T) => string): Promise<T> => {
    const p: Progress[number] = { step: name, state: "running" };
    progress.push(p);
    await save();
    try { const v = await fn(); p.state = "done"; if (note) p.note = note(v); return v; }
    catch (e) { p.state = "failed"; throw e; } finally { await save(); }
  };
  try {
    await db.delete(versions).where(eq(versions.runId, id)); // leftovers if a restart interrupted this run
    await db.update(runs).set({ status: "running" }).where(eq(runs.id, id));
    const analysis = job.analysis!, layout = run.layout as Layout;
    const input: WriterInput = { job: analysis, snap: run.snapshot, targets: keywordTargets(analysis, job.gaps!, job.confirmedSkills) };
    const ids = new Map<number, string>();
    const verdict = (r: Review) => `${r.score}${r.passed ? "" : ", needs work"}`;

    const best = await tailor({
      write: () => step("Writing the first draft", () => writeResume(input, usage)),
      revise: (cur, fixes, round) => step(`Revision ${round}`, () => reviseResume(input, cur, fixes, usage), () => `fixing ${fixes.map((f) => f.judge.toLowerCase()).join(", ")}`),
      review: async (content, round, origin) => {
        const [v] = await db.insert(versions).values({ runId: id, round, origin, content }).returning({ id: versions.id });
        ids.set(round, v!.id);
        const tag = (n: keyof typeof JUDGES) => `${JUDGES[n].label}${round ? `, check ${round + 1}` : ""}`;
        const rs = await Promise.all([
          step(tag("truth"), () => judgeTruth(content, input, usage), verdict),
          step(tag("ats"), async () => {
            const r = await renderVersion(v!.id, layout);
            return atsReview(await pdfText(r.pdf), r.pages, content, run.snapshot, layout);
          }, verdict),
          step(tag("keywords"), () => judgeKeywords(content, input, usage), verdict),
          step(tag("recruiter"), () => judgeRecruiter(content, input, usage), verdict),
          step(tag("manager"), () => judgeManager(content, input, usage), verdict),
          step(tag("writing"), () => judgeWriting(content, input, usage), verdict),
        ]);
        await db.insert(reviews).values(rs.map((r) => ({ ...r, versionId: v!.id })));
        return rs;
      },
    });
    await queue;
    await db.transaction(async (tx) => {
      await tx.update(versions).set({ chosen: true }).where(eq(versions.id, ids.get(best.round)!));
      await tx.update(runs).set({ status: "done", inputTokens: usage.input, outputTokens: usage.output }).where(eq(runs.id, id));
    });
  } catch (e) {
    await queue.catch(() => {});
    const error = e instanceof NotTruthful ? "No version passed the truthfulness check, so nothing was kept. Check that your profile lists your experience in full, then try again." : explain(e, "tailoring your resume");
    await db.update(runs).set({ status: "failed", error }).where(eq(runs.id, id));
  }
}

/** Marks work that died with a worker as failed, so nobody waits on it forever. */
export async function failStale() {
  const old = sql`now() - interval '1 minute' * ${AI.jobMinutes + 10}`;
  const error = "This stopped unexpectedly. Try again.";
  await db.update(runs).set({ status: "failed", error }).where(and(inArray(runs.status, ["queued", "running"]), sql`${runs.createdAt} < ${old}`));
  await db.update(jobs).set({ status: "failed", error }).where(and(eq(jobs.status, "analyzing"), sql`${jobs.createdAt} < ${old}`));
  await db.update(resumes).set({ status: "failed", error }).where(and(eq(resumes.status, "parsing"), sql`${resumes.createdAt} < ${old}`));
}
