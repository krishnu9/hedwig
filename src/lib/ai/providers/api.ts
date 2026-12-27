import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { log } from "@/lib/log";
import { AI } from "../config";
import { UserError } from "../errors";
import type { Attempt, Call } from "./types";

let client: Anthropic | undefined;

/** Asks through the Anthropic API with ANTHROPIC_API_KEY. The SDK retries API errors. */
export async function askApi<T>(call: Call<T>): Promise<Attempt> {
  client ??= new Anthropic();
  let msg: Anthropic.Beta.BetaMessage;
  try {
    msg = await client.beta.messages.stream({
      model: AI.model,
      max_tokens: AI.maxTokens,
      thinking: { type: "adaptive" },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default", // if a safety filter wrongly declines, another model answers
      output_config: { effort: call.effort, format: betaZodOutputFormat(call.schema) },
      system: call.system,
      messages: [{ role: "user", content: call.input }],
    }).finalMessage();
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new UserError("The Claude API key was rejected. Check ANTHROPIC_API_KEY.");
    if (e instanceof Anthropic.RateLimitError) throw new UserError("Claude is rate limiting this app right now. Try again in a few minutes.");
    if (e instanceof Anthropic.APIConnectionError) throw new UserError("Could not reach Claude. Try again in a few minutes.");
    if (e instanceof Anthropic.APIError && e.status) {
      log.error("Claude API error", undefined, { agent: call.agent, status: e.status, reason: e.message });
      throw new UserError(`Claude returned an error (${e.status}). Try again in a few minutes.`);
    }
    return { problem: `unreadable output (${(e as Error).message})` }; // cut-short JSON
  }
  if (call.usage) {
    call.usage.input += msg.usage.input_tokens + (msg.usage.cache_read_input_tokens ?? 0) + (msg.usage.cache_creation_input_tokens ?? 0);
    call.usage.output += msg.usage.output_tokens;
  }
  if (msg.stop_reason === "refusal") throw new UserError("Claude declined to process this text. Check that it is a normal resume or job description.");
  if (msg.stop_reason !== "end_turn") return { problem: `stopped early (${msg.stop_reason})` };
  try { return { value: JSON.parse(msg.content.filter((b) => b.type === "text").at(-1)?.text ?? "") }; }
  catch { return { problem: "invalid JSON" }; }
}
