import { DOMParser, XMLSerializer, type Document, type Element, type Node } from "@xmldom/xmldom";
import JSZip from "jszip";

export const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const MAX_XML = 20_000_000;

/** Counts while unpacking, because the size a ZIP file states about itself can be false. */
function inflate(f: JSZip.JSZipObject): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    const s = f.nodeStream();
    s.on("data", (b: Buffer) => {
      size += b.length;
      if (size > MAX_XML) { s.pause(); reject(new Error("document too large")); } else chunks.push(b);
    });
    s.on("error", reject);
    s.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
  });
}

export async function openDocx(file: Buffer) {
  const zip = await JSZip.loadAsync(file);
  const read = async (name: string) => {
    const f = zip.file(name);
    if (!f) return null;
    return new DOMParser({ onError: (level, msg) => { if (level === "fatalError") throw new Error(msg); } })
      .parseFromString(await inflate(f), "text/xml");
  };
  const main = await read("word/document.xml");
  if (!main) throw new Error("not a Word document");
  return { zip, main, read, headerNames: Object.keys(zip.files).filter((n) => /^word\/header\d*\.xml$/.test(n)) };
}
export const serialize = (d: Document) => new XMLSerializer().serializeToString(d);

export const isEl = (n: Node | null | undefined, name?: string): n is Element =>
  !!n && n.nodeType === 1 && (name === undefined || ((n as Element).namespaceURI === W && (n as Element).localName === name));

const inFallback = (n: Node) => { for (let p = n.parentNode; p; p = p.parentNode) if ((p as Element).localName === "Fallback") return true; return false; };

/** Every paragraph in reading order, tables and text boxes included. */
export const paragraphs = (d: Document): Element[] => Array.from(d.getElementsByTagNameNS(W, "p")).filter((p) => !inFallback(p));

/** Runs that belong to this paragraph and not to a text box nested in it. */
export function runsOf(p: Element): Element[] {
  const out: Element[] = [];
  const walk = (n: Node) => { for (let c = n.firstChild; c; c = c.nextSibling) { if (isEl(c, "p") || isEl(c, "del")) continue; if (isEl(c, "r")) out.push(c); if (isEl(c)) walk(c); } };
  walk(p);
  return out;
}
export function runText(r: Element): string {
  let s = "";
  for (let c = r.firstChild; c; c = c.nextSibling) {
    if (isEl(c, "t")) s += c.textContent ?? "";
    else if (isEl(c, "tab")) s += "\t";
    else if (isEl(c, "br") || isEl(c, "cr")) s += " ";
    else if (isEl(c, "noBreakHyphen")) s += "-";
  }
  return s;
}
export const paraText = (p: Element) => runsOf(p).map(runText).join("");
export const childEl = (e: Element | null | undefined, name: string): Element | null => {
  for (let c = e?.firstChild; c; c = c.nextSibling) if (isEl(c, name)) return c;
  return null;
};
export function isListItem(p: Element): boolean {
  const pPr = childEl(p, "pPr");
  return !!childEl(pPr, "numPr") || /list|bullet/i.test(childEl(pPr, "pStyle")?.getAttributeNS(W, "val") ?? "");
}
