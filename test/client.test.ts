import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

/* A local stand-in for the Claude API: checks what the app sends and how it reads each kind of answer. */
type Reply = { status?: number; stop?: string; text?: string };
let server: Server, replies: Reply[] = [], bodies: Record<string, unknown>[] = [], betas: string[] = [];
let call: typeof import("@/lib/ai/client").callAgent;

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c)).on("end", () => {
      bodies.push(JSON.parse(raw)); betas.push(String(req.headers["anthropic-beta"]));
      const r = replies.shift()!;
      if (r.status) { res.writeHead(r.status, { "content-type": "application/json", "x-should-retry": "false" }); return res.end(JSON.stringify({ type: "error", error: { type: "x", message: "no" } })); }
      res.writeHead(200, { "content-type": "text/event-stream" });
      const send = (type: string, d: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...d })}\n\n`);
      send("message_start", { message: { id: "m", type: "message", role: "assistant", model: "x", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } } });
      send("content_block_start", { index: 0, content_block: { type: "thinking", thinking: "", signature: "" } });
      send("content_block_stop", { index: 0 });
      if (r.text !== undefined) {
        send("content_block_start", { index: 1, content_block: { type: "text", text: "" } });
        send("content_block_delta", { index: 1, delta: { type: "text_delta", text: r.text } });
        send("content_block_stop", { index: 1 });
      }
      send("message_delta", { delta: { stop_reason: r.stop ?? "end_turn", stop_sequence: null }, usage: { output_tokens: 7 } });
      send("message_stop", {}); res.end();
    });
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  vi.stubEnv("ANTHROPIC_BASE_URL", `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  vi.stubEnv("ANTHROPIC_API_KEY", "local-stand-in");
  vi.stubEnv("AI_MODE", "live");
  vi.spyOn(console, "error").mockImplementation(() => {});
  ({ callAgent: call } = await import("@/lib/ai/client"));
});
afterAll(() => { server.close(); vi.unstubAllEnvs(); });
beforeEach(() => { bodies = []; betas = []; });

const usage = { input: 0, output: 0 };
const ask = (...r: Reply[]) => { replies = r; return call({ agent: "t", system: "s", input: "i", schema: z.object({ n: z.number() }), effort: "low", usage }); };

describe("Claude client", () => {
  it("sends the intended request and reads the answer", async () => {
    expect(await ask({ text: '{"n":4}' })).toEqual({ n: 4 });
    expect(bodies[0]).toMatchObject({ model: "claude-opus-5-6", stream: true, thinking: { type: "adaptive" }, fallbacks: "default", output_config: { effort: "low", format: { type: "json_schema" } } });
    expect(betas[0]).toContain("server-side-fallback-2026-07-01");
    expect(usage).toEqual({ input: 10, output: 7 });
  });
  it.each(["max_tokens", "schema_enforcement_failed"])("asks once more after %s", async (stop) => {
    expect(await ask({ stop, text: '{"n":' }, { text: '{"n":5}' })).toEqual({ n: 5 });
    expect(bodies).toHaveLength(2);
  });
  it("asks once more when nothing came back, then gives up", async () => {
    await expect(ask({ stop: "schema_enforcement_failed" }, { text: '{"n":"x"}' })).rejects.toThrow(/incomplete twice/);
  });
  it("explains a refusal without repeating it", async () => { await expect(ask({ stop: "refusal" })).rejects.toThrow(/declined/); expect(bodies).toHaveLength(1); });
  it("explains a bad key and a rate limit", async () => {
    await expect(ask({ status: 401 })).rejects.toThrow(/key was rejected/);
    await expect(ask({ status: 429 })).rejects.toThrow(/rate limiting/);
  });
  it("produces a strict schema for every agent", async () => {
    const { betaZodOutputFormat } = await import("@anthropic-ai/sdk/helpers/beta/zod");
    const S = await import("@/lib/ai/schemas");
    for (const s of [S.ParsedResume, S.JobAnalysis, S.GapReport, S.DraftResume, S.Opinion, S.TruthReport]) {
      const j = JSON.stringify(betaZodOutputFormat(s as z.ZodType).schema);
      expect(j).toContain('"additionalProperties":false'); expect(j).not.toMatch(/"(minimum|maximum|nullable|minLength)"/);
    }
  });
});
