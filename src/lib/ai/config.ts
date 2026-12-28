import type { Task } from "./providers/types";

const CLAUDE = "claude-opus-5-6";
/** Reading copies text into fields, so a cheap model will do. Writing and judging decide the quality of the resume. */
const GEMINI: Record<Task, string> = { read: "gemini-3.5-flash-lite", write: "gemini-helium", judge: "gemini-helium" };
const positive = (v: string | undefined, or: number) => (Number(v) >= 1 ? Math.floor(Number(v)) : or);

/** The one place to change models. */
export const AI = {
  maxTokens: 32_000,
  maxRevisions: 2,
  /** "cli": Claude Code on this computer. "live": the Gemini API, with a key. "sample": canned answers. */
  get mode(): "cli" | "live" | "sample" {
    const m = process.env.AI_MODE;
    return m === "live" || m === "sample" ? m : "cli";
  },
  get sample() { return this.mode === "sample"; },
  get cliModel() { return process.env.CLAUDE_MODEL || CLAUDE; },
  get cliParallel() { return positive(process.env.CLAUDE_PARALLEL, 3); },
  cliTimeoutMs: 10 * 60_000,
  /** GEMINI_READ_MODEL, GEMINI_WRITE_MODEL and GEMINI_JUDGE_MODEL replace the defaults. */
  geminiModel: (task: Task) => process.env[`GEMINI_${task.toUpperCase()}_MODEL`] || GEMINI[task],
  /** An unusable answer is asked for twice, and both must fit in the 5 minutes a call may take on Vercel. */
  get geminiTimeoutMs() { return 130_000; },
  /** How long one queued job may take. Fewer parallel calls make the CLI route slower. */
  get jobMinutes() { return this.mode === "cli" ? 60 : 30; },
};
