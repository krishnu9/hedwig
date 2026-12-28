import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

/* A local stand-in for the Gemini API: checks what the app sends and how it reads each kind of answer. */
type Reply = { status?: number; message?: string; finish?: string; text?: string; blocked?: string; silent?: boolean };
type Body = { generationConfig: { responseJsonSchema: object }; [k: string]: unknown };
let server: Server, replies: Reply[] = [], bodies: Body[] = [], urls: string[] = [], keys: unknown[] = [];
let call: typeof import("@/lib/ai/client").callAgent;
let AI: typeof import("@/lib/ai/config").AI;

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c)).on("end", () => {
      bodies.push(JSON.parse(raw)); urls.push(req.url!); keys.push(req.headers["x-goog-api-key"]);
      const r = replies.shift()!;
      if (r.silent) return;
      res.writeHead(r.status ?? 200, { "content-type": "application/json" });
      if (r.status) return res.end(JSON.stringify({ error: { code: r.status, message: r.message ?? "no", status: "X" } }));
      res.end(JSON.stringify({
        ...(r.blocked ? { promptFeedback: { blockReason: r.blocked } } : {
          candidates: [{ finishReason: r.finish ?? "STOP", content: { role: "model", parts: [{ text: "let me think", thought: true }, ...(r.text === undefined ? [] : [{ text: r.text }])] } }],
        }),
        usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 3, thoughtsTokenCount: 4 },
      }));
    });
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  vi.stubEnv("GOOGLE_GEMINI_BASE_URL", `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  vi.stubEnv("GEMINI_API_KEY", "local-stand-in");
  vi.stubEnv("AI_MODE", "live");
  vi.spyOn(console, "error").mockImplementation(() => {});
  ({ callAgent: call } = await import("@/lib/ai/client"));
  ({ AI } = await import("@/lib/ai/config"));
});
afterAll(() => { server.closeAllConnections(); server.close(); vi.unstubAllEnvs(); });
beforeEach(() => { bodies = []; urls = []; });

const usage = { input: 0, output: 0 };
const send = (task: "read" | "write" | "judge", schema: z.ZodType, ...r: Reply[]) => { replies = r; return call({ agent: "t", task, system: "s", input: "i", schema, effort: "low", usage }); };
const ask = (...r: Reply[]) => send("write", z.object({ n: z.number() }), ...r);

describe("Gemini client", () => {
  it("sends the intended request and reads the answer", async () => {
    expect(await ask({ text: '{"n":4}' })).toEqual({ n: 4 });
    expect(urls[0]).toContain("/models/gemini-helium:generateContent");
    expect(keys[0]).toBe("local-stand-in");
    expect(bodies[0]).toMatchObject({
      store: false, contents: [{ parts: [{ text: "i" }] }], systemInstruction: { parts: [{ text: "s" }] },
      generationConfig: { maxOutputTokens: 32_000, thinkingConfig: { thinkingLevel: "LOW" }, responseMimeType: "application/json" },
    });
    expect(usage).toEqual({ input: 10, output: 7 }); // thinking is billed as output
  });
  it("uses the cheap model for reading, and any model that is set", async () => {
    const schema = z.object({});
    await send("read", schema, { text: "{}" });
    vi.stubEnv("GEMINI_JUDGE_MODEL", "gemini-other");
    await send("judge", schema, { text: "{}" });
    expect(urls[0]).toContain("/models/gemini-3.5-flash-lite:");
    expect(urls[1]).toContain("/models/gemini-other:");
  });
  it("asks once more after an answer that was cut short", async () => {
    expect(await ask({ finish: "MAX_TOKENS", text: '{"n":' }, { text: '{"n":5}' })).toEqual({ n: 5 });
    expect(bodies).toHaveLength(2);
  });
  it("asks once more when the answer does not fit, then gives up", async () => {
    await expect(ask({}, { text: '{"n":"x"}' })).rejects.toThrow(/incomplete twice/);
  });
  it.each<[string, Reply]>([["the text", { blocked: "PROHIBITED_CONTENT" }], ["the answer", { finish: "SAFETY" }]])("explains a refusal of %s without repeating it", async (_, r) => {
    await expect(ask(r)).rejects.toThrow(/declined/);
    expect(bodies).toHaveLength(1);
  });
  it("tries again by itself when Gemini is overloaded", async () => {
    expect(await ask({ status: 503 }, { text: '{"n":6}' })).toEqual({ n: 6 });
  });
  it.each<[string, Reply, RegExp]>([
    ["a bad key", { status: 400, message: "API key not valid. Please pass a valid API key." }, /key was rejected/],
    ["an account without credit", { status: 402 }, /run out of prepaid credit/],
    ["an unknown model", { status: 404 }, /no model called gemini-helium/],
    ["another error", { status: 400 }, /error \(400\)/],
  ])("explains %s", async (_, r, message) => { await expect(ask(r)).rejects.toThrow(message); });
  it("explains a limit that does not clear", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    try {
      const failed = expect(ask(...Array<Reply>(5).fill({ status: 429 }))).rejects.toThrow(/reached its limit/);
      while (bodies.length < 5) { await vi.advanceTimersByTimeAsync(20_000); await new Promise((ok) => setImmediate(ok)); }
      await failed;
    } finally { vi.useRealTimers(); }
  });
  it("stops waiting for an answer that does not come", async () => {
    vi.spyOn(AI, "geminiTimeoutMs", "get").mockReturnValue(200);
    await expect(ask({ silent: true })).rejects.toThrow(/too long/);
  });
  it("sends every agent's schema with only the rules Gemini reads", async () => {
    const S = await import("@/lib/ai/schemas");
    const known = new Set(["type", "properties", "required", "additionalProperties", "items", "enum", "anyOf", "description"]);
    const check = (s: unknown): void => {
      if (typeof s !== "object" || s === null) return;
      for (const [k, v] of Object.entries(s)) {
        expect(known).toContain(k);
        if (k === "properties") Object.values(v as object).forEach(check);
        else if (k === "items") check(v);
        else if (k === "anyOf") (v as unknown[]).forEach(check);
      }
    };
    for (const s of [S.ParsedResume, S.JobAnalysis, S.GapReport, S.DraftResume, S.Opinion, S.TruthReport]) {
      await send("read", s as z.ZodType, { text: "{}" }, { text: "{}" }).catch(() => {});
      check(bodies.at(-1)!.generationConfig.responseJsonSchema);
    }
  });
});
