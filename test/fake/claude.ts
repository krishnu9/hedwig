#!/usr/bin/env node
/* A stand-in for the claude program. FAKE_CLAUDE_DIR holds the replies to give in order, and receives what each call was sent. */
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

const dir = process.env.FAKE_CLAUDE_DIR;
const started = Date.now();
let stdin = "";
for await (const c of process.stdin) stdin += c;
// Renaming is atomic, so calls running side by side never take the same reply.
type Reply = { json?: object; stderr?: string; code?: number; wait?: number };
let reply: Reply | undefined, n = 0;
for (; !reply; n++) {
  if (!existsSync(`${dir}/reply-${n}.json`) && !existsSync(`${dir}/taken-${n}.json`)) { console.error("no reply left"); process.exit(9); }
  try { renameSync(`${dir}/reply-${n}.json`, `${dir}/taken-${n}.json`); reply = JSON.parse(readFileSync(`${dir}/taken-${n}.json`, "utf8")); } catch { /* taken by another call */ }
}
if (reply.wait) await sleep(reply.wait);
writeFileSync(`${dir}/call-${n - 1}.json`, JSON.stringify({ args: process.argv.slice(2), stdin, env: process.env, cwd: process.cwd(), started, ended: Date.now() }));
if (reply.stderr) process.stderr.write(reply.stderr);
if (reply.json) process.stdout.write(JSON.stringify(reply.json));
process.exitCode = reply.code ?? 0;
