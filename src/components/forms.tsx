"use client";
import { useRouter } from "next/navigation";
import { startTransition, useActionState, useEffect, useState, useTransition } from "react";
import type { Result } from "@/app/actions";

type Action = (prev: Result, form: FormData) => Promise<Result>;

/** A form that shows what went wrong, keeps what was typed, and waits visibly. */
export function ActionForm({ action, submit, busy, quiet, children, onDone, after }: {
  action: Action; submit: string; busy: string; quiet?: boolean; children?: React.ReactNode; onDone?: () => void; after?: React.ReactNode;
}) {
  const [state, run, pending] = useActionState(async (p: Result, f: FormData) => { const r = await action(p, f); if (r?.ok) onDone?.(); return r ?? {}; }, {});
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); startTransition(() => run(f)); }}>
      {children}
      <div className="row">
        <button className={quiet ? "btn" : "btn btn--primary"} type="submit" disabled={pending} aria-busy={pending}>{pending ? busy : submit}</button>
        {after}
      </div>
      <p className={state.error ? "help help--error" : "help"} role="status">{state.error ?? (state.ok ? "Saved." : "")}</p>
    </form>
  );
}

export function Field({ label, name, help, ...rest }: { label: string; name: string; help?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  const id = `f-${name}`;
  return <div className="field"><label htmlFor={id}>{label}</label><input className="input" id={id} name={name} aria-describedby={help ? `${id}-h` : undefined} {...rest} />{help && <span className="quiet" id={`${id}-h`}>{help}</span>}</div>;
}

export function ResumePicker({ resumes, chosen, label }: { resumes: { id: string; name: string }[]; chosen?: string; label: string }) {
  return (
    <div className="field"><label htmlFor="resume">{label}</label>
      <select className="input" id="resume" name="resume" defaultValue={chosen} required>{resumes.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
    </div>
  );
}

/** Asks once more in place before doing something that cannot be undone. */
export function Confirm({ label, question, yes, action }: { label: string; question: string; yes: string; action: () => Promise<Result | void> }) {
  const [asking, ask] = useState(false);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  if (!asking) return <button type="button" className="link" onClick={() => ask(true)}>{label}</button>;
  return (
    <span className="row" role="group" aria-label={question}>
      <span className="quiet">{error || question}</span>
      <button type="button" className="link" autoFocus disabled={pending} onClick={() => start(async () => { const r = await action(); if (r?.error) setError(r.error); else ask(false); })}>{yes}</button>
      <button type="button" className="link" disabled={pending} onClick={() => ask(false)}>Keep it</button>
    </span>
  );
}

export function RunButton({ label, busy, action }: { label: string; busy: string; action: () => Promise<Result> }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  return <span className="row"><button type="button" className="btn" disabled={pending} aria-busy={pending} onClick={() => start(async () => setError((await action()).error ?? ""))}>{pending ? busy : label}</button>{error && <span className="help help--error" role="alert">{error}</span>}</span>;
}

/** Re-reads the page from the server while background work is running. */
export function Refresh({ every = 2000 }: { every?: number }) {
  const router = useRouter();
  useEffect(() => { const t = setInterval(() => router.refresh(), every); return () => clearInterval(t); }, [router, every]);
  return null;
}
