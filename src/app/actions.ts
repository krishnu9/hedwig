"use server";

import { and, eq, exists, inArray, isNull, max, ne, notExists, or } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect, unstable_rethrow } from "next/navigation";
import { db, facts, jobs, profiles, renders, resumes, runs, user, versions, type Tx } from "@/db";
import { chosenVersion, ownJob, ownProfile } from "@/lib/access";
import { UserError } from "@/lib/ai/errors";
import { linesOf, mapLines } from "@/lib/ai/judging";
import { auth, requireUser } from "@/lib/auth";
import { checkUrl, MAX_CHARS, MIN_CHARS } from "@/lib/jobs/ingest";
import { log } from "@/lib/log";
import { getSnapshot, listProfiles, NAME_MAX, roleOf, withinLimit } from "@/lib/profile";
import { enqueue, QUEUES } from "@/lib/queue";
import { fileKind } from "@/lib/resume/parse";
import { FILE_TOO_LARGE, isLayout, MAX_FILE, type FactKind, type FactMeta } from "@/lib/resume/types";

export type Result = { error?: string; ok?: boolean };
const str = (f: FormData, k: string, limit = 500) => String(f.get(k) ?? "").trim().slice(0, limit);

async function attempt(fn: () => Promise<void>): Promise<Result> {
  try { await fn(); return { ok: true }; } catch (e) {
    unstable_rethrow(e); // redirects are thrown, and Next.js handles them
    if (e instanceof UserError) return { error: e.message };
    log.error("Action failed", e);
    return { error: "Something went wrong. Try again." };
  }
}
const QUEUE_DOWN = "The app could not start this. Try again in a minute.";

const GONE = "That resume no longer exists.";
const refreshProfiles = () => revalidatePath("/profile", "layout");
const isParsing = async (profileId: string, on: Pick<Tx, "select"> = db) =>
  (await on.select({ id: resumes.id }).from(resumes).where(and(eq(resumes.profileId, profileId), eq(resumes.status, "parsing")))).length > 0;

/** Adds a resume, or replaces the file of the one given. */
export async function uploadResume(profileId: string | null, _: Result, form: FormData): Promise<Result> {
  const u = await requireUser();
  return attempt(async () => {
    if (profileId && !(await ownProfile(u.id, profileId))) throw new UserError(GONE);
    const f = form.get("file");
    if (!(f instanceof File) || !f.size) throw new UserError("Choose a file first.");
    if (f.size > MAX_FILE) throw new UserError(FILE_TOO_LARGE);
    const file = Buffer.from(await f.arrayBuffer());
    const kind = fileKind(file);
    if (!kind) throw new UserError("That is not a Word (.docx) or PDF file. Older .doc files need to be saved as .docx first.");
    const id = await withinLimit(u.id, "reads", async (tx) => {
      if (profileId && (await isParsing(profileId, tx))) throw new UserError("A new file for this resume is already being read.");
      return (await tx.insert(resumes).values({ userId: u.id, profileId, filename: f.name.slice(0, 200), kind, file }).returning({ id: resumes.id }))[0]!.id;
    });
    await enqueue(QUEUES.parse, id).catch(async () => { await db.update(resumes).set({ status: "failed", error: QUEUE_DOWN }).where(eq(resumes.id, id)); });
    refreshProfiles();
  });
}

export async function renameResume(profileId: string, _: Result, form: FormData): Promise<Result> {
  const u = await requireUser();
  return attempt(async () => {
    const name = str(form, "title", NAME_MAX);
    if (!name) throw new UserError("Give this resume a name.");
    if ((await listProfiles(u.id)).some((p) => p.id !== profileId && p.name.toLowerCase() === name.toLowerCase())) throw new UserError("Another resume already has that name.");
    const done = await db.update(profiles).set({ name }).where(and(eq(profiles.id, profileId), eq(profiles.userId, u.id))).returning({ id: profiles.id });
    if (!done.length) throw new UserError(GONE);
    refreshProfiles();
  });
}

/** Removes files that belong to no resume, except those a tailored resume in its original layout is still made from. */
async function dropUnusedFiles(tx: Tx, userId: string) {
  const drawn = tx.select({ id: renders.id }).from(renders).innerJoin(versions, eq(versions.id, renders.versionId)).where(and(eq(versions.runId, runs.id), eq(renders.layout, "original")));
  const needed = tx.select({ id: runs.id }).from(runs).where(and(eq(runs.resumeId, resumes.id), or(eq(runs.layout, "original"), exists(drawn))));
  await tx.delete(resumes).where(and(eq(resumes.userId, userId), isNull(resumes.profileId), eq(resumes.status, "ready"), notExists(needed)));
}

