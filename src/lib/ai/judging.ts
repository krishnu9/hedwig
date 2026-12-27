import type { Fact, FactsSnapshot, Line, ResumeContent } from "@/lib/resume/types";
import type { GapReport, JobAnalysis, Opinion, TruthReport } from "./schemas";

export const JUDGES = {
  truth: { label: "Truthfulness", pass: 100, checks: "Every claim traces back to your profile" },
  ats: { label: "ATS parsing", pass: 100, checks: "The finished file reads back cleanly as text" },
  keywords: { label: "Keyword match", pass: 85, checks: "Required terms you can support are present" },
  recruiter: { label: "Recruiter", pass: 80, checks: "A quick skim shows the fit" },
  manager: { label: "Hiring manager", pass: 80, checks: "Depth, impact and seniority" },
  writing: { label: "Writing quality", pass: 80, checks: "Grammar, length, plain wording" },
} as const;
export type JudgeName = keyof typeof JUDGES;
export const JUDGE_NAMES = Object.keys(JUDGES) as JudgeName[];

export type Finding = { lineId: string; issue: string; suggestion: string; mustFix: boolean };
export type Review = { judge: JudgeName; score: number; passed: boolean; summary: string; findings: Finding[] };

/* ---- lines ---- */

export type IdLine = Line & { id: string; section: "headline" | "summary" | "skill" | "experience" | "project"; owner?: string };

export function linesOf(c: ResumeContent): IdLine[] {
  const out: IdLine[] = [];
  if (c.headline.text) out.push({ id: "headline", section: "headline", ...c.headline });
  if (c.summary.text) out.push({ id: "summary", section: "summary", ...c.summary });
  c.skills.forEach((g, gi) => g.items.forEach((l, i) => out.push({ id: `skill.${gi}.${i}`, section: "skill", ...l })));
  for (const [section, blocks] of [["experience", c.experience], ["project", c.projects]] as const)
    for (const b of blocks) b.bullets.forEach((l, i) => out.push({ id: `${b.factId}.${i}`, section, owner: b.factId, ...l }));
  return out;
}

/** Returns a copy with each line passed through fn; null drops the line. */
export function mapLines(c: ResumeContent, fn: (id: string, l: Line) => Line | null): ResumeContent {
  const blank: Line = { text: "", factIds: [] };
  const keep = <T,>(xs: (T | null)[]) => xs.filter((x): x is T => x !== null);
  const blocks = (bs: ResumeContent["experience"]) =>
    bs.map((b) => ({ factId: b.factId, bullets: keep(b.bullets.map((l, i) => fn(`${b.factId}.${i}`, l))) }));
  return {
    headline: fn("headline", c.headline) ?? blank,
    summary: fn("summary", c.summary) ?? blank,
    skills: c.skills.map((g, gi) => ({ group: g.group, items: keep(g.items.map((l, i) => fn(`skill.${gi}.${i}`, l))) })).filter((g) => g.items.length),
    experience: blocks(c.experience),
    projects: blocks(c.projects),
  };
}

/* ---- facts ---- */

const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
function toMonths(s: string, now: Date): number | null {
  if (/present|current|now|today/i.test(s)) return now.getFullYear() * 12 + now.getMonth();
  const y = /(19|20)\d\d/.exec(s);
  if (!y) return null;
  const named = MONTHS.findIndex((m) => new RegExp(`\\b${m}`, "i").test(s));
  const numeric = /\b(0?[1-9]|1[0-2])\s*[/.-]\s*(?:19|20)\d\d/.exec(s);
  return Number(y[0]) * 12 + (named >= 0 ? named : numeric ? Number(numeric[1]) - 1 : 0);
}
/** Whole years worked, with overlapping jobs counted once. */
export function yearsOfExperience(facts: Fact[], now = new Date()): number {
  const spans = facts.filter((f) => f.kind === "experience")
    .map((f) => [toMonths(f.meta.start ?? "", now), toMonths(f.meta.end || "present", now)] as const)
    .filter((s): s is readonly [number, number] => s[0] !== null && s[1] !== null && s[1] >= s[0])
    .sort((a, b) => a[0] - b[0]);
  let total = 0, until = -Infinity;
  for (const [a, b] of spans) { total += Math.max(0, b - Math.max(a, until)); until = Math.max(until, b); }
  return Math.floor(total / 12);
}

