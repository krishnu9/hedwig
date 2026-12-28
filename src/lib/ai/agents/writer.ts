import type { FactsSnapshot, ResumeContent } from "@/lib/resume/types";
import { callAgent, type Usage } from "../client";
import { AI } from "../config";
import { factsText, jobText, resumeText } from "../format";
import { type findingsToFix, mapLines, yearsOfExperience } from "../judging";
import { DraftResume, type JobAnalysis } from "../schemas";
import * as sample from "../sample";
import { DATA_RULE } from "./readers";

export type WriterInput = { job: JobAnalysis; snap: FactsSnapshot; targets: { supported: string[]; unsupported: string[] } };

const RULES = `Truth comes first. Every line must be fully supported by the facts it cites in factIds:
- Cite the ids that back the line. A line you cannot back does not belong.
- Never add a tool, number, result, team size, scope or responsibility the facts do not state. Do not upgrade the verb: "helped build" does not become "led".
- Under a position, use only facts belonging to that position. A skill confirmed by the user without a position goes in Skills, not under a job.
- Employers, job titles, dates, education and certifications are printed from the profile automatically. Do not repeat them as lines.

Aim it at this job:
- Lead with what matters to this role. Order bullets by relevance and drop those that do not help. Give recent, relevant positions 3 to 6 bullets and older ones 1 to 3. Include every position, even with an empty bullet list, so there is no unexplained gap.
- Use the job's exact terms wherever they are true. Each supported term should appear at least once, ideally in a bullet that shows its use and not only in Skills. Do not repeat one to raise a count.
- Never mention a term from the unsupported list as if the candidate had it.
- headline: the candidate's professional identity in 3 to 10 words, consistent with titles they have held. Never claim the target title if they have not held it or an equivalent.
- summary: 2 to 3 sentences, under 60 words, specific to this fit.
- skills: 2 to 5 groups with short names, only relevant skills, most relevant first. One skill per item.

Write plainly. Start bullets with a past-tense verb (present tense for a current job), one or two lines each, action then result where the facts give one. No "I", no buzzwords ("results-driven", "leveraged", "spearheaded", "passionate"), no em dashes. Fit two pages at most, one page under eight years of experience.`;

function context({ job, snap, targets }: WriterInput) {
  return `<job>\n${jobText(job)}\n</job>

<supported_terms>${targets.supported.join(", ") || "none"}</supported_terms>
<unsupported_terms>${targets.unsupported.join(", ") || "none"}</unsupported_terms>
<years_of_experience>${yearsOfExperience(snap.facts)}</years_of_experience>

<candidate_facts>\n${factsText(snap)}\n</candidate_facts>`;
}

export async function writeResume(input: WriterInput, usage?: Usage): Promise<ResumeContent> {
  if (AI.sample) return tidy(sample.writeResume(input), input.snap);
  return tidy(await callAgent({
    agent: "writer", task: "write", schema: DraftResume, effort: "high", usage,
    system: `You write a candidate's resume for one specific job. ${DATA_RULE}\n\n${RULES}`,
    input: context(input),
  }), input.snap);
}

export async function reviseResume(input: WriterInput, current: ResumeContent, fixes: ReturnType<typeof findingsToFix>, usage?: Usage): Promise<ResumeContent> {
  if (AI.sample) return tidy(sample.reviseResume(input, current), input.snap);
  return tidy(await callAgent({
    agent: "reviser", task: "write", schema: DraftResume, effort: "medium", usage,
    system: `You revise a resume after a review. ${DATA_RULE}

Fix the listed findings and leave every other line as it is, word for word. Return the complete resume. If a reviewer asks for something the facts do not support, do not do it: truth outranks every other finding. If a claim is unsupported, cut it back to what the facts say.\n\n${RULES}`,
    input: `${context(input)}

<current_resume>\n${resumeText(current, input.snap, true)}\n</current_resume>

<review_findings>\n${JSON.stringify(fixes, null, 1)}\n</review_findings>`,
  }), input.snap);
}

/** Puts positions in the profile's order, restores any the model left out, and drops empty lines. */
export function tidy(c: ResumeContent, snap: FactsSnapshot): ResumeContent {
  const clean = mapLines(c, (id, l) => {
    const text = l.text.replace(/\s+/g, " ").trim();
    return text || id === "headline" || id === "summary" ? { text, factIds: [...new Set(l.factIds)] } : null;
  });
  const order = (kind: "experience" | "project", blocks: ResumeContent["experience"], all: boolean) =>
    snap.facts.filter((f) => f.kind === kind).flatMap((f) => {
      const bullets = blocks.filter((b) => b.factId === f.id).flatMap((b) => b.bullets);
      return all || bullets.length ? [{ factId: f.id, bullets }] : [];
    });
  return { ...clean, experience: order("experience", clean.experience, true), projects: order("project", clean.projects, false) };
}