export async function deleteResume(profileId: string): Promise<Result> {
  const u = await requireUser();
  return attempt(async () => {
    await db.transaction(async (tx) => {
      const [p] = await tx.select({ id: profiles.id }).from(profiles).where(and(eq(profiles.id, profileId), eq(profiles.userId, u.id))).for("update");
      if (!p) return;
      if (await isParsing(profileId, tx)) throw new UserError("Its new file is still being read. Try again in a minute.");
      await tx.delete(resumes).where(and(eq(resumes.profileId, profileId), eq(resumes.status, "failed")));
      await tx.delete(profiles).where(eq(profiles.id, profileId)); // its facts go too; jobs that used it ask for another
      await dropUnusedFiles(tx, u.id);
    });
    refreshProfiles();
    redirect("/profile");
  });
}

export async function saveContact(profileId: string, _: Result, form: FormData): Promise<Result> {
  const u = await requireUser();
  return attempt(async () => {
    const contact = {
      name: str(form, "name"), email: str(form, "email"), phone: str(form, "phone"), location: str(form, "location"),
      links: str(form, "links", 1000).split(/[\n,]+/).map((l) => l.trim()).filter(Boolean).slice(0, 8),
    };
    if (!contact.name) throw new UserError("Your name is needed at the top of the resume.");
    if (!/^\S+@\S+\.\S+$/.test(contact.email)) throw new UserError("That email address looks incomplete. Write it as name@example.com.");
    await db.update(profiles).set({ contact }).where(and(eq(profiles.id, profileId), eq(profiles.userId, u.id)));
    refreshProfiles();
  });
}

const META = ["org", "location", "start", "end", "group"] as const;
export async function saveFact(_: Result, form: FormData): Promise<Result> {
  const u = await requireUser();
  return attempt(async () => {
    const text = str(form, "text", 2000);
    if (!text) throw new UserError("Write something, or remove the line instead.");
    const id = str(form, "id");
    if (id) {
      const mine = and(eq(facts.id, id), eq(facts.userId, u.id));
      const [f] = await db.select().from(facts).where(mine);
      if (!f) throw new UserError("That line no longer exists.");
      const meta: FactMeta = { ...f.meta };
      delete meta.check;
      for (const k of META) if (form.has(k)) { const v = str(form, k); if (v) meta[k] = v; else delete meta[k]; }
      await db.update(facts).set({ text, meta, source: f.source === "confirmed" ? "confirmed" : "edited" }).where(mine);
    } else {
      const profileId = str(form, "profileId"), kind = str(form, "kind") as FactKind, parentId = str(form, "parentId") || null;
      if (!["bullet", "skill", "experience", "project", "education", "certification", "summary"].includes(kind)) throw new UserError("Unknown kind of line.");
      if (!(await ownProfile(u.id, profileId))) throw new UserError(GONE);
      if (parentId && !(await db.select({ id: facts.id }).from(facts).where(and(eq(facts.id, parentId), eq(facts.userId, u.id), eq(facts.profileId, profileId)))).length) throw new UserError("That position no longer exists.");
      if (kind === "bullet" && !parentId) throw new UserError("Choose a position for this line.");
      const meta: FactMeta = {};
      for (const k of META) { const v = str(form, k); if (v) meta[k] = v; }
      const [top] = await db.select({ n: max(facts.position) }).from(facts).where(eq(facts.userId, u.id));
      await db.insert(facts).values({ userId: u.id, profileId, kind, parentId, text, meta, source: "edited", position: (top?.n ?? 0) + 1 });
    }
    refreshProfiles();
  });
}

export async function deleteFact(id: string): Promise<Result> {
  const u = await requireUser();
  return attempt(async () => {
    await db.transaction(async (tx) => {
      // Skills confirmed under a position are shared with other resumes, so they outlive it.
      await tx.delete(facts).where(and(eq(facts.parentId, id), eq(facts.userId, u.id), ne(facts.source, "confirmed")));
      await tx.delete(facts).where(and(eq(facts.id, id), eq(facts.userId, u.id)));
    });
    refreshProfiles();
  });
}

async function startAnalysis(id: string) {
  await enqueue(QUEUES.analyze, id).catch(async () => { await db.update(jobs).set({ status: "failed", error: QUEUE_DOWN }).where(eq(jobs.id, id)); });
}

