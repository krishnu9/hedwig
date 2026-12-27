import { desc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { saveContact, uploadResume } from "@/app/actions";
import { AddFact, FactRow } from "@/components/facts";
import { ActionForm, Field, Refresh } from "@/components/forms";
import { db, resumes } from "@/db";
import { requireUser } from "@/lib/auth";
import { getSnapshot } from "@/lib/profile";
import type { FactKind } from "@/lib/resume/types";

export const metadata: Metadata = { title: "Profile" };

const GROUPS: { kind: FactKind; title: string; add: string }[] = [
  { kind: "summary", title: "Summary", add: "Add a summary" }, { kind: "experience", title: "Experience", add: "Add a position" },
  { kind: "project", title: "Projects", add: "Add a project" }, { kind: "skill", title: "Skills", add: "Add a skill" },
  { kind: "education", title: "Education", add: "Add education" }, { kind: "certification", title: "Certifications", add: "Add a certification" },
];

function Upload({ again }: { again?: boolean }) {
  return (
    <ActionForm action={uploadResume} submit={again ? "Replace resume" : "Read my resume"} busy="Uploading" quiet={again}>
      <div className="field">
        <label htmlFor="file">Resume file</label>
        <input className="input" id="file" name="file" type="file" required accept=".docx,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" />
        <span className="quiet">Word (.docx) or PDF, up to 5 MB. Only Word files can keep their original layout.</span>
      </div>
    </ActionForm>
  );
}

export default async function Page() {
  const u = await requireUser();
  const [latest] = await db.select({ status: resumes.status, error: resumes.error, filename: resumes.filename }).from(resumes).where(eq(resumes.userId, u.id)).orderBy(desc(resumes.createdAt)).limit(1);
  const snap = await getSnapshot(u.id);
  const parsing = latest?.status === "parsing";
  const failed = latest?.status === "failed" && <div className="problem" role="alert"><p>{latest.filename} could not be used. {latest.error}</p></div>;

  if (parsing) return (
    <main className="container page"><Refresh />
      <div className="page__head"><div><h1>Reading your resume</h1><p>This takes about a minute. You can leave this page.</p></div></div>
      <div className="row" role="status"><span className="spin" /> {latest.filename}</div>
    </main>
  );
  if (!snap) return (
    <main className="container page">
      <div className="stack page--narrow">
        <h1>Start with your current resume</h1>
        <p>It is read once and saved as your profile. Every tailored resume is written from it, so the fuller it is, the better.</p>
        {failed}
        <Upload />
      </div>
    </main>
  );
  const k = snap.contact;
  const flagged = snap.facts.filter((f) => f.meta.check).length;
  return (
    <main className="container page">
      <div className="page__head">
        <div><h1>Your profile</h1><p>Tailored resumes only use what is written here. Correct anything that is wrong and add what is missing.</p></div>
        <Link className="btn btn--primary" href="/applications/new">Tailor to a job</Link>
      </div>
      {failed}
      {flagged > 0 && <p>{flagged === 1 ? "One line is" : `${flagged} lines are`} marked for you to check, because the wording differs from your file.</p>}
      <section className="stack">
        <h2>Contact details</h2>
        <ActionForm action={saveContact} submit="Save contact details" busy="Saving" quiet>
          <div className="grid2">
            <Field label="Name" name="name" defaultValue={k.name} autoComplete="name" required />
            <Field label="Email" name="email" type="email" defaultValue={k.email} autoComplete="email" required />
            <Field label="Phone" name="phone" type="tel" defaultValue={k.phone} autoComplete="tel" />
            <Field label="Location" name="location" defaultValue={k.location} />
          </div>
          <Field label="Links" name="links" defaultValue={k.links.join(", ")} help="Separate with commas" />
        </ActionForm>
      </section>
      {GROUPS.map((g) => {
        const rows = snap.facts.filter((f) => f.kind === g.kind && (g.kind !== "skill" || !f.parentId));
        return (
          <section className="stack" key={g.kind}>
            <h2>{g.title}</h2>
            <ul className="facts">
              {rows.map((f) => {
                const kids = snap.facts.filter((c) => c.parentId === f.id);
                return (
                  <li key={f.id}>
                    <FactRow fact={f} childCount={kids.length} />
                    {(f.kind === "experience" || f.kind === "project") && (
                      <div style={{ paddingLeft: "var(--space-lg)", paddingTop: "var(--space-xs)" }}>
                        <ul className="facts">{kids.map((c) => <li key={c.id}><FactRow fact={c} /></li>)}</ul>
                        <AddFact kind="bullet" parentId={f.id} label="Add a line here" />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            {(g.kind !== "summary" || !rows.length) && <div><AddFact kind={g.kind} label={g.add} /></div>}
          </section>
        );
      })}
      <section className="stack page--narrow">
        <h2>Upload a newer resume</h2>
        <p>This replaces everything above except skills you confirmed while tailoring.</p>
        <Upload again />
      </section>
    </main>
  );
}
