import { ownRunState } from "@/lib/access";
import { currentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Streams a run's progress until it ends. The browser reconnects by itself if this closes. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await currentUser();
  const { id } = await params;
  if (!u || !(await ownRunState(u.id, id))) return new Response("Not found", { status: 404 });
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(c) {
      let last = "", quiet = 0;
      const until = Date.now() + 4.5 * 60_000; // then the browser reconnects, which checks the sign-in again
      try {
        while (!req.signal.aborted && Date.now() < until) {
          const r = await ownRunState(u.id, id);
          if (!r) break;
          const now = JSON.stringify(r);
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
