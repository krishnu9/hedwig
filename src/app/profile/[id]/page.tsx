import { desc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { deleteResume, renameResume, saveContact } from "@/app/actions";
import { AddFact, FactRow } from "@/components/facts";
import { ActionForm, Confirm, Field, Refresh } from "@/components/forms";
import { Upload } from "@/components/upload";
import { WorkerNotice } from "@/components/worker-notice";
import { db, resumes } from "@/db";
import { ownProfile } from "@/lib/access";
import { requireUser } from "@/lib/auth";
import { getSnapshot, NAME_MAX } from "@/lib/profile";
import type { FactKind } from "@/lib/resume/types";

export const metadata: Metadata = { title: "Resume" };

const GROUPS: { kind: FactKind; title: string; add: string }[] = [
  { kind: "summary", title: "Summary", add: "Add a summary" }, { kind: "experience", title: "Experience", add: "Add a position" },
  { kind: "project", title: "Projects", add: "Add a project" }, { kind: "skill", title: "Skills", add: "Add a skill" },
  { kind: "education", title: "Education", add: "Add education" }, { kind: "certification", title: "Certifications", add: "Add a certification" },
];

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  const p = await ownProfile(u.id, (await params).id);
  const snap = p && (await getSnapshot(u.id, p.id));
  if (!p || !snap) notFound();
  const [latest] = await db.select({ status: resumes.status, error: resumes.error, filename: resumes.filename }).from(resumes).where(eq(resumes.profileId, p.id)).orderBy(desc(resumes.createdAt)).limit(1);
  const back = <Link href="/profile">All resumes</Link>;

  if (latest?.status === "parsing") return (
    <main className="container page"><Refresh />
      <div className="page__head"><div><h1>Reading the new file</h1><p>For {p.name}. This takes about a minute. You can leave this page.</p></div>{back}</div>
      <WorkerNotice />
      <div className="row" role="status"><span className="spin" /> {latest.filename}</div>
    </main>
  );
  const k = snap.contact;
  const flagged = snap.facts.filter((f) => f.meta.check).length;
  return (
    <main className="container page">
      <div className="page__head">
        <div><h1>{p.name}</h1><p>Resumes tailored from this one only use what is written here. Correct anything that is wrong and add what is missing.</p></div>
        {back}
      </div>
      {latest?.status === "failed" && <div className="problem" role="alert"><p>{latest.filename} could not be used. {latest.error}</p></div>}
      {flagged > 0 && <p>{flagged === 1 ? "One line is" : `${flagged} lines are`} marked for you to check, because the wording differs from your file.</p>}
      <section className="stack page--narrow">
        <h2>Resume name</h2>
        <ActionForm action={renameResume.bind(null, p.id)} submit="Save name" busy="Saving" quiet>
          <Field label="Name of this resume" name="title" defaultValue={p.name} maxLength={NAME_MAX} help="Only you see this" required />
        </ActionForm>
      </section>
      <section className="stack">
        <h2>Contact details</h2>
        <p>These belong to this resume only.</p>
        <ActionForm action={saveContact.bind(null, p.id)} submit="Save contact details" busy="Saving" quiet>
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
                    <FactRow fact={f} childCount={kids.filter((c) => c.source !== "confirmed").length} />
                    {(f.kind === "experience" || f.kind === "project") && (
                      <div style={{ paddingLeft: "var(--space-lg)", paddingTop: "var(--space-xs)" }}>
                        <ul className="facts">{kids.map((c) => <li key={c.id}><FactRow fact={c} /></li>)}</ul>
                        <AddFact profileId={p.id} kind="bullet" parentId={f.id} label="Add a line here" />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            {(g.kind !== "summary" || !rows.length) && <div><AddFact profileId={p.id} kind={g.kind} label={g.add} /></div>}
          </section>
        );
      })}
      <section className="stack page--narrow">
        <h2>Replace this resume&rsquo;s file</h2>
        <p>This replaces everything above except skills you confirmed while tailoring. Your other resumes are not affected.</p>
        <Upload profileId={p.id} submit="Replace file" />
      </section>
      <section className="stack page--narrow">
        <h2>Delete this resume</h2>
        <p>Resumes you already tailored from it are kept. Jobs that use it will ask you to choose another.</p>
        <div><Confirm label="Delete resume" question={`Delete ${p.name}?`} yes="Delete" action={deleteResume.bind(null, p.id)} /></div>
      </section>
    </main>
  );
}
