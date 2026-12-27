import { PgBoss } from "pg-boss";
import { AI } from "./ai/config";
import { log } from "./log";

export const QUEUES = { parse: "parse-resume", analyze: "analyze-job", generate: "generate-resume" } as const;

const g = globalThis as unknown as { boss?: Promise<PgBoss> };

export function boss() {
  return (g.boss ??= (async () => {
    const b = new PgBoss({ connectionString: process.env.DATABASE_URL!, max: 4 });
    b.on("error", (e) => log.error("Queue error", e));
    await b.start();
    for (const name of Object.values(QUEUES)) {
      // One retry covers a worker that restarted or crashed; a missed heartbeat is how a crash is noticed. Handlers record their own failures.
      await b.createQueue(name, { retryLimit: 1, expireInSeconds: 1800 });
    }
    return b;
  })().catch((e) => { g.boss = undefined; throw e; }));
}

export async function enqueue(queue: (typeof QUEUES)[keyof typeof QUEUES], id: string) {
  await (await boss()).send(queue, { id }, { expireInSeconds: AI.jobMinutes * 60, heartbeatSeconds: 60 });
}
