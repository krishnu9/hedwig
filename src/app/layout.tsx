import "@fontsource-variable/schibsted-grotesk/index.css";
import "@fontsource-variable/instrument-sans/index.css";
import "@fontsource/dm-mono/500.css";
import "./globals.css";
import type { Metadata } from "next";
import { connection } from "next/server";
import { Nav } from "@/components/nav";
import { AI } from "@/lib/ai/config";
import { currentUser } from "@/lib/auth";

export const metadata: Metadata = {
  title: { default: "Resume Tailor", template: "%s, Resume Tailor" },
  robots: { index: false, follow: false }, // everything here is private
  description: "Fits your resume to one job at a time and checks every line against your own experience.",
};

export default async function Layout({ children }: { children: React.ReactNode }) {
  await connection();
  const user = await currentUser();
  return (
    <html lang="en">
      <body>
        <a className="skip" href="#content">Skip to content</a>
        {AI.sample && <p className="notice"><span className="container">Sample mode: answers are canned, not from a real AI. Set AI_MODE to cli or live for real results.</span></p>}
        <Nav signedIn={!!user} />
        <div id="content" tabIndex={-1}>{children}</div>
      </body>
    </html>
  );
}
