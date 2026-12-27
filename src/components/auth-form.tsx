"use client";
import { createAuthClient } from "better-auth/react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Field } from "./forms";

const client = createAuthClient();

export function AuthForm({ mode }: { mode: "in" | "up" }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const v = (k: string) => String(f.get(k) ?? "").trim();
    setBusy(true); setError("");
    const password = String(f.get("password") ?? "");
    const r = mode === "in"
      ? await client.signIn.email({ email: v("email"), password })
      : await client.signUp.email({ email: v("email"), password, name: v("name") }, { headers: { "x-invite-code": v("invite") } });
    if (r.error) { setError(r.error.message ?? "That did not go through. Try again."); setBusy(false); return; }
    router.push(mode === "in" ? "/applications" : "/profile");
    router.refresh();
  }
  return (
    <form className="stack" method="post" onSubmit={submit}>
      {mode === "up" && <Field label="Your name" name="name" autoComplete="name" required />}
      <Field label="Email" name="email" type="email" autoComplete="email" required />
      <Field label="Password" name="password" type="password" minLength={mode === "up" ? 10 : undefined} autoComplete={mode === "in" ? "current-password" : "new-password"} required help={mode === "up" ? "At least 10 characters" : undefined} />
      {mode === "up" && <Field label="Invite code" name="invite" autoComplete="off" required help="From the person who runs this app" />}
      <div className="row"><button className="btn btn--primary" type="submit" disabled={busy} aria-busy={busy}>{mode === "in" ? "Sign in" : "Create account"}</button></div>
      <p className="help help--error" role="alert">{error}</p>
    </form>
  );
}
