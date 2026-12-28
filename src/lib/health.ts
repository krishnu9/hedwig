import { eq, sql } from "drizzle-orm";
import { db, heartbeats } from "@/db";
import { HOSTED } from "./hosted";

const WORKER = "worker";
export const BEAT_SECONDS = 15;

/** The worker says it is alive. */
export const beat = () => db.insert(heartbeats).values({ name: WORKER }).onConflictDoUpdate({ target: heartbeats.name, set: { seenAt: sql`now()` } });

/** Whether a worker has reported lately. Without one, uploads and jobs wait. On Vercel there is none: its queue starts the work. */
export async function workerAlive(): Promise<boolean> {
  if (HOSTED) return true;
  const [row] = await db.select({ alive: sql<boolean>`${heartbeats.seenAt} > now() - interval '1 second' * ${BEAT_SECONDS * 4}` }).from(heartbeats).where(eq(heartbeats.name, WORKER));
  return row?.alive ?? false;
}
