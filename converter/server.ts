import { createServer } from "node:http";
import { docxToPdf, pdfToPng } from "./convert.ts";

/* Makes PDFs and previews for the website where that cannot run LibreOffice itself, as on Vercel.
   It checks no sign-in: only the website may be able to reach it. */

const MAX_BYTES = 20_000_000;

const server = createServer(async (req, res) => {
  const reply = (status: number, type: string, body: string | Buffer) => { res.writeHead(status, { "content-type": type }).end(body); };
  try {
    const url = new URL(req.url ?? "/", "http://converter");
    if (req.method !== "POST") return reply(url.pathname === "/" ? 200 : 404, "text/plain", "converter");
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const c of req) {
      size += c.length;
      if (size > MAX_BYTES) return reply(413, "text/plain", "too large");
      chunks.push(c);
    }
    const file = Buffer.concat(chunks);
    if (url.pathname === "/pdf") return reply(200, "application/pdf", await docxToPdf(file));
    if (url.pathname === "/png") {
      const page = Number(url.searchParams.get("page")), dpi = Number(url.searchParams.get("dpi"));
      if (!Number.isInteger(page) || page < 1 || !Number.isInteger(dpi) || dpi < 20 || dpi > 300) return reply(400, "text/plain", "bad page or dpi");
      return reply(200, "image/png", await pdfToPng(file, page, dpi));
    }
    reply(404, "text/plain", "not found");
  } catch (e) {
    console.error("Conversion failed", e);
    if (!res.headersSent) reply(500, "text/plain", "conversion failed");
    else res.end();
  }
});
server.listen(Number(process.env.PORT) || 80, () => console.log("Converter ready"));
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => server.close(() => process.exit(0)));
