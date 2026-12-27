import { eq } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Check, Open } from "@/components/icons";
import { EditableLine, Preview, Progress } from "@/components/run";
import { WorkerNotice } from "@/components/worker-notice";
import { db, renders, resumes } from "@/db";
import { chosenVersion, ownJob, ownRun } from "@/lib/access";
import { roleLine } from "@/lib/ai/format";
import { codeTruthFindings, JUDGE_NAMES, JUDGES, keywordTargets, linesOf, type IdLine } from "@/lib/ai/judging";
import { requireUser } from "@/lib/auth";
import { TEMPLATES } from "@/lib/resume/templates";
import { TEMPLATE_IDS } from "@/lib/resume/types";

export const metadata: Metadata = { title: "Tailored resume" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  const run = await ownRun(u.id, (await params).id);
  const job = run && (await ownJob(u.id, run.jobId));
  if (!run || !job) notFound();
  const name = [job.analysis?.title, job.analysis?.company].filter(Boolean).join(", ");
  const back = <Link href={`/applications/${job.id}`}>Back to the job</Link>;

  if (run.status === "queued" || run.status === "running") return (
    <main className="container page"><div className="stack page--narrow">
      <div className="page__head"><div><h1>Tailoring your resume</h1><p>For {name}. This takes a few minutes. You can leave and find it under Applications.</p></div></div>
      <WorkerNotice />
      <Progress id={run.id} initial={run.progress} />
    </div></main>
  );
  const v = run.status === "done" ? await chosenVersion(run.id) : null;
  if (!v) return (
    <main className="container page"><div className="stack page--narrow">
      <h1>No resume was made</h1>
      <div className="problem" role="alert"><p>{run.error ?? "This stopped unexpectedly. Try again."}</p></div>
      <div><Link className="btn btn--primary" href={`/applications/${job.id}`}>Go back and try again</Link></div>
    </div></main>
  );

  const byId = new Map(run.snapshot.facts.map((f) => [f.id, f]));
  const lines = linesOf(v.current.content);
  const warnings = new Map(codeTruthFindings(v.current.content, run.snapshot).map((f) => [f.lineId, f.issue]));
  const edited = v.current.id !== v.reviewed.id;
  const reviews = JUDGE_NAMES.flatMap((n) => v.reviews.find((r) => r.judge === n) ?? []);
  const passed = reviews.filter((r) => r.passed).length;
  const missing = run.basis ? keywordTargets(run.basis.analysis, run.basis.gaps, run.basis.confirmedSkills).unsupported : [];
  const [src] = run.resumeId ? await db.select({ kind: resumes.kind }).from(resumes).where(eq(resumes.id, run.resumeId)) : [];
  const notes = (await db.select({ notes: renders.notes, layout: renders.layout }).from(renders).where(eq(renders.versionId, v.reviewed.id))).find((r) => r.layout === "original")?.notes ?? [];
  const reviewedText = new Map(linesOf(v.reviewed.content).map((l) => [l.id, l.text]));
  const layouts = [...(src?.kind === "docx" ? [{ id: "original", name: "Original layout" }] : []), ...TEMPLATE_IDS.map((id) => ({ id, name: TEMPLATES[id].name }))];

  const groups: { title: string; lines: IdLine[] }[] = [];
  for (const l of lines) {
    const owner = l.owner ? byId.get(l.owner) : undefined;
    const title = owner ? roleLine(owner).replaceAll(" | ", ", ") : l.section === "skill" ? "Skills" : "Opening";
    if (groups.at(-1)?.title === title) groups.at(-1)!.lines.push(l); else groups.push({ title, lines: [l] });
  }
  return (
    <main className="container page">
      <div className="page__head">
        <div><h1>{name || "Tailored resume"}</h1><p>{passed} of {reviews.length} judges passed this resume after {v.drafts === 1 ? "one draft" : `${v.drafts} drafts`}.{run.resumeName && ` Written from ${run.resumeName}.`}</p></div>
        {back}
      </div>
      <div className="result">
        <div className="stack" style={{ gap: "var(--space-xl)" }}>
          <section>
            <h2>What the judges said</h2>
            {edited && <p className="quiet" style={{ paddingBlock: "var(--space-xs)" }}>You have edited this resume since. These scores are for the version before your edits.</p>}
            <div style={{ marginTop: "var(--space-sm)" }}>
              {reviews.map((r) => (
                <details className="judge" key={r.id} open={!r.passed}>
                  <summary>{r.passed ? <Check /> : <Open />}<span><span className="judge__name">{JUDGES[r.judge].label}</span><br /><span className="quiet">{JUDGES[r.judge].checks}</span></span><span className="judge__score">{r.score}<span className="visually-hidden"> out of 100, passes at {JUDGES[r.judge].pass}</span></span></summary>
                  <div className="judge__body">
                    <p>{r.summary}</p>
                    {r.findings.length > 0 && <ul>{r.findings.map((f, i) => <li key={i}>{reviewedText.get(f.lineId) && <span className="quiet">On &ldquo;{reviewedText.get(f.lineId)}&rdquo;: </span>}{f.issue} {f.suggestion}</li>)}</ul>}
                  </div>
                </details>
              ))}
            </div>
            <p className="quiet">Every employer&rsquo;s ATS ranks differently, so no score can promise a pass.</p>
          </section>
          {missing.length > 0 && <section className="stack"><h2>Required, and not on your resume</h2><p>{missing.join(", ")}. Nothing in your profile supports {missing.length === 1 ? "it" : "them"}. If you do have {missing.length === 1 ? "it" : "one"}, go back to the job and say so.</p></section>}
          {notes.length > 0 && <section className="stack"><h2>About your original layout</h2><ul className="facts">{notes.map((n) => <li key={n}>{n}</li>)}</ul></section>}
        </div>
        <Preview id={run.id} version={v.current.id} layouts={layouts} initial={run.layout} />
      </div>
      <section className="stack">
        <div><h2>Where every line comes from</h2><p>Read this before you send it. You should be able to talk about each line in an interview.</p></div>
        <div className="ledger">
          <div className="ledger__row ledger__row--head"><span>On the resume</span><span>In your profile</span></div>
          {groups.map((g, gi) => (
            <div key={gi}>
              <div className="ledger__owner">{g.title}</div>
              {g.lines.map((l) => (
                <div className="ledger__row" key={l.id}>
                  <div><EditableLine key={l.text} runId={run.id} versionId={v.current.id} lineId={l.id} text={l.text}>{warnings.has(l.id) && <span className="help help--error">{warnings.get(l.id)}</span>}</EditableLine></div>
                  <div>{l.factIds.map((id) => byId.get(id)).filter((f) => !!f).map((f) => <p key={f.id}>{["experience", "project"].includes(f.kind) ? roleLine(f).replaceAll(" | ", ", ") : f.text}{f.meta.note && `: ${f.meta.note}`}</p>)}</div>
                </div>
              ))}
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}
