import type { Metadata } from "next";
import Link from "next/link";
import { createJob } from "@/app/actions";
import { ActionForm, ResumePicker } from "@/components/forms";
import { requireUser } from "@/lib/auth";
import { listProfiles, suggestedProfile } from "@/lib/profile";

export const metadata: Metadata = { title: "Add a job" };
export default async function Page() {
  const u = await requireUser();
  const list = await listProfiles(u.id);
  if (!list.length) return (
    <main className="container page"><div className="stack narrow">
      <h1>Your resume comes first</h1><p>Tailoring needs one to work from.</p>
      <div><Link className="btn btn--primary" href="/profile">Upload your resume</Link></div>
    </div></main>
  );
  return (
    <main className="container page"><div className="stack narrow">
      <h1>Which job is this for?</h1>
      <div className="panel"><ActionForm action={createJob} submit="Read this job" busy="Starting">
        <div className="field">
          <label htmlFor="job">Job description or link</label>
          <textarea className="input" id="job" name="job" rows={14} required aria-describedby="job-h" />
          <span className="quiet" id="job-h">Pasting the full text always works. LinkedIn often blocks links, so copy the text from there.</span>
        </div>
        {list.length > 1 && <ResumePicker resumes={list} chosen={await suggestedProfile(u.id, list)} label="Resume to tailor from" />}
      </ActionForm></div>
    </div></main>
  );
}
