import { and, desc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { deleteJob, recheckJob, startRun } from "@/app/actions";
import { Confirm, Refresh, RunButton } from "@/components/forms";
import { TailorForm } from "@/components/tailor-form";
import { db, profiles, resumes, runs } from "@/db";
import { ownJob } from "@/lib/access";
import { requireUser } from "@/lib/auth";
import { getSnapshot } from "@/lib/profile";
import { TEMPLATES } from "@/lib/resume/templates";
import { TEMPLATE_IDS } from "@/lib/resume/types";

export const metadata: Metadata = { title: "Job" };
const STATUS = { covered: "In your profile", partial: "Partly", missing: "Not in your profile" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  const j = await ownJob(u.id, (await params).id);
  if (!j) notFound();
  const remove = <Confirm label="Delete application" question="Delete this job and its resumes?" yes="Delete" action={deleteJob.bind(null, j.id)} />;

  if (j.status === "analyzing") return (
    <main className="container page"><Refresh />
      <div className="page__head"><div><h1>Reading the job</h1><p>Finding what it asks for and comparing that with your profile. This takes about a minute.</p></div></div>
      <div className="row" role="status"><span className="spin" /> Working</div>
    </main>
  );
  if (j.status === "failed" || !j.analysis || !j.gaps) return (
    <main className="container page"><div className="stack page--narrow">
      <h1>This job could not be read</h1>
      <div className="problem" role="alert"><p>{j.error}</p></div>
      <div className="row"><Link className="btn btn--primary" href="/applications/new">Paste the description</Link><RunButton label="Try again" busy="Starting" action={recheckJob.bind(null, j.id)} />{remove}</div>
    </div></main>
  );
  const a = j.analysis, gaps = j.gaps;
  const snap = await getSnapshot(u.id);
  const [p] = await db.select({ kind: resumes.kind }).from(profiles).leftJoin(resumes, eq(resumes.id, profiles.resumeId)).where(eq(profiles.userId, u.id));
  const past = await db.select({ id: runs.id, status: runs.status, createdAt: runs.createdAt }).from(runs).where(and(eq(runs.jobId, j.id), eq(runs.userId, u.id))).orderBy(desc(runs.createdAt));
  const when = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" });
  const said = new Set(j.confirmedSkills.map((s) => s.toLowerCase()));
  return (
    <main className="container page">
      <div className="page__head">
        <div><h1>{a.title || "This job"}</h1><p>{[a.company, a.location, a.seniority].filter(Boolean).join(", ")}</p></div>
        {remove}
      </div>
      {past.length > 0 && (
        <section className="stack"><h2>Resumes for this job</h2>
          <ul className="facts">{past.map((r) => <li key={r.id}><Link href={`/runs/${r.id}`}>{r.status === "done" ? "Resume" : r.status === "failed" ? "Failed attempt" : "In progress"} from {when.format(r.createdAt)}</Link></li>)}</ul>
        </section>
      )}
      <section className="stack">
        <div><h2>What the job asks for</h2><p>{a.focus}</p></div>
        <table className="table">
          <thead><tr><th scope="col">Requirement</th><th scope="col">You</th></tr></thead>
          <tbody>{a.requirements.map((r) => {
            const m = gaps.matches.find((x) => x.requirementId === r.id);
            const yes = r.keywords.some((k) => said.has(k.toLowerCase()));
            return <tr key={r.id}><td>{r.text}{r.importance === "nice" && <div className="quiet">Nice to have</div>}</td><td><span className={m?.status === "covered" || yes ? "tag" : "tag tag--grey"}>{yes ? "Confirmed by you" : STATUS[m?.status ?? "missing"]}</span></td></tr>;
          })}</tbody>
        </table>
        <div className="row"><span className="quiet">Something wrong, or changed your profile?</span><RunButton label="Read the job again" busy="Starting" action={recheckJob.bind(null, j.id)} />{j.url && <a className="quiet" href={j.url} target="_blank" rel="noreferrer">Open the posting</a>}</div>
      </section>
      <TailorForm action={startRun.bind(null, j.id)} questions={gaps.questions} confirmed={j.confirmedSkills} canKeep={p?.kind === "docx"}
        roles={(snap?.facts ?? []).filter((f) => f.kind === "experience" || f.kind === "project").map((f) => ({ id: f.id, label: [f.text, f.meta.org].filter(Boolean).join(", ") }))}
        looks={TEMPLATE_IDS.map((id) => ({ id, name: TEMPLATES[id].name, about: TEMPLATES[id].about }))} />
    </main>
  );
}
