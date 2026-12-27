import type { Fact, FactsSnapshot, ResumeContent } from "@/lib/resume/types";
import type { JobAnalysis } from "./schemas";
import { linesOf } from "./judging";

const dates = (f: Fact) => [f.meta.start, f.meta.end].filter(Boolean).join(" to ");
export const roleLine = (f: Fact) => [f.text, f.meta.org, f.meta.location, dates(f)].filter(Boolean).join(" | ");

/** The profile as the agents read it: every fact on its own line behind its id. */
export function factsText(snap: FactsSnapshot): string {
  const kids = (id: string) => snap.facts.filter((f) => f.parentId === id);
  const extra = (f: Fact) => (f.meta.note ? ` (the user says: ${f.meta.note})` : "");
  const line = (f: Fact, pad = "") => `${pad}[${f.id}] ${f.kind}: ${["experience", "project", "education"].includes(f.kind) ? roleLine(f) : f.text}${extra(f)}`;
  return snap.facts.filter((f) => !f.parentId).flatMap((f) => [line(f), ...kids(f.id).map((k) => line(k, "  "))]).join("\n");
}

/** The resume as the judges read it. */
export function resumeText(c: ResumeContent, snap: FactsSnapshot, cites = false): string {
  const byId = new Map(snap.facts.map((f) => [f.id, f]));
  const out: string[] = [snap.contact.name];
  let head = "";
  const title = { headline: "Headline", summary: "Summary", skill: "Skills", experience: "Experience", project: "Projects" };
  let owner = "";
  for (const l of linesOf(c)) {
    if (l.section !== head) { head = l.section; out.push("", `# ${title[l.section]}`); }
    if (l.owner && l.owner !== owner) { owner = l.owner; const f = byId.get(l.owner); if (f) out.push(`## ${roleLine(f)}`); }
    out.push(`[${l.id}] ${l.text}${cites ? `   <- ${l.factIds.join(", ") || "no source"}` : ""}`);
  }
  for (const [kind, name] of [["education", "Education"], ["certification", "Certifications"]] as const) {
    const fs = snap.facts.filter((f) => f.kind === kind);
    if (fs.length) out.push("", `# ${name}`, ...fs.map(roleLine));
  }
  return out.join("\n");
}

/** Resume text without ids, for counting keywords. */
export function plainText(c: ResumeContent, snap: FactsSnapshot): string {
  return resumeText(c, snap).replace(/^\[[^\]]+\] /gm, "");
}

export function jobText(j: JobAnalysis): string {
  return [`Title: ${j.title}`, `Company: ${j.company}`, `Seniority: ${j.seniority}`, `Focus: ${j.focus}`, "Requirements:",
    ...j.requirements.map((r) => `[${r.id}] (${r.importance}) ${r.text}  keywords: ${r.keywords.join(", ")}`)].join("\n");
}
