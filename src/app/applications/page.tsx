import { desc, eq, inArray } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { Check, Missing, Open } from "@/components/icons";
import { db, jobs, profiles, runs } from "@/db";
import { requireUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Applications" };
const RUN = { queued: "Tailoring", running: "Tailoring", done: "Resume ready", failed: "Tailoring failed" };
const JOB = { analyzing: "Reading the job", ready: "Ready to tailor", failed: "Could not read the job" };

const stateIcon = (s: string) => (s === "done" ? <Check /> : s === "failed" ? <Open /> : s === "ready" ? <Missing /> : <span className="spin" />);

const PER_PAGE = 50;

export default async function Page({ searchParams }: PageProps<"/applications">) {
  const u = await requireUser();
  const page = Math.min(10_000, Math.max(1, Math.floor(Number((await searchParams).page)) || 1));
  const found = await db.select({ id: jobs.id, status: jobs.status, analysis: jobs.analysis, url: jobs.url, createdAt: jobs.createdAt, resume: profiles.name }).from(jobs).leftJoin(profiles, eq(profiles.id, jobs.profileId)).where(eq(jobs.userId, u.id)).orderBy(desc(jobs.createdAt), desc(jobs.id)).limit(PER_PAGE + 1).offset((page - 1) * PER_PAGE);
  const list = found.slice(0, PER_PAGE), more = found.length > PER_PAGE;
  const all = await db.select({ id: runs.id, jobId: runs.jobId, status: runs.status }).from(runs).where(inArray(runs.jobId, list.map((j) => j.id))).orderBy(desc(runs.createdAt));
  if (!list.length && page === 1) return (
    <main className="container page"><div className="stack narrow">
      <h1>No applications yet</h1>
      <p>Each job you tailor for is kept here with its resume, so you can come back to it before an interview.</p>
      <div><Link className="btn btn--primary" href="/applications/new">Add your first job</Link></div>
    </div></main>
  );
  const day = new Intl.DateTimeFormat("en", { day: "numeric", month: "short", year: "numeric" });
  return (
    <main className="container page">
      <div className="page__head"><h1>Applications</h1><Link className="btn btn--primary" href="/applications/new">Add a job</Link></div>
      <table className="jobs">
        <thead><tr><th scope="col">Job</th><th scope="col">Resume</th><th scope="col">Status</th><th scope="col">Added</th></tr></thead>
        <tbody>{list.map((j) => {
          const run = all.find((r) => r.jobId === j.id);
          return (
            <tr key={j.id}>
              <td><Link className="title-link" href={`/applications/${j.id}`}>{j.analysis?.title || (j.url ? new URL(j.url).hostname : "Pasted job")}</Link>{j.analysis?.company && <div>{j.analysis.company}</div>}</td>
              <td className="quiet">{j.resume && <><span className="jobs__from">From </span>{j.resume}</>}</td>
              <td><span className="state">{stateIcon(run?.status ?? j.status)}{run ? <Link href={`/runs/${run.id}`}>{RUN[run.status]}</Link> : JOB[j.status]}</span></td>
              <td className="quiet"><time dateTime={j.createdAt.toISOString()}>{day.format(j.createdAt)}</time></td>
            </tr>
          );
        })}</tbody>
      </table>
      {(page > 1 || more) && (
        <nav className="row" aria-label="Pages">
          {page > 1 && <Link className="btn" href={page === 2 ? "/applications" : `/applications?page=${page - 1}`}>Newer</Link>}
          {more && <Link className="btn" href={`/applications?page=${page + 1}`}>Older</Link>}
        </nav>
      )}
    </main>
  );
}
