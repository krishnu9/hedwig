import { chosenVersion, ownRun } from "@/lib/access";
import { UserError } from "@/lib/ai/errors";
import { currentUser } from "@/lib/auth";
import { log } from "@/lib/log";
import { renderVersion } from "@/lib/resume/render";
import { isLayout } from "@/lib/resume/types";

const TYPES = { pdf: "application/pdf", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" };

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await currentUser();
  const run = u && (await ownRun(u.id, (await params).id));
  const v = run && (await chosenVersion(run.id));
  if (!v) return new Response("Not found", { status: 404 });
  const q = new URL(req.url).searchParams;
  const layout = q.get("layout") ?? run.layout, format = q.get("format");
  if (!isLayout(layout) || (format !== "pdf" && format !== "docx")) return new Response("Bad request", { status: 400 });
  try {
    const r = await renderVersion(v.current.id, layout);
    const name = `${run.snapshot.contact.name} Resume`.replace(/[^\p{L}\p{N} ._-]/gu, "").trim() || "Resume";
    return new Response(new Uint8Array(r[format]), { headers: {
      "content-type": TYPES[format], "cache-control": "private, no-store",
      "content-disposition": `attachment; filename="Resume.${format}"; filename*=UTF-8''${encodeURIComponent(name)}.${format}`,
    } });
  } catch (e) {
    if (e instanceof UserError) return new Response(e.message, { status: 409 });
    log.error("Making a file failed", e, { run: run.id, layout });
    return new Response("The file could not be made. Try again.", { status: 500 });
  }
}
