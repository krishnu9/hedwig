import { handleCallback } from "@vercel/queue";
import { HOSTED } from "@/lib/hosted";
import { giveUp, handleAnalyze, handleGenerate, handleParse } from "@/lib/jobs/handlers";
import { enqueue, QUEUES, type Work } from "@/lib/queue";

export const maxDuration = 300;
const ATTEMPTS = 3;

/** Does one piece of background work. On Vercel only its queue can call this; elsewhere the worker does the work and this answers nothing. */
const work = handleCallback<Work>(async ({ queue, id }, { deliveryCount }) => {
  // Handlers record their own failures, so a repeat means the last attempt was cut off.
  if (deliveryCount > ATTEMPTS) return giveUp(queue, id);
  if (queue === QUEUES.parse) return handleParse(id);
  if (queue === QUEUES.analyze) return handleAnalyze(id);
  // A whole run can outlast one call, so each call does one step and asks for the next.
  if ((await handleGenerate(id, { oneStep: true })) === "more") await enqueue(QUEUES.generate, id);
}, { retry: () => ({ afterSeconds: 5 }) });

export const POST = HOSTED ? work : () => new Response("Not found", { status: 404 });
