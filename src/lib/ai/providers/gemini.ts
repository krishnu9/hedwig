import { ApiError, FinishReason, GoogleGenAI, type GenerateContentResponse, type ThinkingLevel } from "@google/genai";
import { z } from "zod";
import { log } from "@/lib/log";
import { AI } from "../config";
import { UserError } from "../errors";
import type { Attempt, Call } from "./types";

let client: GoogleGenAI | undefined;

const DECLINED = new Set<string | undefined>([FinishReason.SAFETY, FinishReason.BLOCKLIST, FinishReason.PROHIBITED_CONTENT, FinishReason.SPII]);

/** Asks through the Gemini API with GEMINI_API_KEY. The SDK retries rate limits and server errors. */
export async function askGemini<T>(call: Call<T>): Promise<Attempt> {
  client ??= new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY, httpOptions: { retryOptions: { maxDelay: 15 } } });
  const model = AI.geminiModel(call.task);
  const { $schema: _, ...schema } = z.toJSONSchema(call.schema);
  const signal = AbortSignal.timeout(AI.geminiTimeoutMs); // covers the retries too
  let r: GenerateContentResponse;
  try {
    r = await client.models.generateContent({
      model,
      contents: call.input,
      config: {
        systemInstruction: call.system,
        maxOutputTokens: AI.maxTokens, // thinking counts towards this
        thinkingConfig: { thinkingLevel: call.effort.toUpperCase() as ThinkingLevel },
        responseMimeType: "application/json",
        responseJsonSchema: schema,
        store: false, // keeps resumes out of the request log in Google AI Studio, which is on by default
        abortSignal: signal,
      },
    });
  } catch (e) {
    if (signal.aborted) throw new UserError("Gemini took too long to answer. Try again in a few minutes.");
    if (!(e instanceof ApiError)) {
      log.error("Gemini could not be reached", e, { agent: call.agent });
      throw new UserError("Could not reach Gemini. Try again in a few minutes.");
    }
    log.error("Gemini API error", undefined, { agent: call.agent, model, status: e.status, reason: e.message });
    // Google answers 400, not 401, to a key it does not know.
    if (e.status === 401 || e.status === 403 || /API key/i.test(e.message)) throw new UserError("The Gemini API key was rejected. Check GEMINI_API_KEY.");
    if (e.status === 402) throw new UserError("The Gemini account behind this app has run out of prepaid credit. Its owner can add more at https://aistudio.google.com/billing.");
    if (e.status === 404) throw new UserError(`Gemini has no model called ${model}. Check the GEMINI_..._MODEL settings.`);
    if (e.status === 429) throw new UserError("The Gemini API key has reached its limit for now. Try again in a few minutes, or check the plan and spending limit in Google AI Studio.");
    throw new UserError(`Gemini returned an error (${e.status}). Try again in a few minutes.`);
  }
  if (call.usage) {
    call.usage.input += r.usageMetadata?.promptTokenCount ?? 0;
    call.usage.output += (r.usageMetadata?.candidatesTokenCount ?? 0) + (r.usageMetadata?.thoughtsTokenCount ?? 0);
  }
  const reason = r.candidates?.[0]?.finishReason;
  if (r.promptFeedback?.blockReason || DECLINED.has(reason)) throw new UserError("Gemini declined to process this text. Check that it is a normal resume or job description.");
  if (reason !== FinishReason.STOP) return { problem: `stopped early (${reason})` };
  try { return { value: JSON.parse(r.text ?? "") }; }
  catch { return { problem: "invalid JSON" }; }
}
