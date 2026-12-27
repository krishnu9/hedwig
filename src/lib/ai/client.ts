import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";
import { AI } from "./config";

export type Usage = { input: number; output: number };
/** An error whose message is safe and useful to show to the user. */
export class UserError extends Error {}

let client: Anthropic | undefined;

type Call<T> = {
  agent: string;
  system: string;
  input: string;
  schema: z.ZodType<T>;
  effort: "low" | "medium" | "high";
  usage?: Usage;
};

/** One agent call that returns validated data. Bad output is retried once; API errors are retried by the SDK. */
export async function callAgent<T>(call: Call<T>): Promise<T> {
  client ??= new Anthropic();
  let last = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    let msg;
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
        console.error(`${call.agent}: ${e.status} ${e.message}`);
        throw new UserError(`Claude returned an error (${e.status}). Try again in a few minutes.`);
      }
      last = `unreadable output (${(e as Error).message})`; // cut-short JSON
      continue;
    }
    if (call.usage) {
      call.usage.input += msg.usage.input_tokens + (msg.usage.cache_read_input_tokens ?? 0) + (msg.usage.cache_creation_input_tokens ?? 0);
      call.usage.output += msg.usage.output_tokens;
    }
    if (msg.stop_reason === "refusal") throw new UserError("Claude declined to process this text. Check that it is a normal resume or job description.");
    if (msg.stop_reason !== "end_turn") { last = `stopped early (${msg.stop_reason})`; continue; }
    const text = msg.content.filter((b) => b.type === "text").at(-1)?.text ?? "";
    try {
      const r = call.schema.safeParse(JSON.parse(text));
      if (r.success) return r.data;
      last = r.error.message;
    } catch { last = "invalid JSON"; }
  }
  console.error(`${call.agent}: ${last}`);
  throw new UserError("Claude's answer was incomplete twice in a row. Try again.");
}
