import { and, desc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { chooseResume, deleteJob, recheckJob, startRun } from "@/app/actions";
import { ActionForm, Confirm, Refresh, ResumePicker, RunButton } from "@/components/forms";
import { TailorForm } from "@/components/tailor-form";
import { WorkerNotice } from "@/components/worker-notice";
import { db, runs } from "@/db";
import { ownJob } from "@/lib/access";
import { requireUser } from "@/lib/auth";
import { getSnapshot, listProfiles } from "@/lib/profile";
import { TEMPLATES } from "@/lib/resume/templates";
import { TEMPLATE_IDS } from "@/lib/resume/types";

export const metadata: Metadata = { title: "Job" };
const STATUS = { covered: "In this resume", partial: "Partly", missing: "Not in this resume" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  const j = await ownJob(u.id, (await params).id);
  if (!j) notFound();
  const remove = <Confirm label="Delete application" question="Delete this job and its resumes?" yes="Delete" action={deleteJob.bind(null, j.id)} />;

  if (j.status === "analyzing") return (
    <main className="container page"><Refresh />
      <div className="page__head"><div><h1>Reading the job</h1><p>Finding what it asks for and comparing that with your resume. This takes about a minute.</p></div></div>
      <WorkerNotice />
      <div className="row" role="status"><span className="spin" /> Working</div>
    </main>
  );
  const list = await listProfiles(u.id);
  const using = list.find((r) => r.id === j.profileId);
  const others = list.filter((r) => r.id !== j.profileId);
  const pick = others.length > 0 && (
    <ActionForm action={chooseResume.bind(null, j.id)} submit="Use this resume" busy="Switching" quiet>
      <ResumePicker resumes={others} label={using ? "Switch to" : "Resume to tailor from"} />
    </ActionForm>
  );
  const needed = !using && (
    <section className="stack page--narrow">
      <div><h2>Choose a resume for this job</h2><p>The one it used was deleted. {list.length ? "The job is compared with the one you pick." : "Upload one, then come back here to pick it."}</p></div>
      {pick || <div><Link className="btn btn--primary" href="/profile">Upload a resume</Link></div>}
    </section>
  );

  if (j.status === "failed" || !j.analysis || !j.gaps) return (
    <main className="container page"><div className="stack page--narrow">
      <h1>This job could not be read</h1>
      <div className="problem" role="alert"><p>{j.error}</p></div>
      {needed}
      <div className="row"><Link className="btn btn--primary" href="/applications/new">Paste the description</Link>{using && <RunButton label="Try again" busy="Starting" action={recheckJob.bind(null, j.id)} />}{remove}</div>
    </div></main>
  );
  const a = j.analysis, gaps = j.gaps;
  const snap = await getSnapshot(u.id, j.profileId);
  const past = await db.select({ id: runs.id, status: runs.status, createdAt: runs.createdAt, resumeName: runs.resumeName }).from(runs).where(and(eq(runs.jobId, j.id), eq(runs.userId, u.id))).orderBy(desc(runs.createdAt));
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
          <ul className="facts">{past.map((r) => <li key={r.id}><Link href={`/runs/${r.id}`}>{r.status === "done" ? "Resume" : r.status === "failed" ? "Failed attempt" : "In progress"} from {when.format(r.createdAt)}</Link>{r.resumeName && <div className="quiet">From {r.resumeName}</div>}</li>)}</ul>
        </section>
      )}
      {needed}
      {using && (
        <section className="stack page--narrow">
          <div><h2>Tailoring from {using.name}</h2><p><Link href={`/profile/${using.id}`}>Open this resume</Link></p></div>
          {pick && <details><summary style={{ cursor: "pointer", minHeight: 44, alignContent: "center" }}>Use a different resume</summary><div className="stack" style={{ paddingTop: "var(--space-sm)" }}><p>The job is compared again, which takes about a minute. Resumes already made stay as they are.</p>{pick}</div></details>}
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
        <div className="row">{using && <><span className="quiet">Something wrong, or changed your resume?</span><RunButton label="Read the job again" busy="Starting" action={recheckJob.bind(null, j.id)} /></>}{j.url && <a className="quiet" href={j.url} target="_blank" rel="noreferrer">Open the posting</a>}</div>
      </section>
      {using && <TailorForm key={using.id} action={startRun.bind(null, j.id)} questions={gaps.questions} confirmed={j.confirmedSkills} canKeep={using.kind === "docx"}
        roles={(snap?.facts ?? []).filter((f) => f.kind === "experience" || f.kind === "project").map((f) => ({ id: f.id, label: [f.text, f.meta.org].filter(Boolean).join(", ") }))}
        looks={TEMPLATE_IDS.map((id) => ({ id, name: TEMPLATES[id].name, about: TEMPLATES[id].about }))} />}
    </main>
  );
}
