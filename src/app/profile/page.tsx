import { and, desc, eq, sql } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { Refresh } from "@/components/forms";
import { Upload } from "@/components/upload";
import { WorkerNotice } from "@/components/worker-notice";
import { db, facts, resumes } from "@/db";
import { requireUser } from "@/lib/auth";
import { listProfiles } from "@/lib/profile";

export const metadata: Metadata = { title: "Your resumes" };

export default async function Page() {
  const u = await requireUser();
  const list = await listProfiles(u.id);
  const uploads = await db.select({ id: resumes.id, profileId: resumes.profileId, status: resumes.status, error: resumes.error, filename: resumes.filename })
    .from(resumes).where(eq(resumes.userId, u.id)).orderBy(desc(resumes.createdAt));
  const reading = uploads.filter((r) => r.status === "parsing");
  const added = reading.filter((r) => !r.profileId);
  const last = uploads[0];
  const failed = last?.status === "failed" && !last.profileId && <div className="problem" role="alert"><p>{last.filename} could not be used. {last.error}</p></div>;

  if (!list.length && added.length) return (
    <main className="container page"><Refresh />
      <div className="page__head"><div><h1>Reading your resume</h1><p>This takes about a minute. You can leave this page.</p></div></div>
      <WorkerNotice />
      <div className="row" role="status"><span className="spin" /> {added[0]!.filename}</div>
    </main>
  );
  if (!list.length) return (
    <main className="container page">
      <div className="stack narrow">
        <h1>Start with your current resume</h1>
        <p>It is read once and saved. Every tailored resume is written from it, so the fuller it is, the better. You can add others later for different kinds of roles.</p>
        {failed}
        <div className="panel"><Upload submit="Read my resume" /></div>
      </div>
    </main>
  );
  const checks = await db.select({ id: facts.profileId, n: sql<number>`count(*)::int` }).from(facts)
    .where(and(eq(facts.userId, u.id), sql`${facts.meta}->>'check' = 'true'`)).groupBy(facts.profileId);
  const day = new Intl.DateTimeFormat("en", { day: "numeric", month: "short", year: "numeric" });
  return (
    <main className="container page">
      {reading.length > 0 && <Refresh />}
      <div className="page__head">
        <div><h1>Your resumes</h1><p>Keep one for each kind of role you apply to, and choose which to use when you add a job.</p></div>
        <Link className="btn btn--primary" href="/applications/new">Tailor to a job</Link>
      </div>
      {failed}
      {reading.length > 0 && <WorkerNotice />}
      <div className="split">
      <section className="panel"><ul className="rows">
        {list.map((p) => {
          const n = checks.find((c) => c.id === p.id)?.n ?? 0;
          return (
            <li key={p.id}>
              <div><Link className="title-link" href={`/profile/${p.id}`}>{p.name}</Link></div>
              <div className="quiet">{[p.filename, `added ${day.format(p.createdAt)}`].filter(Boolean).join(", ")}</div>
              {reading.some((r) => r.profileId === p.id) ? <div className="row quiet" role="status"><span className="spin" /> Reading its new file</div>
                : n > 0 && <span className="tag tag--check">{n === 1 ? "1 line to check" : `${n} lines to check`}</span>}
            </li>
          );
        })}
        {added.map((r) => <li key={r.id}><div className="row" role="status"><span className="spin" /> Reading {r.filename}</div><div className="quiet">This takes about a minute. You can leave this page.</div></li>)}
      </ul></section>
      <section className="panel stack split__side">
        <div><h2>Add another resume</h2>
        <p>The ones you have stay as they are. Skills you confirm while tailoring count for all of them.</p></div>
        <Upload submit="Add resume" />
      </section>
      </div>
    </main>
  );
}