export async function createJob(_: Result, form: FormData): Promise<Result> {
  const u = await requireUser();
  return attempt(async () => {
    const input = String(form.get("job") ?? "").trim();
    if (!input) throw new UserError("Paste a job description or a link.");
    const link = /^https?:\/\/\S+$/i.test(input) ? checkUrl(input).href : null;
    if (!link && input.length < MIN_CHARS) throw new UserError("That is too short to be a job description. Paste the full text, or a link that starts with https://.");
    if (!link && input.length > MAX_CHARS) throw new UserError("That is longer than a job description. Paste only the posting itself.");
    const mine = await listProfiles(u.id);
    if (!mine.length) throw new UserError("Upload your resume on the Profile page first.");
    const picked = str(form, "resume");
    const profileId = mine.length === 1 && !picked ? mine[0]!.id : mine.find((p) => p.id === picked)?.id;
    if (!profileId) throw new UserError("Choose which resume to use.");
    const id = await withinLimit(u.id, "reads", async (tx) =>
      (await tx.insert(jobs).values({ userId: u.id, profileId, url: link, rawText: link ? "" : input }).returning({ id: jobs.id }))[0]!.id);
    await startAnalysis(id);
    redirect(`/applications/${id}`);
  });
}

/** Reads the job again, for a failed attempt or after profile changes. */
export async function recheckJob(id: string): Promise<Result> {
  const u = await requireUser();
  return attempt(async () => {
    const j = await ownJob(u.id, id);
    if (!j) throw new UserError("That application no longer exists.");
    if (!j.profileId) throw new UserError("Choose which resume to use for this job first.");
    await withinLimit(u.id, "reads", async (tx) => {
      const started = await tx.update(jobs).set({ status: "analyzing", error: null, queuedAt: new Date() }).where(and(eq(jobs.id, id), ne(jobs.status, "analyzing"))).returning({ id: jobs.id });
      if (!started.length) throw new UserError("This job is already being read. Reload the page.");
    });
    await startAnalysis(id);
    revalidatePath(`/applications/${id}`);
  });
}

/** Tailors this job from another resume from now on. The posting is kept and compared again. */
export async function chooseResume(jobId: string, _: Result, form: FormData): Promise<Result> {
  const u = await requireUser();
  return attempt(async () => {
    const p = await ownProfile(u.id, str(form, "resume"));
    if (!p) throw new UserError("Choose which resume to use.");
    await withinLimit(u.id, "reads", async (tx) => {
      const [j] = await tx.select({ profileId: jobs.profileId, status: jobs.status }).from(jobs).where(and(eq(jobs.id, jobId), eq(jobs.userId, u.id)));
      if (!j) throw new UserError("That application no longer exists.");
      if (j.profileId === p.id) throw new UserError("This job already uses that resume.");
      if (j.status === "analyzing") throw new UserError("This job is still being read. Try again in a minute.");
      const busy = await tx.select({ id: runs.id }).from(runs).where(and(eq(runs.jobId, jobId), inArray(runs.status, ["queued", "running"])));
      if (busy.length) throw new UserError("A resume is being written for this job. Wait until it is finished.");
      await tx.update(jobs).set({ profileId: p.id, gaps: null, status: "analyzing", error: null, queuedAt: new Date() }).where(eq(jobs.id, jobId));
    });
    await startAnalysis(jobId);
    revalidatePath(`/applications/${jobId}`);
  });
}

