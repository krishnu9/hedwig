import { AI } from "@/lib/ai/config";
import { failStale, handleAnalyze, handleGenerate, handleParse } from "@/lib/jobs/handlers";
import { boss, QUEUES } from "@/lib/queue";

const b = await boss();
const on = (queue: string, localConcurrency: number, handle: (id: string) => Promise<void>) =>
  b.work<{ id: string }>(queue, { localConcurrency, batchSize: 1, pollingIntervalSeconds: 1 }, async (batch) => { for (const j of batch) await handle(j.data.id); });

await on(QUEUES.parse, 2, handleParse);
await on(QUEUES.analyze, 2, handleAnalyze);
await on(QUEUES.generate, 2, handleGenerate);
await failStale();
setInterval(() => failStale().catch((e) => console.error(e)), 5 * 60_000);
console.log(`Worker ready (AI mode: ${AI.sample ? "sample, no real AI" : "live"}).`);

for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, async () => { await b.stop({ graceful: true, timeout: 20_000 }); process.exit(0); });
