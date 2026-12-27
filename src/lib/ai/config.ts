/** The one place to change models. claude-opus-5-6 needs 30-day data retention on the Anthropic side. */
export const AI = {
  model: "claude-opus-5-6",
  maxTokens: 32_000,
  maxRevisions: 2,
  get sample() { return process.env.AI_MODE === "sample"; },
};
