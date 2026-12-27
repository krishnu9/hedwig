import { ownRun } from "@/lib/access";
import { currentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Streams a run's progress until it ends. The browser reconnects by itself if this closes. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await currentUser();
  const { id } = await params;
  if (!u || !(await ownRun(u.id, id))) return new Response("Not found", { status: 404 });
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(c) {
      let last = "", quiet = 0;
      try {
        while (!req.signal.aborted) {
          const r = await ownRun(u.id, id);
          if (!r) break;
          const now = JSON.stringify({ status: r.status, progress: r.progress, error: r.error });
          if (now !== last) { c.enqueue(enc.encode(`data: ${now}\n\n`)); last = now; quiet = 0; }
          else if (++quiet % 15 === 0) c.enqueue(enc.encode(": still working\n\n"));
          if (r.status === "done" || r.status === "failed") break;
          await new Promise((ok) => setTimeout(ok, 1000));
        }
      } catch { /* the browser left */ }
      try { c.close(); } catch { /* already closed */ }
    },
  });
  return new Response(stream, { headers: { "content-type": "text/event-stream", "cache-control": "no-cache, no-transform", "x-accel-buffering": "no" } });
}
