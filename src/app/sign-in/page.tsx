import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/auth-form";
import { Specimen } from "@/components/specimen";
import { currentUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Sign in" };
export default async function Page() {
  if (await currentUser()) redirect("/");
  return (
    <main className="door">
      <div className="door__form stack stack--wide">
        <h1>Fit your resume to the job, truthfully</h1>
        <p>Paste a posting and get a resume written for it, using only what you have really done.</p>
        <AuthForm mode="in" />
        <p className="quiet">New here? <Link href="/sign-up">Create an account</Link> with your invite code.</p>
      </div>
      <Specimen />
    </main>
  );
}
