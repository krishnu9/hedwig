import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/auth-form";
import { Specimen } from "@/components/specimen";
import { currentUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Sign up" };
export default async function Page() {
  if (await currentUser()) redirect("/");
  return (
    <main className="door">
      <div className="door__form stack stack--wide">
        <h1>Create your account</h1>
        <p>Next you upload your resume once. After that, each job only needs its posting.</p>
        <AuthForm mode="up" />
        <p className="quiet">Already have an account? <Link href="/sign-in">Sign in</Link></p>
      </div>
      <Specimen />
    </main>
  );
}
