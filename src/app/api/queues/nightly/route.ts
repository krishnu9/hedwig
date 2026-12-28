import { handleCallback } from "@vercel/queue";
import { HOSTED } from "@/lib/hosted";
import { cleanUp, failStale } from "@/lib/jobs/handlers";

/** What the worker does at intervals. On Vercel a schedule asks for it once a day (see vercel.json). */
const nightly = handleCallback(async () => { await failStale(); await cleanUp(); });

export const POST = HOSTED ? nightly : () => new Response("Not found", { status: 404 });
