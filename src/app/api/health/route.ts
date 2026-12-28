import { connection } from "next/server";
import { workerAlive } from "@/lib/health";
import { log } from "@/lib/log";

/** For uptime checks. 503 when the database cannot be reached; "worker" is false when nothing is processing uploads and jobs. */
export async function GET() {
  await connection();
  const reply = (status: number, body: object) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
  try { return reply(200, { ok: true, database: true, worker: await workerAlive() }); }
  catch (e) { log.error("Health check failed", e); return reply(503, { ok: false, database: false, worker: false }); }
}
