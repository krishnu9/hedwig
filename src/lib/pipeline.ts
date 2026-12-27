import type { ResumeContent } from "./resume/types";
import { AI } from "./ai/config";
import { allPassed, findingsToFix, isTruthful, linesOf, pickBest, stripUnsupported, type Review } from "./ai/judging";

export type Origin = "draft" | "revision" | "stripped";
export type Candidate = { round: number; origin: Origin; content: ResumeContent; reviews: Review[] };
export type Steps = {
  write(): Promise<ResumeContent>;
  revise(current: ResumeContent, fixes: ReturnType<typeof findingsToFix>, round: number): Promise<ResumeContent>;
  /** Saves the version and runs all judges on it. */
  review(content: ResumeContent, round: number, origin: Origin): Promise<Review[]>;
};

/** Draft, judge, revise until every judge passes or the revisions run out. Never returns a version that failed on truth. */
export async function tailor(steps: Steps): Promise<Candidate> {
  const seen: Candidate[] = [];
  const judge = async (content: ResumeContent, round: number, origin: Origin) => {
    const c = { round, origin, content, reviews: await steps.review(content, round, origin) };
    seen.push(c);
    return c;
  };
  let cur = await judge(await steps.write(), 0, "draft");
  for (let round = 1; round <= AI.maxRevisions && !allPassed(cur.reviews); round++) {
    cur = await judge(await steps.revise(cur.content, findingsToFix(cur.reviews), round), round, "revision");
  }
  const best = pickBest(seen);
  if (best) return best;

  // No version was fully truthful: take out the rejected lines and check what is left.
  for (let i = 1; i <= 3; i++) {
    const { content, removed } = stripUnsupported(cur.content, cur.reviews);
    if (!removed) break;
    cur = await judge(content, AI.maxRevisions + i, "stripped");
    if (isTruthful(cur.reviews) && linesOf(cur.content).length) return cur;
  }
  throw new NotTruthful();
}
export class NotTruthful extends Error {}
