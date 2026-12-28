import { and, eq, gte, sql } from "drizzle-orm";
import type { Metadata } from "next";
import { deleteAccount, signOut } from "@/app/actions";
import { ActionForm, Field } from "@/components/forms";
import { PasswordForm } from "@/components/password-form";
import { db, usageEvents } from "@/db";
import { AI } from "@/lib/ai/config";
import { requireUser } from "@/lib/auth";
import { LIMITS } from "@/lib/profile";

export const metadata: Metadata = { title: "Account" };
export default async function Page() {
  const u = await requireUser();
  const used = await db.select({ kind: usageEvents.kind, n: sql<number>`count(*)::int` }).from(usageEvents)
    .where(and(eq(usageEvents.userId, u.id), gte(usageEvents.createdAt, sql`now() - interval '24 hours'`))).groupBy(usageEvents.kind);
  const n = (k: string) => used.find((x) => x.kind === k)?.n ?? 0;
  return (
    <main className="container page"><div className="stack stack--wide">
      <div className="page__head"><div><h1>Account</h1><p>{u.email}</p></div><form action={signOut}><button className="btn" type="submit">Sign out</button></form></div>
      <div className="panel">
      <section className="setting"><h2>Used in the last 24 hours</h2>
        <dl className="use">
          <div><dt>Tailored resumes</dt><dd className="num">{n("runs")} of {LIMITS.runs}</dd></div>
          <div><dt>Uploads and job postings</dt><dd className="num">{n("reads")} of {LIMITS.reads}</dd></div>
        </dl>
      </section>
      <section className="setting"><div><h2>Change your password</h2>
        <p>Other devices are signed out.</p></div>
        <PasswordForm />
      </section>
      <section className="setting"><h2>Your data</h2>
        <p>Your files, profile and applications are stored in this app&rsquo;s database. Resume and job text is sent to {AI.mode === "cli" ? "Claude, made by Anthropic, to do the work, through the Claude account signed in on this computer. How long Anthropic keeps it depends on that account\u2019s privacy settings." : "Gemini, made by Google, to do the work. What Google may do with it, and how long it is kept, depends on whether this app\u2019s Gemini key is on the paid or the free plan."}</p>
      </section>
      <section className="setting"><div><h2>Delete your account</h2>
        <p>This removes your resume, profile and every application from the app at once. It cannot be undone.</p></div>
        <ActionForm action={deleteAccount} submit="Delete my account" busy="Deleting" quiet><Field label="Type your account email to confirm" name="email" type="email" autoComplete="off" required /></ActionForm>
      </section>
      </div>
    </div></main>
  );
}
