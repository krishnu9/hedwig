import { chosenVersion, ownRun } from "@/lib/access";
import { currentUser } from "@/lib/auth";
import { UserError } from "@/lib/ai/errors";
import { log } from "@/lib/log";
import { pdfToPng } from "@/lib/resume/pdf";
import { renderVersion } from "@/lib/resume/render";
import { isLayout } from "@/lib/resume/types";

export async function GET(req: Request, { params }: RouteContext<"/api/runs/[id]/preview">) {
  const u = await currentUser();
  const run = u && (await ownRun(u.id, (await params).id));
  const v = run && (await chosenVersion(run.id));
  if (!v) return new Response("Not found", { status: 404 });
  const q = new URL(req.url).searchParams;
  const layout = q.get("layout"), page = Number(q.get("page") ?? 1);
  if (!isLayout(layout)) return new Response("Bad request", { status: 400 });
  try {
    const r = await renderVersion(v.current.id, layout);
    if (!Number.isInteger(page) || page < 1 || page > r.pages) return new Response("Not found", { status: 404 });
    return new Response(new Uint8Array(await pdfToPng(r.pdf, page)), { headers: { "content-type": "image/png", "cache-control": "private, max-age=3600" } });
  } catch (e) {
    if (e instanceof UserError) return new Response(e.message, { status: 409 });
    log.error("Drawing a preview failed", e, { run: run.id, layout });
    return new Response("The preview could not be drawn.", { status: 500 });
  }
}
