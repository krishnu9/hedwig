import { describe, expect, it, vi } from "vitest";
import { codeTruthFindings, countKeyword, JUDGE_NAMES, keywordReview, keywordTargets, pickBest, truthReview, yearsOfExperience, type Review } from "@/lib/ai/judging";
import { NotTruthful, tailor, type Steps } from "@/lib/pipeline";
import { tidy } from "@/lib/ai/agents/writer";
import type { Fact, FactsSnapshot, ResumeContent } from "@/lib/resume/types";

const f = (id: string, kind: Fact["kind"], text: string, parentId: string | null = null, meta: Fact["meta"] = {}): Fact => ({ id, kind, text, parentId, meta, source: "resume" });
const snap: FactsSnapshot = {
  contact: { name: "A", email: "a@b.co", phone: "", location: "", links: [] },
  facts: [
    f("j1", "experience", "Engineer", null, { org: "Acme", start: "Jan 2020", end: "Jan 2024" }), f("b1", "bullet", "Cut costs by 12% using Go", "j1"),
    f("j2", "experience", "Analyst", null, { org: "Beta", start: "Jan 2018", end: "Jan 2021" }), f("b2", "bullet", "Ran 5 studies", "j2"),
    f("s1", "skill", "Go"),
  ],
};
const none = { text: "", factIds: [] };
const base = (bullets: ResumeContent["experience"][number]["bullets"], extra: Partial<ResumeContent> = {}): ResumeContent =>
  ({ headline: none, summary: none, skills: [], experience: [{ factId: "j1", bullets }], projects: [], ...extra });

describe("truth rules in code", () => {
  const issues = (c: ResumeContent) => codeTruthFindings(c, snap).map((x) => x.issue).join(" ");
  it("accepts a reworded true line", () => expect(issues(base([{ text: "Reduced costs 12% with Go", factIds: ["b1", "s1"] }]))).toBe(""));
  it("catches a changed number", () => expect(issues(base([{ text: "Cut costs by 47%", factIds: ["b1"] }]))).toContain("47"));
  it("catches an uncited line", () => expect(issues(base([{ text: "Led a team", factIds: [] }]))).toContain("does not point"));
  it("catches an invented citation", () => expect(issues(base([{ text: "Led a team", factIds: ["nope"] }]))).toContain("does not point"));
  it("catches work moved between employers", () => {
    expect(issues(base([{ text: "Ran 5 studies", factIds: ["b2"] }]))).toContain("belong to this position");
    expect(issues(base([{ text: "Cut costs and ran studies", factIds: ["b1", "b2"] }]))).toContain("borrows");
  });
  it("counts overlapping jobs once and limits year claims", () => {
    expect(yearsOfExperience(snap.facts)).toBe(6);
    expect(issues(base([], { summary: { text: "6 years in software", factIds: ["j1"] } }))).toBe("");
    expect(issues(base([], { summary: { text: "9+ years in software", factIds: ["j1"] } }))).toContain("9");
  });
  it("a single unsupported claim fails the judge", () => {
    const c = base([{ text: "Cut costs", factIds: ["b1"] }]);
    const r = truthReview([], { summary: "", unsupported: [{ lineId: "j1.0", claim: "x", why: "y", suggestion: "" }] }, c);
    expect(r.passed).toBe(false); expect(r.score).toBeLessThan(100);
  });
});

describe("keywords", () => {
  it("matches whole terms", () => {
    expect(countKeyword("JavaScript only", "Java")).toBe(0);
    expect(countKeyword("C++ and .NET, C#", "C++")).toBe(1);
    expect(countKeyword("C++ and .NET", ".NET")).toBe(1);
    expect(countKeyword("C++ and C#", "C")).toBe(0);
    expect(countKeyword("built REST APIs", "REST API")).toBe(1);
  });
  const op = { score: 100, summary: "", findings: [] };
  it("fails when supported terms are missing, ignores unsupported ones", () => {
    const t = { supported: ["Go", "SQL"], unsupported: ["Rust"] };
    expect(keywordReview("Go and SQL", t, op).passed).toBe(true);
    const r = keywordReview("Go", t, op);
    expect(r.passed).toBe(false); expect(r.findings.map((x) => x.issue).join()).not.toContain("Rust");
  });
  it("fails stuffing", () => expect(keywordReview("Go ".repeat(9), { supported: ["Go"], unsupported: [] }, op).passed).toBe(false));
  it("counts a confirmed skill as supported", () => {
    const job = { isJobPosting: true, title: "", company: "", location: "", seniority: "", focus: "", requirements: [{ id: "r1", text: "", importance: "must" as const, keywords: ["Rust", "Go"] }] };
    expect(keywordTargets(job, { matches: [], questions: [] }, ["rust"])).toEqual({ supported: ["Rust"], unsupported: ["Go"] });
  });
});

describe("revision loop", () => {
  const rs = (truth: boolean, others = 90, findings: Review["findings"] = []): Review[] => JUDGE_NAMES.map((judge) =>
    judge === "truth" ? { judge, score: truth ? 100 : 50, passed: truth, summary: "", findings } : { judge, score: others, passed: others >= 85, summary: "", findings: [] });
  const c = base([{ text: "true", factIds: ["b1"] }, { text: "false", factIds: ["b1"] }]);
  const steps = (results: Review[][]): Steps & { revise: ReturnType<typeof vi.fn> } => ({ write: async () => c, revise: vi.fn(async () => c), review: vi.fn(async () => results.shift()!) });
  it("stops at once when all judges pass", async () => { const s = steps([rs(true)]); expect((await tailor(s)).round).toBe(0); expect(s.revise).not.toHaveBeenCalled(); });
  it("revises at most twice and keeps the best truthful version", async () => {
    const s = steps([rs(true, 70), rs(true, 80), rs(false, 99)]);
    expect((await tailor(s)).round).toBe(1); expect(s.revise).toHaveBeenCalledTimes(2);
  });
  it("never picks an untruthful version, however well it scores", () => expect(pickBest([{ reviews: rs(false, 100) }])).toBeNull());
  it("removes rejected lines when no version is truthful", async () => {
    const bad = [{ lineId: "j1.1", issue: "", suggestion: "", mustFix: true }];
    const best = await tailor(steps([rs(false, 90, bad), rs(false, 90, bad), rs(false, 90, bad), rs(true)]));
    expect(best.origin).toBe("stripped"); expect(best.content.experience[0]!.bullets.map((b) => b.text)).toEqual(["true"]);
  });
  it("fails rather than return something untrue", async () => {
    await expect(tailor(steps(Array.from({ length: 6 }, () => rs(false))))).rejects.toThrow(NotTruthful);
  });
  it("keeps every position, in profile order", () => {
    expect(tidy({ ...c, experience: [{ factId: "j2", bullets: [] }, { factId: "made-up", bullets: [] }] }, snap).experience.map((e) => e.factId)).toEqual(["j1", "j2"]);
  });
});