export async function startRun(jobId: string, _: Result, form: FormData): Promise<Result> {
  const u = await requireUser();
  return attempt(async () => {
    const job = await ownJob(u.id, jobId);
    if (job?.status !== "ready" || !job.gaps) throw new UserError("This job is not ready yet.");
    const p = job.profileId ? await ownProfile(u.id, job.profileId) : null;
    if (!p) throw new UserError("Choose which resume to use for this job first.");
    const layout = str(form, "layout");
    if (!isLayout(layout)) throw new UserError("Choose a look for the resume.");
    const [src] = p.resumeId ? await db.select({ kind: resumes.kind }).from(resumes).where(eq(resumes.id, p.resumeId)) : [];
    if (layout === "original" && src?.kind !== "docx") throw new UserError("Original layout needs a Word upload.");
    const underWay = async (on: Pick<Tx, "select">) =>
      (await on.select({ id: runs.id }).from(runs).where(and(eq(runs.jobId, jobId), inArray(runs.status, ["queued", "running"]))))[0]?.id;
    const already = await underWay(db);
    if (already) redirect(`/runs/${already}`);

    // Skills the user says they have are shared by all their resumes, for this job and later ones.
    const yes = job.gaps.questions.map((q, i) => ({ ...q, has: form.get(`gap.${i}`) === "yes", note: str(form, `note.${i}`), where: str(form, `where.${i}`) })).filter((q) => q.has);
    for (const q of yes) if (!q.note) throw new UserError(`Write a few words on how you used ${q.skill}, so the resume can say something true about it.`);
    const known = (await getSnapshot(u.id, p.id))!.facts;
    const add = yes.filter((q) => !known.some((f) => f.kind === "skill" && f.source === "confirmed" && f.text.toLowerCase() === q.skill.toLowerCase()));
    const last = Math.max(0, ...(await db.select({ n: facts.position }).from(facts).where(eq(facts.userId, u.id))).map((f) => f.n));
    if (add.length) await db.insert(facts).values(add.map((q, i) => {
      const at = known.find((f) => f.id === q.where && (f.kind === "experience" || f.kind === "project"));
      return { userId: u.id, kind: "skill" as const, source: "confirmed" as const, text: q.skill, meta: { note: q.note, ...(at ? { role: roleOf(at) } : {}) }, position: last + 1 + i, parentId: at?.id ?? null };
    }));
    const confirmedSkills = [...new Set([...job.confirmedSkills, ...yes.map((q) => q.skill)])];
    await db.update(jobs).set({ confirmedSkills }).where(eq(jobs.id, jobId));

    const snapshot = await getSnapshot(u.id, p.id);
    if (!snapshot) throw new UserError(GONE);
    const basis = { analysis: job.analysis!, gaps: job.gaps, confirmedSkills };
    const id = await withinLimit(u.id, "runs", async (tx) => {
      // The resume may have been switched in another tab while this form was open.
      const [now] = await tx.select({ profileId: jobs.profileId, status: jobs.status }).from(jobs).where(eq(jobs.id, jobId));
      if (now?.profileId !== p.id || now.status !== "ready") throw new UserError("This job changed in another tab. Reload the page.");
      // Asked again now that requests from this user take turns, so a double click starts one run.
      if (await underWay(tx)) throw new UserError("A resume is already being written for this job. Reload the page.");
      return (await tx.insert(runs).values({ userId: u.id, jobId, resumeId: p.resumeId, resumeName: p.name, basis, layout, snapshot }).returning({ id: runs.id }))[0]!.id;
    });
    await enqueue(QUEUES.generate, id).catch(async () => { await db.update(runs).set({ status: "failed", error: QUEUE_DOWN }).where(eq(runs.id, id)); });
    redirect(`/runs/${id}`);
  });
}

/** Changes or removes one line by hand. Reviews stay attached to the version the judges saw. */
export async function editLine(runId: string, versionId: string, lineId: string, text: string): Promise<Result> {
  const u = await requireUser();
  return attempt(async () => {
    const clean = text.replace(/\s+/g, " ").trim().slice(0, 1000);
    await db.transaction(async (tx) => {
      // Edits to one resume take turns, so two at once cannot undo each other.
      const [run] = await tx.select({ id: runs.id }).from(runs).where(and(eq(runs.id, runId), eq(runs.userId, u.id))).for("update");
      const v = run && (await chosenVersion(runId, tx));
      if (!v) throw new UserError("That resume no longer exists.");
      if (v.current.id !== versionId) throw new UserError("This resume changed in another tab. Reload the page.");
      if (!linesOf(v.current.content).some((l) => l.id === lineId)) throw new UserError("That line no longer exists.");
      const content = mapLines(v.current.content, (id, l) => (id !== lineId ? l : clean ? { ...l, text: clean } : null));
      await tx.update(versions).set({ chosen: false }).where(eq(versions.runId, runId));
      await tx.insert(versions).values({ runId, round: v.current.round + 1, origin: "edit", chosen: true, content, reviewedId: v.reviewed.id });
    });
    revalidatePath(`/runs/${runId}`);
  });
}

export async function deleteJob(id: string): Promise<Result> {
  const u = await requireUser();
  return attempt(async () => {
    await db.transaction(async (tx) => {
      await tx.delete(jobs).where(and(eq(jobs.id, id), eq(jobs.userId, u.id)));
      await dropUnusedFiles(tx, u.id);
    });
    redirect("/applications");
  });
}

export async function deleteAccount(_: Result, form: FormData): Promise<Result> {
  const u = await requireUser();
  if (str(form, "email").toLowerCase() !== u.email.toLowerCase()) return { error: "Type your account email exactly to confirm." };
  return attempt(async () => {
    await db.delete(user).where(eq(user.id, u.id)); // everything else is removed with it
    redirect("/sign-up");
  });
}

export async function signOut() {
  await auth.api.signOut({ headers: await headers() });
  redirect("/sign-in");
}
