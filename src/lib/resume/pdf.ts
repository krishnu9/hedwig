import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { UserError } from "@/lib/ai/errors";

const run = promisify(execFile);
const g = globalThis as unknown as { office?: Promise<unknown>; officeHome?: string };

async function inTemp<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "resume-"));
  try { return await fn(dir); } finally { await rm(dir, { recursive: true, force: true }); }
}

/** A missing program is something the person running the app can fix, so it is named. */
function missing(program: string) {
  return (e: NodeJS.ErrnoException): never => {
    if (e.code === "ENOENT") throw new UserError(`${program} is not installed on the computer that runs this app, so the file could not be made.`);
    throw e;
  };
}

/** DOCX to PDF. LibreOffice allows one conversion per settings folder, so calls in a process take turns. */
export function docxToPdf(docx: Buffer): Promise<Buffer> {
  const job = (g.office ?? Promise.resolve()).catch(() => {}).then(() => inTemp(async (dir) => {
    g.officeHome ??= await mkdtemp(path.join(os.tmpdir(), "office-"));
    await writeFile(path.join(dir, "resume.docx"), docx);
    await run("soffice", [`-env:UserInstallation=file://${g.officeHome}`, "--headless", "--norestore", "--convert-to", "pdf", "--outdir", dir, path.join(dir, "resume.docx")], { timeout: 90_000 }).catch(missing("LibreOffice"));
    return await readFile(path.join(dir, "resume.pdf"));
  })).catch(async (e) => {
    // A stuck LibreOffice keeps its settings folder locked, so the next conversion starts with a fresh one.
    const home = g.officeHome;
    g.officeHome = undefined;
    if (home) await rm(home, { recursive: true, force: true }).catch(() => {});
    throw e;
  });
  g.office = job;
  return job;
}

export function pdfToPng(pdf: Buffer, page: number, dpi = 110): Promise<Buffer> {
  return inTemp(async (dir) => {
    await writeFile(path.join(dir, "in.pdf"), pdf);
    await run("pdftoppm", ["-png", "-singlefile", "-r", String(dpi), "-f", String(page), "-l", String(page), path.join(dir, "in.pdf"), path.join(dir, "out")], { timeout: 30_000 }).catch(missing("poppler"));
    return readFile(path.join(dir, "out.png"));
  });
}
