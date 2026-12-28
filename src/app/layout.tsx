import "./globals.css";
import type { Metadata } from "next";
import { Instrument_Sans } from "next/font/google";
import { connection } from "next/server";
import { Nav } from "@/components/nav";
import { AI } from "@/lib/ai/config";
import { currentUser } from "@/lib/auth";

// Downloaded at build time and served from here, so visitors' browsers never contact Google.
const body = Instrument_Sans({ subsets: ["latin"], variable: "--font-instrument" });

export const metadata: Metadata = {
  title: { default: "Hedwig", template: "%s, Hedwig" },
  robots: { index: false, follow: false }, // everything here is private
  description: "Fits your resume to one job at a time and checks every line against your own experience.",
};

export default async function Layout({ children }: LayoutProps<"/">) {
  await connection();
  const user = await currentUser();
  return (
    <html lang="en" className={body.variable}>
      <body>
        <a className="skip" href="#content">Skip to content</a>
        {AI.sample && <aside className="notice" aria-label="Sample mode"><span className="container">Sample mode: answers are canned, not from a real AI. Set AI_MODE to cli or live for real results.</span></aside>}
        <Nav signedIn={!!user} />
        <div id="content" tabIndex={-1}>{children}</div>
      </body>
    </html>
  );
}