const numbersIn = (s: string) => (s.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => n.replace(/,/g, ""));
const factText = (f: Fact) => [f.text, f.meta.org, f.meta.start, f.meta.end, f.meta.note, f.meta.location].filter(Boolean).join(" ");

/** Rules a line must satisfy regardless of what any model says. */
export function codeTruthFindings(c: ResumeContent, snap: FactsSnapshot, now = new Date()): Finding[] {
  const byId = new Map(snap.facts.map((f) => [f.id, f]));
  const years = yearsOfExperience(snap.facts, now);
  const out: Finding[] = [];
  const bad = (lineId: string, issue: string, suggestion: string) => out.push({ lineId, issue, suggestion, mustFix: true });
  for (const l of linesOf(c)) {
    const cited = l.factIds.map((id) => byId.get(id)).filter((f): f is Fact => !!f);
    if (cited.length === 0 || cited.length !== l.factIds.length) {
      bad(l.id, "This line does not point to anything in the profile.", "Rewrite it from a listed fact, or remove it.");
      continue;
    }
    if (l.owner) {
      const belongs = (f: Fact) => f.id === l.owner || f.parentId === l.owner;
      if (!cited.some(belongs)) bad(l.id, "None of the cited facts belong to this position.", "Use facts from this position only.");
      else if (cited.some((f) => f.parentId && f.parentId !== l.owner)) bad(l.id, "This line borrows a fact from a different position.", "Move the claim to where it happened.");
    }
    const known = new Set(cited.concat(l.owner ? [byId.get(l.owner)!].filter(Boolean) : []).flatMap((f) => numbersIn(factText(f))));
    const yearClaim = /(\d+)\s*\+?\s*(?:years|yrs)/i.exec(l.text);
    for (const n of numbersIn(l.text)) {
      if (known.has(n) || (yearClaim?.[1] === n && Number(n) <= years)) continue;
      bad(l.id, `The number ${n} is not in the facts behind this line.`, "Use the figure from the profile, or leave it out.");
    }
  }
  return out;
}

export function truthReview(code: Finding[], ai: TruthReport, content: ResumeContent): Review {
  const ids = new Set(linesOf(content).map((l) => l.id));
  const findings = [...code, ...ai.unsupported.map((u) => ({
    lineId: ids.has(u.lineId) ? u.lineId : "", issue: `${u.claim}: ${u.why}`, suggestion: u.suggestion, mustFix: true,
  }))];
  const lines = new Set(findings.map((f) => f.lineId)).size;
  const total = Math.max(1, ids.size);
  const passed = findings.length === 0;
  return {
    judge: "truth", passed, findings,
    score: passed ? 100 : Math.min(99, Math.max(0, Math.round(100 * (1 - lines / total)))),
    summary: passed ? "Every line is backed by your profile." : `${lines} ${lines === 1 ? "line makes a claim" : "lines make claims"} your profile does not support.`,
  };
}

/* ---- keywords ---- */

const norm = (s: string) => s.toLowerCase().replace(/[\u2010-\u2015]/g, "-").replace(/\s+/g, " ").trim();
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export function countKeyword(text: string, keyword: string): number {
  const k = norm(keyword);
  if (!k) return 0;
  // Letters and digits may not touch the term, so "Java" is not found in "JavaScript"; C++ and .NET still match.
  // One capital letter terms such as R or C must not match inside C++ or C#.
  return (norm(text).match(new RegExp(`(?<![a-z0-9])${esc(k)}(?:s|es)?(?![a-z0-9+#])`, "g")) ?? []).length;
}

