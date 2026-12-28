import type { ResumeContent } from "@/lib/resume/types";
import { callAgent, type Usage } from "../client";
import { AI } from "../config";
import { factsText, jobText, plainText, resumeText } from "../format";
import { codeTruthFindings, keywordReview, opinionReview, truthReview, type Review } from "../judging";
import { Opinion, TruthReport } from "../schemas";
import * as sample from "../sample";
import { DATA_RULE } from "./readers";
import type { WriterInput } from "./writer";

const SCORE = `Score from 0 to 100 and use the whole range: 90 and up is excellent, 80 is good enough to send, 60 needs work, below 40 is a poor match. Judge only what is on the page.
Findings must be specific and fixable by rewording, reordering or cutting. Cite the [id] of the line. Set mustFix only for problems that would hurt this application. An excellent resume may have no findings. The candidate cannot gain new experience, so do not list missing qualifications as findings; let them lower the score only as far as they truly weaken the application.
The summary is one or two sentences addressed to the candidate.`;

async function opinion(agent: string, role: string, input: string, usage?: Usage): Promise<Opinion> {
  if (AI.sample) return sample.opinion(agent);
  return callAgent({ agent, task: "judge", schema: Opinion, effort: "medium", usage, system: `${role}\n${DATA_RULE}\n\n${SCORE}`, input });
}

const page = (c: ResumeContent, i: WriterInput) => `<job>\n${jobText(i.job)}\n</job>\n\n<resume>\n${resumeText(c, i.snap)}\n</resume>`;

export async function judgeTruth(c: ResumeContent, i: WriterInput, usage?: Usage): Promise<Review> {
  const code = codeTruthFindings(c, i.snap);
  const ai = AI.sample ? sample.truth(c, i.snap) : await callAgent({
    agent: "truth judge", task: "judge", schema: TruthReport, effort: "high", usage,
    system: `You check a resume against the facts it was written from. The candidate could be asked about any line in an interview, so each must be true. ${DATA_RULE}

Each resume line ends with the ids of the facts it cites. For every line, compare what it claims with those facts, the position it sits under, and the profile as a whole.
Report a line as unsupported if it states or clearly implies something the facts do not: a tool, number, outcome, scale, responsibility, seniority or stronger role than stated, or work placed under the wrong employer.
Do not report: rewording that keeps the meaning, a standard synonym or full name of the same thing, leaving things out, ordinary summarising of several facts, or a years-of-experience figure at or below the one given.
Return an empty list when everything holds.`,
    input: `<profile_facts>\n${factsText(i.snap)}\n</profile_facts>\n\n<resume>\n${resumeText(c, i.snap, true)}\n</resume>`,
  });
  return truthReview(code, ai, c);
}

export async function judgeKeywords(c: ResumeContent, i: WriterInput, usage?: Usage): Promise<Review> {
  const ai = await opinion("keyword judge",
    "You check how a resume uses the search terms from a job posting. Coverage is counted separately; you judge quality: are the terms used naturally and in context, in bullets that show the skill and not only in a list, without stuffing or awkward phrasing?",
    `${page(c, i)}\n\n<terms_the_candidate_can_claim>${i.targets.supported.join(", ")}</terms_the_candidate_can_claim>`, usage);
  return keywordReview(plainText(c, i.snap), i.targets, ai);
}

export const judgeRecruiter = async (c: ResumeContent, i: WriterInput, usage?: Usage) => opinionReview("recruiter", await opinion("recruiter",
  "You are a recruiter with 200 applications for this job and about ten seconds for each. Judge the skim: is the fit obvious from the headline, summary and first bullets? Is the most relevant material first? Is anything confusing, buried or distracting?", page(c, i), usage));

export const judgeManager = async (c: ResumeContent, i: WriterInput, usage?: Usage) => opinionReview("manager", await opinion("hiring manager",
  "You are the hiring manager for this job and an expert in its field. Judge the substance: do the bullets show real depth, judgement and impact at the right seniority for this role? Would you want to interview this person?", page(c, i), usage));

export const judgeWriting = async (c: ResumeContent, i: WriterInput, usage?: Usage) => opinionReview("writing", await opinion("writing editor",
  "You are a careful copy editor. Judge the writing only: grammar, spelling, tense and style consistency, bullet length, repetition, vague filler, buzzwords, and phrasing that sounds machine-written.", page(c, i), usage));
