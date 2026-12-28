import { and, desc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { chooseResume, deleteJob, recheckJob, startRun } from "@/app/actions";
import { ActionForm, Confirm, Refresh, ResumePicker, RunButton } from "@/components/forms";
import { Check, Missing, Partly } from "@/components/icons";
import { Asks } from "@/components/asks";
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

export default async function Page({ params }: PageProps<"/applications/[id]">) {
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
    <section className="panel stack">
      <div><h2>Choose a resume for this job</h2><p>The one it used was deleted. {list.length ? "The job is compared with the one you pick." : "Upload one, then come back here to pick it."}</p></div>
      {pick || <div><Link className="btn btn--primary" href="/profile">Upload a resume</Link></div>}
    </section>
  );

  if (j.status === "failed" || !j.analysis || !j.gaps) return (
    <main className="container page"><div className="stack narrow">
      <div><h1>This job could not be read</h1>{j.url && <p>From {new URL(j.url).hostname}</p>}</div>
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
  const asks = a.requirements.map((r) => {
    const yes = r.keywords.some((k) => said.has(k.toLowerCase()));
    return { r, yes, status: yes ? "covered" as const : gaps.matches.find((x) => x.requirementId === r.id)?.status ?? "missing" };
  });
  const n = (status: keyof typeof STATUS) => asks.filter((x) => x.status === status).length;
  return (
    <main className="container page">
      <div className="page__head">
        <div><h1>{a.title || "This job"}</h1><p>{[a.company, a.location, a.seniority].filter(Boolean).join(", ")}</p></div>
        {remove}
      </div>
      {past.length > 0 && (
        <section className="panel"><h2>Resumes for this job</h2>
          <ul className="rows">{past.map((r) => <li key={r.id}><Link className="title-link" href={`/runs/${r.id}`}>{r.status === "done" ? "Resume" : r.status === "failed" ? "Failed attempt" : "In progress"} from {when.format(r.createdAt)}</Link>{r.resumeName && <div className="quiet">From {r.resumeName}</div>}</li>)}</ul>
        </section>
      )}
      <div className="split">
        <section className="panel stack split__side split__stay">
          <div><h2>What the job asks for</h2><p>{a.focus}</p>
            <p className="quiet num" style={{ marginTop: "var(--space-xs)" }}>{[[n("covered"), "covered"], [n("partial"), "partly"], [n("missing"), "missing"]].filter(([c]) => c).map((x) => x.join(" ")).join(", ")}</p>
            <Asks count={asks.length}>{asks.map(({ r, status, yes }) => (
              <li key={r.id}>{status === "covered" ? <Check /> : status === "partial" ? <Partly /> : <Missing />}<div>{r.text}<div className="quiet">{yes ? "Confirmed by you" : STATUS[status]}{r.importance === "nice" && ". Nice to have"}</div></div></li>
            ))}</Asks>
          </div>
          {using && <div><p className="quiet">Something wrong, or changed your resume?</p><div style={{ marginTop: "var(--space-xs)" }}><RunButton label="Read the job again" busy="Starting" action={recheckJob.bind(null, j.id)} /></div></div>}
          {j.url && <a className="quiet" href={j.url} target="_blank" rel="noreferrer">Open the posting</a>}
        </section>
        <div className="stack stack--wide">
          {needed}
          {using && (
            <section className="panel">
              <div className="row" style={{ justifyContent: "space-between" }}><h2>Tailoring from {using.name}</h2><Link className="quiet" href={`/profile/${using.id}`}>Open this resume</Link></div>
              {pick && <details className="more"><summary>Use a different resume</summary><div className="stack"><p>The job is compared again, which takes about a minute. Resumes already made stay as they are.</p>{pick}</div></details>}
            </section>
          )}
          {using && <TailorForm key={using.id} action={startRun.bind(null, j.id)} questions={gaps.questions} confirmed={j.confirmedSkills} canKeep={using.kind === "docx"}
            roles={(snap?.facts ?? []).filter((f) => f.kind === "experience" || f.kind === "project").map((f) => ({ id: f.id, label: [f.text, f.meta.org].filter(Boolean).join(", ") }))}
            looks={TEMPLATE_IDS.map((id) => ({ id, name: TEMPLATES[id].name, about: TEMPLATES[id].about }))} />}
        </div>
      </div>
    </main>
  );
}
