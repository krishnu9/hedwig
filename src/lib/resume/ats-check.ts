import type { Finding, Review } from "@/lib/ai/judging";
import { linesOf } from "@/lib/ai/judging";
import { HEADINGS } from "./templates";
import type { FactsSnapshot, Layout, ResumeContent } from "./types";

const squash = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}+#@.]+/gu, "");

/** Reads the finished PDF's text the way an ATS would and checks that nothing was lost or shuffled. */
export function atsReview(pdfText: string, pages: number, c: ResumeContent, snap: FactsSnapshot, layout: Layout): Review {
  const text = squash(pdfText);
  const checks: { ok: boolean; f: Finding }[] = [];
  const check = (ok: boolean, issue: string, suggestion: string, lineId = "") => checks.push({ ok, f: { lineId, issue, suggestion, mustFix: true } });
  const has = (s: string | undefined) => !s || text.includes(squash(s));

  const k = snap.contact;
  check(!!k.email && has(k.email), "The email address cannot be read from the file.", "Add your email to your profile.");
  check(has(k.name), "Your name cannot be read from the file.", "Check your name in your profile.");
  check(has(k.phone), "The phone number cannot be read from the file.", "Check your phone number in your profile.");

  if (layout !== "original") {
    const rows = pdfText.split("\n").map((l) => l.trim().toLowerCase());
    const need = [c.experience.length && "experience", c.skills.length && "skills", snap.facts.some((f) => f.kind === "education") && "education"].filter(Boolean) as (keyof typeof HEADINGS)[];
    for (const s of need) check(rows.includes(HEADINGS[s].toLowerCase()), `The ${HEADINGS[s]} heading is not on its own line.`, "Use another template.");
  }

  let at = 0;
  for (const b of c.experience) {
    const f = snap.facts.find((x) => x.id === b.factId);
    if (!f) continue;
    const i = text.indexOf(squash(f.text), at);
    check(i >= 0, `"${f.text}" is missing or out of order.`, layout === "original" ? "Use a template for this job." : "Report this as a bug.");
    if (i >= 0) at = i;
    check(has(f.meta.org) && has(f.meta.start) && has(f.meta.end), `The employer or dates for "${f.text}" cannot be read.`, layout === "original" ? "Use a template for this job." : "Check the dates in your profile.");
  }
  // Original layouts report what they cannot hold as notes, so only template output must contain every line.
  if (layout !== "original") for (const l of linesOf(c)) check(has(l.text), "This line did not survive in the finished file.", "Remove unusual symbols.", l.id);
  const max = layout === "original" ? 3 : 2;
  check(pages <= max, `The resume runs to ${pages} pages.`, `Cut the least relevant bullets so it fits on ${max} pages.`);

  const failed = checks.filter((x) => !x.ok);
  return {
    judge: "ats", passed: failed.length === 0, score: Math.round((100 * (checks.length - failed.length)) / checks.length),
    findings: failed.map((x) => x.f),
    summary: failed.length ? `${failed.length} of ${checks.length} checks on the finished file failed.` : `All ${checks.length} checks on the finished file passed.`,
  };
}
