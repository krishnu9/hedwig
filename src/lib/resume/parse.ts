import { extractText, getDocumentProxy } from "unpdf";
import { UserError } from "@/lib/ai/client";
import type { ParsedResume } from "@/lib/ai/schemas";
import { isListItem, openDocx, paragraphs, paraText } from "./docx-xml";
import type { Contact, Fact, FactMeta, FactKind } from "./types";

export type SourceLine = { n: number; text: string };
export const MAX_FILE = 5 * 1024 * 1024;
/** Page-header lines are numbered from here, so they never collide with body paragraphs. */
export const HEADER_BASE = 90_000;
const MAX_CHARS = 60_000;

/** Decides by content, not by file name. */
export function fileKind(b: Buffer): "docx" | "pdf" | null {
  if (b.subarray(0, 1024).includes("%PDF-")) return "pdf";
  if (b.length > 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 3 && b[3] === 4) return "docx";
  return null;
}

export async function readLines(file: Buffer, kind: "docx" | "pdf"): Promise<SourceLine[]> {
  let lines: SourceLine[];
  try {
    if (kind === "docx") {
      const { main, read, headerNames } = await openDocx(file);
      lines = paragraphs(main).map((p, n) => ({ n, text: `${isListItem(p) ? "• " : ""}${paraText(p).replace(/\s+/g, " ").trim()}` }));
      let h = HEADER_BASE;
      const head: SourceLine[] = [];
      for (const name of headerNames) {
        const d = await read(name);
        if (d) for (const p of paragraphs(d)) head.push({ n: h++, text: paraText(p).replace(/\s+/g, " ").trim() });
      }
      lines = [...head, ...lines];
    } else {
      lines = (await pdfText(file)).split("\n").map((text, n) => ({ n, text: text.replace(/\s+/g, " ").trim() }));
    }
  } catch {
    throw new UserError(kind === "pdf" ? "This PDF could not be opened. If it has a password, remove it, or upload the Word version." : "This Word file could not be opened. Save it again as .docx and retry.");
  }
  lines = lines.filter((l) => l.text && l.text !== "•");
  const chars = lines.reduce((s, l) => s + l.text.length, 0);
  if (chars < 150) throw new UserError("There is almost no readable text in this file. It may be a scan or an image. Upload a version with selectable text.");
  if (chars > MAX_CHARS) throw new UserError("This file is much longer than a resume. Upload a version under about 15 pages.");
  return lines;
}

export async function pdfText(file: Buffer): Promise<string> {
  const pdf = await getDocumentProxy(new Uint8Array(file));
  const { text } = await extractText(pdf, { mergePages: false });
  return text.join("\n");
}

const newId = () => `f_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
const squash = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** Turns the parser's output into facts, marking any wording that is not in the upload. */
export function toFacts(p: ParsedResume, lines: SourceLine[]): { contact: Contact; facts: Fact[] } {
  const source = squash(lines.map((l) => l.text).join(" "));
  const known = new Set(lines.filter((l) => l.n < HEADER_BASE).map((l) => l.n));
  const facts: Fact[] = [];
  const add = (kind: FactKind, text: string, para: number | null, meta: FactMeta = {}, parentId: string | null = null) => {
    if (!text.trim()) return null;
    const m: FactMeta = Object.fromEntries(Object.entries(meta).filter(([, v]) => v));
    if (para !== null && known.has(para)) m.para = para;
    if ([text, meta.org, meta.start, meta.end].some((s) => s && !source.includes(squash(s)))) m.check = true;
    const f: Fact = { id: newId(), parentId, kind, source: "resume", text: text.trim(), meta: m };
    facts.push(f);
    return f.id;
  };
  if (p.summary) add("summary", p.summary.text, p.summary.para);
  for (const e of p.experience) {
    const id = add("experience", e.title || e.company, e.para, { org: e.title ? e.company : "", location: e.location, start: e.start, end: e.end });
    if (id) for (const b of e.bullets) add("bullet", b.text, b.para, {}, id);
  }
  for (const e of p.projects) {
    const id = add("project", e.name, e.para, { org: e.detail, start: e.start, end: e.end });
    if (id) for (const b of e.bullets) add("bullet", b.text, b.para, {}, id);
  }
  for (const s of p.skills) add("skill", s.name, s.para, { group: s.group });
  for (const e of p.education) add("education", e.degree || e.school, e.para, { org: e.degree ? e.school : "", location: e.location, start: e.start, end: e.end });
  for (const c of p.certifications) add("certification", c.text, c.para);
  return { contact: { ...p.contact, links: p.contact.links.filter(Boolean) }, facts };
}
