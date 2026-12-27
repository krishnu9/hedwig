/** Redraws the template thumbnails in public/templates from an invented resume. Run after changing a template. */
import { writeFile } from "node:fs/promises";
import { reviseResume, analyzeJob, parseResume } from "@/lib/ai/sample";
import { readLines, toFacts } from "@/lib/resume/parse";
import { docxToPdf, pdfToPng } from "@/lib/resume/pdf";
import { renderTemplate } from "@/lib/resume/templates";
import { TEMPLATE_IDS } from "@/lib/resume/types";
import { SAMPLE_JOB, sampleDocx } from "../test/fixtures";

const lines = await readLines(await sampleDocx(), "docx");
const snap = toFacts(parseResume(lines), lines);
const content = reviseResume({ job: analyzeJob(SAMPLE_JOB), snap, targets: { supported: [], unsupported: [] } }, null!);
for (const id of TEMPLATE_IDS) await writeFile(`public/templates/${id}.png`, await pdfToPng(await docxToPdf(await renderTemplate(id, content, snap)), 1, 80));
