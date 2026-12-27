export const MAX_FILE = 5 * 1024 * 1024;
export const FILE_TOO_LARGE = "That file is over 5 MB. Save a smaller version and try again.";

export type Contact = { name: string; email: string; phone: string; location: string; links: string[] };

export type FactKind = "summary" | "experience" | "project" | "bullet" | "skill" | "education" | "certification";

export type FactMeta = {
  /** experience, education, project */
  org?: string; location?: string; start?: string; end?: string;
  /** skill group heading as written in the resume */
  group?: string;
  /** what the user wrote when confirming a skill */
  note?: string;
  /** where a confirmed skill was used, so it finds the same position in the user's other resumes */
  role?: { kind: FactKind; text: string; org?: string };
  /** paragraph number in the uploaded DOCX, for original-layout output */
  para?: number;
  /** wording was not found verbatim in the upload */
  check?: boolean;
};

export type Fact = {
  id: string; parentId: string | null; kind: FactKind;
  source: "resume" | "confirmed" | "edited"; text: string; meta: FactMeta;
};
export type FactsSnapshot = { contact: Contact; facts: Fact[] };

export type Line = { text: string; factIds: string[] };

/**
 * What the writer produces. Employers, titles, dates and degrees are absent on purpose:
 * they are referenced by fact id and printed from the profile, so a model cannot alter them.
 */
export type ResumeContent = {
  headline: Line;
  summary: Line;
  skills: { group: string; items: Line[] }[];
  experience: { factId: string; bullets: Line[] }[];
  projects: { factId: string; bullets: Line[] }[];
};

export const TEMPLATE_IDS = ["classic", "modern", "compact", "technical"] as const;
export type TemplateId = (typeof TEMPLATE_IDS)[number];
export type Layout = TemplateId | "original";
export const isLayout = (v: unknown): v is Layout => v === "original" || TEMPLATE_IDS.includes(v as TemplateId);
