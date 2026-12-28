import { eq } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Check, Open } from "@/components/icons";
import { EditableLine, Lines, Preview, Progress } from "@/components/run";
import { WorkerNotice } from "@/components/worker-notice";
import { db, renders, resumes } from "@/db";
import { chosenVersion, ownJob, ownRun } from "@/lib/access";
import { roleLine } from "@/lib/ai/format";
import { codeTruthFindings, JUDGE_NAMES, JUDGES, keywordTargets, linesOf, type Finding, type IdLine } from "@/lib/ai/judging";
import { requireUser } from "@/lib/auth";
import { TEMPLATES } from "@/lib/resume/templates";
import { TEMPLATE_IDS } from "@/lib/resume/types";

export const metadata: Metadata = { title: "Tailored resume" };

/** Findings under the line they are about, so a line with several is quoted once. */
function byLine(findings: Finding[]) {
  const by = new Map<string, Finding[]>();
  for (const f of findings) by.set(f.lineId, [...(by.get(f.lineId) ?? []), f]);
  return [...by];
}

const isSame = (from: string[], text: string) => from.length === 1 && from[0] === text;

/** What a line was written from. Says nothing when the words are the same, because the page says that once for all lines. */
function Source({ from, text, warning, named }: { from: string[]; text: string; warning?: string; named?: boolean }) {
  const show = from.length > 0 && !isSame(from, text);
  return (
    <>
      {warning && <p className="help help--error">{named && `${text}: `}{warning}</p>}
      {show && <p className="source">{named && !from[0]!.startsWith(text) ? `${text}, from: ` : "From: "}{from.map((f, i) => <span key={i}>{i > 0 && ", and "}<mark>{f}</mark></span>)}</p>}
    </>
  );
}

export default async function Page({ params }: PageProps<"/runs/[id]">) {
  const u = await requireUser();
  const run = await ownRun(u.id, (await params).id);
  const job = run && (await ownJob(u.id, run.jobId));
  if (!run || !job) notFound();
  const name = [job.analysis?.title, job.analysis?.company].filter(Boolean).join(", ");
  const back = <Link href={`/applications/${job.id}`}>Back to the job</Link>;

  if (run.status === "queued" || run.status === "running") return (
    <main className="container page"><div className="stack narrow">
      <div className="page__head"><div><h1>Tailoring your resume</h1><p>For {name}. This takes a few minutes. What needs work goes back to the writer, twice at most. You can leave and find it under Applications.</p></div></div>
      <WorkerNotice />
      <div className="panel"><Progress id={run.id} initial={run.progress} /></div>
    </div></main>
  );
  const v = run.status === "done" ? await chosenVersion(run.id) : null;
  if (!v) return (
    <main className="container page"><div className="stack narrow">
      <div><h1>No resume was made</h1>{name && <p>For {name}.</p>}</div>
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

  const sources = (l: IdLine) => l.factIds.flatMap((id) => {
    const f = byId.get(id);
    return f ? [`${["experience", "project"].includes(f.kind) ? roleLine(f).replaceAll(" | ", ", ") : f.text}${f.meta.note ? `: ${f.meta.note}` : ""}`] : [];
  });
  const same = lines.filter((l) => isSame(sources(l), l.text)).length;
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
        <Preview id={run.id} version={v.current.id} layouts={layouts} initial={run.layout} />
        <div className="stack stack--wide">
          <section className="panel">
            <h2>What the judges said</h2>
            {edited && <p className="quiet">You have edited this resume since. These scores are for the version before your edits.</p>}
            <div style={{ marginTop: "var(--space-xs)" }}>
              {reviews.map((r) => (
                <details className="judge" key={r.id} open={!r.passed}>
                  <summary>{r.passed ? <Check label="Passed" /> : <Open label="Not passed" />}<span><span className="judge__name">{JUDGES[r.judge].label}</span><br /><span className="quiet">{JUDGES[r.judge].checks}</span></span><span className="judge__score"><strong>{r.score}</strong><br /><span className="quiet">needs {JUDGES[r.judge].pass}</span></span></summary>
                  <div className="judge__body">
                    <p>{r.summary}</p>
                    {byLine(r.findings).map(([lineId, found]) => {
                      const quote = reviewedText.get(lineId);
                      return (
                        <div key={lineId}>
                          {quote && (lines.some((l) => l.id === lineId) ? <a className="quote" href={`#line-${lineId}`}>{quote}</a> : <span className="quote">{quote}</span>)}
                          <ul>{found.map((f, i) => <li key={i}>{f.issue} {f.suggestion}</li>)}</ul>
                        </div>
                      );
                    })}
                  </div>
                </details>
              ))}
            </div>
            <p className="quiet">Every employer&rsquo;s ATS ranks differently, so no score can promise a pass.</p>
          </section>
          {missing.length > 0 && <section className="panel"><h2>Required, and not on your resume</h2><p>{missing.join(", ")}. Nothing in your profile supports {missing.length === 1 ? "it" : "them"}. If you do have {missing.length === 1 ? "it" : "one"}, go back to the job and say so.</p></section>}
          {notes.length > 0 && <section className="panel"><h2>About your original layout</h2><ul className="rows">{notes.map((n) => <li key={n}>{n}</li>)}</ul></section>}
          <section className="panel">
            <h2>Where every line comes from</h2>
            <p>Read this before you send it. You should be able to talk about each line in an interview.</p>
            <p className="quiet" style={{ marginTop: "var(--space-xs)" }}>{same === lines.length ? "Every line is" : `${same} of ${lines.length} lines are`} word for word from your profile.{same < lines.length && " The others show what they were written from."}</p>
            <Lines all={lines.length} flagged={lines.filter((l) => warnings.has(l.id)).length}>
            {groups.map((g, gi) => (
              <div className="owner" key={gi}>
                <h3>{g.title}</h3>
                {g.title === "Skills" ? (
                  <>
                    <div className="chips" style={{ marginTop: "var(--space-xs)" }}>{g.lines.map((l) => <EditableLine key={l.id} runId={run.id} versionId={v.current.id} lineId={l.id} text={l.text} chip warn={warnings.has(l.id)} anchor={`line-${l.id}`} />)}</div>
                    {g.lines.map((l) => <Source key={l.id} from={sources(l)} text={l.text} warning={warnings.get(l.id)} named />)}
                  </>
                ) : (
                  <ul className="lines">
                    {g.lines.map((l) => (
                      <li key={l.id} id={`line-${l.id}`} tabIndex={-1} data-check={warnings.has(l.id) || undefined}>
                        <EditableLine key={l.id} runId={run.id} versionId={v.current.id} lineId={l.id} text={l.text}><Source from={sources(l)} text={l.text} warning={warnings.get(l.id)} /></EditableLine>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
            </Lines>
          </section>
        </div>
      </div>
    </main>
  );
}
