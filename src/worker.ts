import { AI } from "@/lib/ai/config";
import { cliProblem } from "@/lib/ai/providers/cli";
import { failStale, handleAnalyze, handleGenerate, handleParse } from "@/lib/jobs/handlers";
import { boss, QUEUES } from "@/lib/queue";

const MODES = { cli: "cli, Claude Code on this computer", live: "live, Anthropic API", sample: "sample, no real AI" };
const b = await boss();
const on = (queue: string, localConcurrency: number, handle: (id: string) => Promise<void>) =>
  b.work<{ id: string }>(queue, { localConcurrency, batchSize: 1, pollingIntervalSeconds: 1 }, async (batch) => { for (const j of batch) await handle(j.data.id); });

await on(QUEUES.parse, 2, handleParse);
await on(QUEUES.analyze, 2, handleAnalyze);
await on(QUEUES.generate, 2, handleGenerate);
await failStale();
setInterval(() => failStale().catch((e) => console.error(e)), 5 * 60_000);
console.log(`Worker ready (AI mode: ${MODES[AI.mode]}).`);
if (AI.mode === "cli") void cliProblem().then((p) => { if (p) console.error(p); });

for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, async () => { await b.stop({ graceful: true, timeout: 20_000 }); process.exit(0); });
