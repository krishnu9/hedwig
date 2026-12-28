import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { callAgent } from "@/lib/ai/client";
import { AI } from "@/lib/ai/config";
import { cliProblem } from "@/lib/ai/providers/cli";
import * as S from "@/lib/ai/schemas";

type Reply = { json?: object; stderr?: string; code?: number; wait?: number };
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "fake-claude-"));
  vi.stubEnv("AI_MODE", "cli");
  vi.stubEnv("CLAUDE_BIN", path.resolve(import.meta.dirname, "fake/claude.mjs"));
  vi.stubEnv("FAKE_CLAUDE_DIR", dir);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => { rmSync(dir, { recursive: true, force: true }); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

const replies = (...rs: Reply[]) => rs.forEach((r, i) => writeFileSync(`${dir}/reply-${i}.json`, JSON.stringify(r)));
const calls = () => readdirSync(dir).filter((f) => f.startsWith("call-")).sort().map((f) => JSON.parse(readFileSync(`${dir}/${f}`, "utf8")));
const good = (structured_output: unknown): Reply => ({ json: { type: "result", subtype: "success", is_error: false, stop_reason: "end_turn", result: "", structured_output, usage: { input_tokens: 10, cache_read_input_tokens: 5, output_tokens: 7 } } });
const failed = (result: string): Reply => ({ code: 1, json: { type: "result", subtype: "success", is_error: true, result } });
const usage = { input: 0, output: 0 };
const ask = (schema: z.ZodType = z.object({ n: z.number() })) => callAgent({ agent: "t", task: "write", system: "be brief", input: "private resume text", schema, effort: "high", usage });

describe("Claude Code client", () => {
  it("asks without tools or an API key, and reads the answer", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "leftover"); vi.stubEnv("ANTHROPIC_AUTH_TOKEN", "leftover"); vi.stubEnv("GEMINI_API_KEY", "leftover"); vi.stubEnv("CLAUDE_MODEL", "sonnet");
    replies(good({ n: 4 }));
    expect(await ask()).toEqual({ n: 4 });
    const [c] = calls();
    const after = (flag: string) => c.args[c.args.indexOf(flag) + 1];
    expect(c.args).toEqual(expect.arrayContaining(["-p", "--safe-mode", "--strict-mcp-config", "--no-session-persistence"]));
    expect([after("--tools"), after("--model"), after("--effort"), after("--system-prompt")]).toEqual(["", "sonnet", "high", "be brief"]);
    expect(c.stdin).toBe("private resume text");
    expect(c.args.join(" ")).not.toContain("private");
    for (const k of ["GEMINI_API_KEY", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "DATABASE_URL", "BETTER_AUTH_SECRET"]) expect(c.env).not.toHaveProperty(k);
    expect(c.cwd).not.toBe(process.cwd());
    expect(usage).toEqual({ input: 15, output: 7 });
  });
  it("sends every agent's schema without the line Claude Code rejects", async () => {
    const all = [S.ParsedResume, S.JobAnalysis, S.GapReport, S.DraftResume, S.Opinion, S.TruthReport];
    replies(...all.flatMap(() => [good({}), good({})]));
    for (const s of all) await expect(ask(s)).rejects.toThrow(/incomplete twice/);
    for (const c of calls()) {
      const format = JSON.parse(c.args[c.args.indexOf("--json-schema") + 1]);
      expect(format).not.toHaveProperty("$schema");
      expect(format).toMatchObject({ type: "object", additionalProperties: false });
    }
  });
  it("asks once more when the answer is missing or wrong", async () => {
    replies({ code: 1, json: { subtype: "error_max_structured_output_retries", is_error: true } }, good({ n: 5 }));
    expect(await ask()).toEqual({ n: 5 });
  });
  it.each<[string, Reply, RegExp]>([
    ["a missing sign-in", failed("Not logged in · Please run /login"), /claude auth login/],
    ["the plan's limit, with the reset time", failed("You've hit your session limit · resets 3pm"), /usage limit.*resets 3pm/],
    ["a model the plan lacks", failed("There's an issue with the selected model (x). It may not exist or you may not have access to it."), /CLAUDE_MODEL/],
    ["a refusal", { json: { subtype: "success", is_error: false, stop_reason: "refusal", result: "" } }, /declined/],
    ["an old version", { code: 1, stderr: "error: unknown option '--safe-mode'" }, /claude update/],
    ["a crash", { code: 2, stderr: "boom" }, /stopped with an error/],
  ])("explains %s without asking again", async (_, reply, message) => {
    replies(reply, good({ n: 1 }));
    await expect(ask()).rejects.toThrow(message);
    expect(calls()).toHaveLength(1);
  });
  it("explains a missing program", async () => {
    vi.stubEnv("CLAUDE_BIN", "/nowhere/claude");
    await expect(ask()).rejects.toThrow(/not found/);
    expect(await cliProblem()).toMatch(/not found/);
  });
  it("stops a call that takes too long", async () => {
    vi.spyOn(AI, "cliTimeoutMs", "get" as never).mockReturnValue(300 as never);
    replies({ ...good({ n: 1 }), wait: 20_000 });
    await expect(ask()).rejects.toThrow(/too long/);
  });
  it("runs no more calls at once than allowed", async () => {
    vi.stubEnv("CLAUDE_PARALLEL", "2");
    replies(...Array.from({ length: 5 }, () => ({ ...good({ n: 1 }), wait: 200 })));
    await Promise.all(Array.from({ length: 5 }, () => ask()));
    const cs = calls();
    expect(cs).toHaveLength(5);
    for (const c of cs) expect(cs.filter((o) => o.started <= c.started && o.ended > c.started).length).toBeLessThanOrEqual(2);
  });
  it("checks the sign-in", async () => {
    replies({ json: { loggedIn: true } }, { code: 1, json: { loggedIn: false } });
    expect(await cliProblem()).toBeNull();
    expect(await cliProblem()).toMatch(/not signed in/);
  });
});
