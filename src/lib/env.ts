import { log } from "./log";

type Env = Record<string, string | undefined>;
export type EnvReport = { problems: string[]; warnings: string[] };

const isUrl = (v: string, ...protocols: string[]) => { try { return protocols.includes(new URL(v).protocol); } catch { return false; } };

/** Problems stop the program from starting. Warnings are settings that work but are probably not what was meant. */
export function readEnv(env: Env, role: "web" | "worker"): EnvReport {
  const problems: string[] = [], warnings: string[] = [];
  const production = env.NODE_ENV === "production";

  if (!env.DATABASE_URL) problems.push("DATABASE_URL is not set.");
  else if (!isUrl(env.DATABASE_URL, "postgres:", "postgresql:")) problems.push("DATABASE_URL must look like postgres://user:password@host:5432/name.");

  if (env.AI_MODE && !["cli", "live", "sample"].includes(env.AI_MODE)) problems.push(`AI_MODE is "${env.AI_MODE}". Use cli, live or sample.`);
  if (env.AI_MODE === "live" && !env.ANTHROPIC_API_KEY) problems.push("AI_MODE=live needs ANTHROPIC_API_KEY.");
  if (env.VERCEL && (env.AI_MODE || "cli") === "cli") problems.push("AI_MODE=cli needs a computer that is signed in to Claude Code. On Vercel, use live.");
  if (env.AI_MODE === "sample" && production) warnings.push("AI_MODE=sample gives canned answers, not real ones.");

  if (role === "web") {
    if (!env.BETTER_AUTH_SECRET) problems.push("BETTER_AUTH_SECRET is not set. Make one with: openssl rand -base64 32");
    else if (production && env.BETTER_AUTH_SECRET.length < 32) problems.push("BETTER_AUTH_SECRET is shorter than 32 characters. Make one with: openssl rand -base64 32 (everyone signs in again after a change)");
    if (env.BETTER_AUTH_URL) {
      if (!isUrl(env.BETTER_AUTH_URL, "http:", "https:")) problems.push("BETTER_AUTH_URL must be the app's full address, such as http://localhost:3000.");
      else if (production && env.BETTER_AUTH_URL.startsWith("http:") && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(new URL(env.BETTER_AUTH_URL).hostname)) warnings.push("BETTER_AUTH_URL is not https, so passwords and resumes travel unencrypted.");
    } else if (production) problems.push("BETTER_AUTH_URL is not set. It is the app's full address, such as http://localhost:3000.");
    if (!env.INVITE_CODE) warnings.push("INVITE_CODE is not set, so nobody can sign up.");
  }
  for (const k of ["RUNS_PER_DAY", "READS_PER_DAY", "CLAUDE_PARALLEL"]) if (env[k] && !(Number(env[k]) >= 1)) warnings.push(`${k} is not a number of 1 or more, so the default is used.`);
  return { problems, warnings };
}

/** Run once at startup, so a wrong setting is found then and not by the first visitor. */
export function requireEnv(role: "web" | "worker") {
  const { problems, warnings } = readEnv(process.env, role);
  for (const w of warnings) log.warn(`Settings: ${w}`);
  if (!problems.length) return;
  for (const p of problems) log.error(`Settings: ${p}`);
  log.error("Not starting. Fix the settings above in .env or the environment.");
  process.exit(1);
}