/** Required keywords the user can honestly claim, and the ones they cannot. */
export function keywordTargets(job: JobAnalysis, gaps: GapReport, confirmed: string[]) {
  const said = new Set(confirmed.map(norm));
  const ok: string[] = [], no: string[] = [];
  const seen = new Set<string>();
  for (const r of job.requirements) {
    const supported = new Set((gaps.matches.find((m) => m.requirementId === r.id)?.supportedKeywords ?? []).map(norm));
    for (const k of r.keywords) {
      const key = norm(k);
      if (!key || seen.has(key)) continue;
      const can = supported.has(key) || said.has(key);
      if (r.importance === "must") { seen.add(key); (can ? ok : no).push(k); }
    }
  }
  return { supported: ok, unsupported: no };
}

const STUFFED = 7;
export function keywordReview(text: string, targets: { supported: string[]; unsupported: string[] }, ai: Opinion): Review {
  const missing = targets.supported.filter((k) => countKeyword(text, k) === 0);
  const stuffed = targets.supported.filter((k) => countKeyword(text, k) >= STUFFED);
  const n = targets.supported.length;
  const coverage = n ? (100 * (n - missing.length)) / n : 100;
  let score = Math.round(coverage * 0.75 + clamp(ai.score) * 0.25);
  if (stuffed.length) score = Math.min(score, 70);
  const findings: Finding[] = [
    ...missing.map((k) => ({ lineId: "", issue: `"${k}" is required, you have it, and the resume does not say it.`, suggestion: `Use the exact term "${k}" where it is true.`, mustFix: true })),
    ...stuffed.map((k) => ({ lineId: "", issue: `"${k}" is repeated too often.`, suggestion: "Keep it where it matters most.", mustFix: true })),
    ...ai.findings,
  ];
  return {
    judge: "keywords", score, passed: score >= JUDGES.keywords.pass, findings,
    summary: n ? `${n - missing.length} of ${n} required terms you can support are in the resume.` : "The posting lists no required terms that your profile supports.",
  };
}

/* ---- opinions and gate ---- */

export const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(Number.isFinite(n) ? n : 0)));

export function opinionReview(judge: "recruiter" | "manager" | "writing", o: Opinion): Review {
  const score = clamp(o.score);
  return { judge, score, passed: score >= JUDGES[judge].pass, summary: o.summary, findings: o.findings };
}

export const allPassed = (rs: Review[]) => rs.length > 0 && rs.every((r) => r.passed);
export const isTruthful = (rs: Review[]) => rs.some((r) => r.judge === "truth" && r.passed);

/** Best truthful candidate: most judges passed, then highest average, then the latest. */
export function pickBest<T extends { reviews: Review[] }>(candidates: T[]): T | null {
  let best: T | null = null, bestKey = -1;
  for (const c of candidates) {
    if (!isTruthful(c.reviews)) continue;
    const avg = c.reviews.reduce((s, r) => s + r.score, 0) / c.reviews.length;
    const key = c.reviews.filter((r) => r.passed).length * 1000 + avg;
    if (key >= bestKey) { best = c; bestKey = key; }
  }
  return best;
}

/** Removes every line the truthfulness judge rejected. */
export function stripUnsupported(c: ResumeContent, reviews: Review[]): { content: ResumeContent; removed: number } {
  const bad = new Set(reviews.find((r) => r.judge === "truth")?.findings.map((f) => f.lineId).filter(Boolean));
  let removed = 0;
  const content = mapLines(c, (id, l) => { if (!bad.has(id)) return l; if (l.text) removed++; return null; });
  return { content, removed };
}

/** Findings worth sending back: everything from failed judges. */
export function findingsToFix(reviews: Review[]) {
  return reviews.filter((r) => !r.passed).map((r) => ({
    judge: JUDGES[r.judge].label, summary: r.summary,
    findings: r.findings.some((f) => f.mustFix) ? r.findings.filter((f) => f.mustFix) : r.findings,
  }));
}
