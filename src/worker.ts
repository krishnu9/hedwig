import { pool } from "@/db";
import { AI } from "@/lib/ai/config";
import { cliProblem } from "@/lib/ai/providers/cli";
import { requireEnv } from "@/lib/env";
import { beat, BEAT_SECONDS } from "@/lib/health";
import { cleanUp, failStale, handleAnalyze, handleGenerate, handleParse } from "@/lib/jobs/handlers";
import { log } from "@/lib/log";
import { boss, QUEUES } from "@/lib/queue";

requireEnv("worker");
const MODES = { cli: "cli, Claude Code on this computer", live: "live, Anthropic API", sample: "sample, no real AI" };
const b = await boss();
const on = (queue: string, localConcurrency: number, handle: (id: string) => Promise<void>) =>
  b.work<{ id: string }>(queue, { localConcurrency, batchSize: 1, pollingIntervalSeconds: 1 }, async (batch) => { for (const j of batch) await handle(j.data.id); });
/** Does it now and then again at intervals. A failure, such as a database restart, is logged and the next turn tries again. */
const repeat = (what: string, seconds: number, fn: () => Promise<unknown>) => {
  const go = () => fn().catch((e) => log.error(`${what} failed`, e));
  void go();
  return setInterval(go, seconds * 1000);
};

await on(QUEUES.parse, 2, handleParse);
await on(QUEUES.analyze, 2, handleAnalyze);
await on(QUEUES.generate, 2, async (id) => { await handleGenerate(id); });
const timers = [repeat("Heartbeat", BEAT_SECONDS, beat), repeat("Closing stalled work", 5 * 60, failStale), repeat("Clean-up", 24 * 3600, cleanUp)];
log.info(`Worker ready (AI mode: ${MODES[AI.mode]}).`);
if (AI.mode === "cli") void cliProblem().then((p) => { if (p) log.error(p); });

let stopping = false;
for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, async () => {
  if (stopping) return;
  stopping = true;
  timers.forEach(clearInterval);
  log.info("Worker stopping. Work under way gets 20 seconds, and continues at the next start if it needs longer.");
  try { await b.stop({ graceful: true, timeout: 20_000 }); await pool.end(); } catch (e) { log.error("Stopping failed", e); }
  process.exit(0);
});
