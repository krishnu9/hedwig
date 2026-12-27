import { z } from "zod";

const para = z.number().nullable().describe("Number of the source line this came from, exactly as shown in the input");

export const ParsedResume = z.object({
  contact: z.object({
    name: z.string(), email: z.string(), phone: z.string(), location: z.string(),
    links: z.array(z.string()),
  }),
  summary: z.object({ text: z.string(), para }).nullable(),
  experience: z.array(z.object({
    title: z.string(), company: z.string(), location: z.string(), start: z.string(), end: z.string(), para,
    bullets: z.array(z.object({ text: z.string(), para })),
  })),
  projects: z.array(z.object({
    name: z.string(), detail: z.string(), start: z.string(), end: z.string(), para,
    bullets: z.array(z.object({ text: z.string(), para })),
  })),
  education: z.array(z.object({
    degree: z.string(), school: z.string(), location: z.string(), start: z.string(), end: z.string(), para,
  })),
  skills: z.array(z.object({ name: z.string(), group: z.string(), para })),
  certifications: z.array(z.object({ text: z.string(), para })),
});
export type ParsedResume = z.infer<typeof ParsedResume>;

export const JobAnalysis = z.object({
  isJobPosting: z.boolean(),
  title: z.string(), company: z.string(), location: z.string(), seniority: z.string(),
  focus: z.string().describe("Two sentences on what this person will mainly do"),
  requirements: z.array(z.object({
    id: z.string().describe("r1, r2, ..."),
    text: z.string(),
    importance: z.enum(["must", "nice"]),
    keywords: z.array(z.string()).describe("Exact short terms an ATS would search for, as spelled in the posting"),
  })),
});
export type JobAnalysis = z.infer<typeof JobAnalysis>;

export const GapReport = z.object({
  matches: z.array(z.object({
    requirementId: z.string(),
    status: z.enum(["covered", "partial", "missing"]),
    factIds: z.array(z.string()),
    supportedKeywords: z.array(z.string()).describe("Keywords of this requirement that the facts truly support"),
  })),
  questions: z.array(z.object({
    requirementId: z.string(), skill: z.string(), question: z.string(),
  })),
});
export type GapReport = z.infer<typeof GapReport>;

const Line = z.object({ text: z.string(), factIds: z.array(z.string()) });
const Block = z.object({ factId: z.string(), bullets: z.array(Line) });
export const DraftResume = z.object({
  headline: Line, summary: Line,
  skills: z.array(z.object({ group: z.string(), items: z.array(Line) })),
  experience: z.array(Block), projects: z.array(Block),
});

const AiFinding = z.object({
  lineId: z.string().describe("The [id] of the line, or an empty string for the whole resume"),
  issue: z.string(), suggestion: z.string(), mustFix: z.boolean(),
});
export const Opinion = z.object({
  score: z.number().describe("0 to 100"), summary: z.string(), findings: z.array(AiFinding),
});
export type Opinion = z.infer<typeof Opinion>;

export const TruthReport = z.object({
  summary: z.string(),
  unsupported: z.array(z.object({
    lineId: z.string(), claim: z.string(), why: z.string(), suggestion: z.string(),
  })),
});
export type TruthReport = z.infer<typeof TruthReport>;
