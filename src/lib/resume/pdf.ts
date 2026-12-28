import * as local from "../../../converter/convert";
import { UserError } from "@/lib/ai/errors";

/** A missing program is something the person running the app can fix, so it is named. */
const missing = (program: string) => (e: NodeJS.ErrnoException): never => {
  if (e.code === "ENOENT" && e.syscall?.startsWith("spawn")) throw new UserError(`${program} is not installed on the computer that runs this app, so the file could not be made.`);
  throw e;
};

/** Asks the converter service, where there is one (see converter/). */
async function ask(base: string, path: string, file: Buffer): Promise<Buffer> {
  const res = await fetch(new URL(path, base), { method: "POST", body: new Uint8Array(file), signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`The converter answered ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

export function docxToPdf(docx: Buffer): Promise<Buffer> {
  const at = process.env.CONVERTER_URL;
  return at ? ask(at, "pdf", docx) : local.docxToPdf(docx).catch(missing("LibreOffice"));
}

export function pdfToPng(pdf: Buffer, page: number, dpi = 110): Promise<Buffer> {
  const at = process.env.CONVERTER_URL;
  return at ? ask(at, `png?page=${page}&dpi=${dpi}`, pdf) : local.pdfToPng(pdf, page, dpi).catch(missing("poppler"));
}
