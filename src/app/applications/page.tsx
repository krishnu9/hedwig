import { desc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { db, jobs, profiles, runs } from "@/db";
import { requireUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Applications" };
const RUN = { queued: "Tailoring", running: "Tailoring", done: "Resume ready", failed: "Tailoring failed" };
const JOB = { analyzing: "Reading the job", ready: "Ready to tailor", failed: "Could not read the job" };

export default async function Page() {
  const u = await requireUser();
  const list = await db.select({ id: jobs.id, status: jobs.status, analysis: jobs.analysis, url: jobs.url, createdAt: jobs.createdAt, resume: profiles.name }).from(jobs).leftJoin(profiles, eq(profiles.id, jobs.profileId)).where(eq(jobs.userId, u.id)).orderBy(desc(jobs.createdAt)).limit(200);
  const all = await db.select({ id: runs.id, jobId: runs.jobId, status: runs.status }).from(runs).where(eq(runs.userId, u.id)).orderBy(desc(runs.createdAt));
  if (!list.length) return (
    <main className="container page"><div className="stack page--narrow">
      <h1>No applications yet</h1>
      <p>Each job you tailor for is kept here with its resume, so you can come back to it before an interview.</p>
      <div><Link className="btn btn--primary" href="/applications/new">Add your first job</Link></div>
    </div></main>
  );
  const day = new Intl.DateTimeFormat("en", { day: "numeric", month: "short", year: "numeric" });
  return (
    <main className="container page">
      <div className="page__head"><h1>Applications</h1><Link className="btn btn--primary" href="/applications/new">Add a job</Link></div>
      <table className="table table--jobs">
        <thead><tr><th scope="col">Job</th><th scope="col">Status</th><th scope="col">Added</th></tr></thead>
        <tbody>{list.map((j) => {
          const run = all.find((r) => r.jobId === j.id);
          return (
            <tr key={j.id}>
              <td><Link href={`/applications/${j.id}`}>{j.analysis?.title || (j.url ? new URL(j.url).hostname : "Pasted job")}</Link>{j.analysis?.company && <div className="quiet">{j.analysis.company}</div>}{j.resume && <div className="quiet">From {j.resume}</div>}</td>
              <td>{run ? <Link href={`/runs/${run.id}`}>{RUN[run.status]}</Link> : JOB[j.status]}</td>
              <td><time dateTime={j.createdAt.toISOString()}>{day.format(j.createdAt)}</time></td>
            </tr>
          );
        })}</tbody>
      </table>
    </main>
  );
}
