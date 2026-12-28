import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import { log } from "@/lib/log";
import { AI } from "../config";
import { UserError } from "../errors";
import type { Attempt, Call } from "./types";

/* Asks through the Claude Code program on this computer, with the Claude account signed in there. */

const bin = () => process.env.CLAUDE_BIN || "claude";
const SIGN_IN = "Claude Code is not signed in on this computer. Run `claude auth login` in a terminal, then try again.";

/** With -p, Claude Code prefers an API key over the sign-in, so a leftover key must not reach it. It has no use for the app's own secrets either. */
const WITHHELD = ["GEMINI_API_KEY", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "DATABASE_URL", "BETTER_AUTH_SECRET", "INVITE_CODE", "POSTGRES_PASSWORD"];
function cleanEnv() {
  const env = { ...process.env };
  for (const k of WITHHELD) delete env[k];
  return env;
}

/* ---- running the program ---- */

const running = new Set<number>();
let home: string | undefined;
/** An empty folder to run in, so nothing in the project is picked up. */
function workDir() {
  if (home) return home;
  home = mkdtempSync(path.join(os.tmpdir(), "resume-claude-"));
  process.on("exit", () => {
    for (const pid of running) killGroup(pid);
    rmSync(home!, { recursive: true, force: true });
  });
  return home;
}
function killGroup(pid: number) { try { process.kill(-pid, "SIGKILL"); } catch { /* already gone */ } }

type Output = { code: number | null; stdout: string; stderr: string; timedOut: boolean };
function runClaude(args: string[], input: string, timeoutMs: number): Promise<Output> {
  return new Promise((resolve, reject) => {
    // Its own process group: Ctrl+C reaches only the worker, which first lets work finish and then stops these on exit.
    const p = spawn(/* turbopackIgnore: true */ bin(), args, { cwd: workDir(), env: cleanEnv(), stdio: "pipe", detached: true });
    const out: Buffer[] = [], err: Buffer[] = [];
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; if (p.pid) killGroup(p.pid); }, timeoutMs);
    const done = () => { clearTimeout(timer); if (p.pid) running.delete(p.pid); };
    if (p.pid) running.add(p.pid);
    p.stdout.on("data", (b: Buffer) => out.push(b));
    p.stderr.on("data", (b: Buffer) => err.push(b));
    p.stdin.on("error", () => {}); // it may exit before reading everything; the exit code says why
    p.on("error", (e: NodeJS.ErrnoException) => {
      done();
      reject(e.code === "ENOENT" || e.code === "EACCES"
        ? new UserError("Claude Code was not found on this computer. Install it from https://claude.com/claude-code, or set CLAUDE_BIN to its full path.")
        : e);
    });
    p.on("close", (code) => { done(); resolve({ code, stdout: Buffer.concat(out).toString(), stderr: Buffer.concat(err).toString(), timedOut }); });
    p.stdin.end(input);
  });
}

/* A tailoring run has five judges and two runs can overlap. Extra calls wait here for a free place. */
let active = 0;
const waiting: (() => void)[] = [];
async function inTurn<T>(fn: () => Promise<T>): Promise<T> {
  if (active < AI.cliParallel) active++;
  else await new Promise<void>((ok) => waiting.push(ok)); // the finishing call hands over its place
  try { return await fn(); } finally {
    const next = waiting.shift();
    if (next) next(); else active--;
  }
}

/* ---- one question ---- */

type Result = {
  is_error?: boolean; subtype?: string; result?: string; stop_reason?: string | null; structured_output?: unknown;
  usage?: { input_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number; output_tokens?: number };
};

export async function askCli<T>(call: Call<T>): Promise<Attempt> {
  const { $schema: _, ...format } = z.toJSONSchema(call.schema); // Claude Code rejects a schema that names its dialect
  const o = await inTurn(() => runClaude([
    "-p", "--model", AI.cliModel, "--effort", call.effort,
    "--system-prompt", call.system, "--json-schema", JSON.stringify(format), "--output-format", "json",
    // The text comes from strangers: no tools, and none of the user's own hooks, plugins or servers.
    "--tools", "", "--safe-mode", "--strict-mcp-config", "--no-session-persistence",
  ], call.input, AI.cliTimeoutMs));
  if (o.timedOut) throw new UserError("Claude took too long to answer. Try again in a few minutes.");

  let r: Result;
  try { r = JSON.parse(o.stdout); } catch {
    const said = (o.stderr || o.stdout).trim().slice(0, 500);
    log.error("Claude Code stopped", undefined, { agent: call.agent, code: o.code, said });
    if (/unknown option/i.test(said)) throw new UserError("Claude Code on this computer is too old for this app. Run `claude update`, then try again.");
    throw new UserError("Claude Code stopped with an error. The worker's log has the details.");
  }
  if (call.usage && r.usage) {
    call.usage.input += (r.usage.input_tokens ?? 0) + (r.usage.cache_read_input_tokens ?? 0) + (r.usage.cache_creation_input_tokens ?? 0);
    call.usage.output += r.usage.output_tokens ?? 0;
  }
  if (r.stop_reason === "refusal") throw new UserError("Claude declined to process this text. Check that it is a normal resume or job description.");
  // Failures such as a missing sign-in arrive with subtype "success", so is_error decides.
  if (r.is_error && r.subtype === "success") throw explain(call.agent, r.result ?? "");
  if (r.structured_output === undefined || r.structured_output === null) return { problem: `no structured answer (${r.subtype})` };
  return { value: r.structured_output };
}

function explain(agent: string, said: string): UserError {
  log.error("Claude Code returned an error", undefined, { agent, said });
  if (/hit your .*limit|usage limit/i.test(said)) return new UserError(`Your Claude plan's usage limit is reached. Claude says: ${said.slice(0, 200)}`);
  if (/safeguards flagged|can't help with this|usage policy/i.test(said)) return new UserError("Claude declined to process this text. Check that it is a normal resume or job description.");
  if (/not logged in|signed in|authenticat|login|\/login/i.test(said)) return new UserError(SIGN_IN);
  if (/model/i.test(said) && /access|exist|available/i.test(said)) return new UserError(`Your Claude account cannot use the model ${AI.cliModel}. Set CLAUDE_MODEL to one it can use, such as sonnet.`);
  if (/rate limit|limiting requests|overloaded|\b(429|529)\b/i.test(said)) return new UserError("Claude is busy right now. Try again in a few minutes.");
  return new UserError("Claude Code returned an error. Try again in a few minutes. The worker's log has the details.");
}

/** For the worker's start: what is wrong with the sign-in, or null if it is fine. */
export async function cliProblem(): Promise<string | null> {
  try {
    const o = await runClaude(["auth", "status"], "", 20_000);
    return (JSON.parse(o.stdout) as { loggedIn?: boolean }).loggedIn ? null : SIGN_IN;
  } catch (e) {
    return e instanceof UserError ? e.message : "Could not check the Claude Code sign-in. Run `claude auth status` in a terminal to see why.";
  }
}
