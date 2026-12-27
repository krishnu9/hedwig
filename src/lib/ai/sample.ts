/**
 * Rule-based stand-ins for the agents, used when AI_MODE=sample (development and tests).
 * The first draft contains a deliberate false number and omits skills, so the judges and the
 * revision loop have something real to catch.
 */
import type { SourceLine } from "@/lib/resume/parse";
import type { FactsSnapshot, Line, ResumeContent } from "@/lib/resume/types";
import { factsText } from "./format";
import { countKeyword } from "./judging";
import type { WriterInput } from "./agents/writer";
import type { GapReport, JobAnalysis, Opinion, ParsedResume, TruthReport } from "./schemas";

const TERMS = ["TypeScript", "JavaScript", "React", "Node.js", "Python", "Go", "Java", "PostgreSQL", "Kubernetes", "Docker", "AWS", "Terraform", "Kafka", "GraphQL", "REST API", "CI/CD", "Redis", "SQL"];
const SECTION: Record<string, string> = {
  summary: "summary", profile: "summary", experience: "experience", "work experience": "experience", employment: "experience",
  skills: "skills", "technical skills": "skills", education: "education", projects: "projects", certifications: "certifications",
};

export function parseResume(lines: SourceLine[]): ParsedResume {
  const all = lines.map((l) => l.text).join("\n");
  const out: ParsedResume = {
    contact: {
      name: lines[0]?.text ?? "", email: /[\w.+-]+@[\w.-]+\.\w+/.exec(all)?.[0] ?? "", phone: /\+?\(?\d[\d ()-]{8,}\d/.exec(all)?.[0] ?? "",
      location: "", links: all.match(/(?:github|linkedin)\.com\/[\w/-]+/g) ?? [],
    },
    summary: null, experience: [], projects: [], education: [], skills: [], certifications: [],
  };
  let sec = "";
  for (const { n, text } of lines.slice(1)) {
    const key = SECTION[text.toLowerCase().replace(/:$/, "").trim()];
    if (key) { sec = key; continue; }
    const isBullet = /^[•\-*]\s*/.test(text);
    const body = text.replace(/^[•\-*]\s*/, "");
    const [a = "", b = "", ...rest] = body.split(/\s*\|\s*/);
    const [start = "", end = ""] = (rest.at(-1) ?? "").split(/\s+(?:-|–|to)\s+/);
    if (sec === "summary") out.summary = out.summary ? { ...out.summary, text: `${out.summary.text} ${body}` } : { text: body, para: n };
    if (sec === "experience") {
      const cur = out.experience.at(-1);
      if (isBullet && cur) cur.bullets.push({ text: body, para: n });
      else out.experience.push({ title: a, company: b, location: rest.length > 1 ? rest[0]! : "", start, end, para: n, bullets: [] });
    }
    if (sec === "projects") {
      const cur = out.projects.at(-1);
      if (isBullet && cur) cur.bullets.push({ text: body, para: n });
      else out.projects.push({ name: a, detail: b, start, end, para: n, bullets: [] });
    }
    if (sec === "education") out.education.push({ degree: a, school: b, location: "", start: "", end: rest.at(-1) ?? "", para: n });
    if (sec === "certifications") out.certifications.push({ text: body, para: n });
    if (sec === "skills") {
      const m = /^([^:]+):\s*(.*)$/.exec(body);
      for (const s of (m ? m[2]! : body).split(/\s*,\s*/).filter(Boolean)) out.skills.push({ name: s, group: m?.[1] ?? "", para: n });
    }
  }
  return out;
}

export function analyzeJob(text: string): JobAnalysis {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  let nice = false;
  const requirements: JobAnalysis["requirements"] = [];
  for (const l of lines) {
    if (/nice to have|preferred|bonus/i.test(l)) nice = true;
    const keywords = TERMS.filter((t) => countKeyword(l, t) > 0);
    if (keywords.length) requirements.push({ id: `r${requirements.length + 1}`, text: l.replace(/^[•\-*]\s*/, ""), importance: nice ? "nice" : "must", keywords });
  }
  return {
    isJobPosting: /experience|requirements|responsibilit|you will/i.test(text), title: lines[0] ?? "", company: lines[1] ?? "",
    location: "", seniority: /senior/i.test(text) ? "Senior" : "", focus: "Sample analysis. Switch AI_MODE to live for a real one.", requirements,
  };
}

export function findGaps(job: JobAnalysis, snap: FactsSnapshot): GapReport {
  const text = factsText(snap);
  const out: GapReport = { matches: [], questions: [] };
  for (const r of job.requirements) {
    const yes = r.keywords.filter((k) => countKeyword(text, k) > 0);
    out.matches.push({
      requirementId: r.id, supportedKeywords: yes, factIds: snap.facts.filter((f) => yes.some((k) => countKeyword(f.text, k))).map((f) => f.id),
      status: yes.length === r.keywords.length ? "covered" : yes.length ? "partial" : "missing",
    });
    for (const k of r.keywords) if (!yes.includes(k) && !out.questions.some((q) => q.skill === k))
      out.questions.push({ requirementId: r.id, skill: k, question: `Have you used ${k}, and if so where?` });
  }
  return out;
}

function compose({ job, snap, targets }: WriterInput, flawed: boolean): ResumeContent {
  const hits = (t: string) => targets.supported.filter((k) => countKeyword(t, k)).length;
  const kids = (id: string): Line[] => snap.facts.filter((f) => f.parentId === id && f.kind === "bullet")
    .sort((a, b) => hits(b.text) - hits(a.text)).slice(0, 5).map((f) => ({ text: f.text, factIds: [f.id] }));
  const of = (k: string) => snap.facts.filter((f) => f.kind === k);
  const groups = new Map<string, Line[]>();
  for (const s of of("skill")) {
    if (flawed && hits(s.text)) continue;
    const g = s.meta.group || "Skills";
    groups.set(g, [...(groups.get(g) ?? []), { text: s.text, factIds: [s.id] }]);
  }
  const first = of("experience")[0], sum = of("summary")[0];
  const base = sum ?? first;
  return {
    headline: first ? { text: first.text, factIds: [first.id] } : { text: "", factIds: [] },
    summary: base ? { text: `${sum?.text ?? base.text}${flawed ? " Cut costs by 47%." : ""}`, factIds: [base.id] } : { text: "", factIds: [] },
    skills: [...groups].map(([group, items]) => ({ group, items: items.sort((a, b) => hits(b.text) - hits(a.text)) })),
    experience: of("experience").map((f) => ({ factId: f.id, bullets: kids(f.id) })),
    projects: of("project").map((f) => ({ factId: f.id, bullets: kids(f.id) })),
  };
}
export const writeResume = (i: WriterInput) => compose(i, true);
export const reviseResume = (i: WriterInput, _current: ResumeContent) => compose(i, false);
export const truth = (_c: ResumeContent, _s: FactsSnapshot): TruthReport => ({ summary: "", unsupported: [] });
export const opinion = (_agent: string): Opinion => ({ score: 88, summary: "Sample review. Switch AI_MODE to live for a real opinion.", findings: [] });
