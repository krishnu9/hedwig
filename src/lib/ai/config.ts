const MODEL = "claude-opus-5-6";
const positive = (v: string | undefined, or: number) => (Number(v) >= 1 ? Math.floor(Number(v)) : or);

/** The one place to change models. Through the API, claude-opus-5-6 needs 30-day data retention on the Anthropic side. */
export const AI = {
  model: MODEL,
  maxTokens: 32_000,
  maxRevisions: 2,
  /** "cli": Claude Code on this computer. "live": the API, with a key. "sample": canned answers. */
  get mode(): "cli" | "live" | "sample" {
    const m = process.env.AI_MODE;
    return m === "live" || m === "sample" ? m : "cli";
  },
  get sample() { return this.mode === "sample"; },
  get cliModel() { return process.env.CLAUDE_MODEL || MODEL; },
  get cliParallel() { return positive(process.env.CLAUDE_PARALLEL, 3); },
  cliTimeoutMs: 10 * 60_000,
  /** How long one queued job may take. Fewer parallel calls make the CLI route slower. */
  get jobMinutes() { return this.mode === "cli" ? 60 : 30; },
};
