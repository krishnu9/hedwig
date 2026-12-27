import { and, eq } from "drizzle-orm";
import { getDocumentProxy } from "unpdf";
import { db, renders, resumes, runs, versions } from "@/db";
import { UserError } from "@/lib/ai/errors";
import { applyToOriginal } from "./original-layout";
import { docxToPdf } from "./pdf";
import { renderTemplate } from "./templates";
import type { Layout } from "./types";

/** The finished files for a version in a layout. Made once, then read from the database. */
export async function renderVersion(versionId: string, layout: Layout) {
  const where = and(eq(renders.versionId, versionId), eq(renders.layout, layout));
  const [hit] = await db.select().from(renders).where(where);
  if (hit) return hit;
  const [row] = await db.select({ content: versions.content, snapshot: runs.snapshot, resumeId: runs.resumeId })
    .from(versions).innerJoin(runs, eq(runs.id, versions.runId)).where(eq(versions.id, versionId));
  if (!row) throw new UserError("That resume no longer exists.");

  let docx: Buffer, notes: string[] = [];
  if (layout === "original") {
    const [r] = row.resumeId ? await db.select().from(resumes).where(eq(resumes.id, row.resumeId)) : [];
    if (!r?.parsed || r.kind !== "docx") throw new UserError("Original layout needs a Word upload. Upload your resume as .docx, or pick a template.");
    ({ docx, notes } = await applyToOriginal(r.file, row.content, r.parsed, row.snapshot));
  } else docx = await renderTemplate(layout, row.content, row.snapshot);
  const pdf = await docxToPdf(docx);
  const pages = (await getDocumentProxy(new Uint8Array(pdf))).numPages;
  await db.insert(renders).values({ versionId, layout, docx, pdf, pages, notes }).onConflictDoNothing();
  const [made] = await db.select().from(renders).where(where);
  if (!made) throw new UserError("That resume no longer exists.");
  return made;
}
