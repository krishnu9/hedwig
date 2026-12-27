import type { Element } from "@xmldom/xmldom";
import { childEl, isEl, openDocx, paragraphs, paraText, runsOf, runText, serialize, W } from "./docx-xml";
import type { Fact, FactsSnapshot, ResumeContent } from "./types";

const squash = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
const XML_NS = "http://www.w3.org/XML/1998/namespace";

function setRunText(r: Element, text: string) {
  const doc = r.ownerDocument!;
  for (const c of Array.from(r.childNodes)) if (["t", "tab", "br", "cr", "noBreakHyphen"].some((n) => isEl(c, n))) r.removeChild(c);
  text.split("\t").forEach((piece, i) => {
    if (i) r.appendChild(doc.createElementNS(W, "w:tab"));
    if (!piece) return;
    const t = doc.createElementNS(W, "w:t");
    t.setAttributeNS(XML_NS, "xml:space", "preserve");
    t.appendChild(doc.createTextNode(piece));
    r.appendChild(t);
  });
}

/** Replaces a paragraph's wording and keeps its look, a typed bullet mark, and a bold "Label:" if there is one. */
export function setParagraphText(p: Element, text: string, label = "") {
  const runs = runsOf(p).map((r) => ({ r, s: runText(r) })).filter((x) => x.s);
  const full = runs.map((x) => x.s).join("");
  if (!runs.length) {
    const r = p.ownerDocument!.createElementNS(W, "w:r");
    p.appendChild(r);
    return setRunText(r, label + text);
  }
  const mark = /^[\s\u2022\u25aa\u25cf\u25e6\u2023\u00b7\uf0b7*\-\u2013]*(?=\S)/.exec(full)?.[0] ?? "";
  let pos = 0;
  const rest: typeof runs = [];
  let kept = 0;
  for (const x of runs) { pos += x.s.length; if (pos <= mark.length) kept = pos; else rest.push(x); }
  const lead = mark.slice(kept);
  if (label) {
    const colon = full.indexOf(":") + 1;
    let q = kept;
    const labelRuns = rest.filter((x) => (q += x.s.length) <= colon + 1);
    const bodyRuns = rest.slice(labelRuns.length);
    if (colon > 0 && labelRuns.length && bodyRuns.length) {
      labelRuns.forEach((x, i) => setRunText(x.r, i ? "" : lead + label));
      const main = longest(bodyRuns);
      bodyRuns.forEach((x) => setRunText(x.r, x === main ? text : ""));
      return;
    }
  }
  const main = longest(rest);
  rest.forEach((x) => setRunText(x.r, x === main ? lead + label + text : ""));
}
const longest = <T extends { s: string }>(xs: T[]) => xs.reduce((a, b) => (b.s.length > a.s.length ? b : a));

function removeParagraph(p: Element) {
  const parent = p.parentNode as Element | null;
  if (!parent) return;
  // A cell must keep one paragraph, and a paragraph holding section settings must stay.
  const siblings = Array.from(parent.childNodes).filter((n) => isEl(n, "p")).length;
  if ((parent.localName === "tc" && siblings === 1) || childEl(childEl(p, "pPr"), "sectPr")) runsOf(p).forEach((r) => setRunText(r, ""));
  else parent.removeChild(p);
}

/** Writes texts into the given paragraphs, copying the last one or removing extras as needed. */
function fill(ps: Element[], texts: { text: string; label?: string }[]) {
  let last = ps[0]!;
  texts.forEach((t, i) => {
    let p = ps[i];
    if (!p) { p = last.cloneNode(true) as Element; last.parentNode!.insertBefore(p, last.nextSibling); }
    setParagraphText(p, t.text, t.label);
    last = p;
  });
  ps.slice(texts.length).forEach(removeParagraph);
}

/** Swaps an edited detail (a title, a date) where it sits inside a single run. */
function swap(ps: Element[], from: string, to: string): boolean {
  for (const p of ps) for (const r of runsOf(p)) { const s = runText(r); if (s.includes(from)) { setRunText(r, s.replace(from, to)); return true; } }
  return false;
}

/**
 * Puts tailored wording into the user's own Word file.
 * `before` is what the file said when it was uploaded; `snap` is the profile the resume was written from.
 */
export async function applyToOriginal(file: Buffer, content: ResumeContent, before: FactsSnapshot, snap: FactsSnapshot): Promise<{ docx: Buffer; notes: string[] }> {
  const { zip, main, read, headerNames } = await openDocx(file);
  const ps = paragraphs(main);
  const texts = ps.map(paraText);
  const notes: string[] = [];
  const now = new Map(snap.facts.map((f) => [f.id, f]));
  const claimed = new Set(before.facts.flatMap((f) => (f.meta.para === undefined ? [] : [f.meta.para])));

  /** A fact's paragraph plus any that continue it. */
  const span = (f: Fact): number[] => {
    if (f.meta.para === undefined) return [];
    const out = [f.meta.para], whole = squash(f.text);
    for (let i = f.meta.para + 1; i < ps.length && !claimed.has(i); i++) {
      const s = squash(texts[i]!);
      if (s.length < 3 || !whole.includes(s)) break;
      out.push(i);
    }
    return out;
  };
  const els = (ns: number[]) => ns.map((n) => ps[n]).filter((p): p is Element => !!p);
  const uniq = (ns: number[]) => [...new Set(ns)].sort((a, b) => a - b);

  // Summary
  const oldSummary = before.facts.find((f) => f.kind === "summary");
  if (oldSummary?.meta.para !== undefined) fill(els(span(oldSummary)), content.summary.text ? [{ text: content.summary.text }] : []);
  else if (content.summary.text) notes.push("Your file has no summary section, so the tailored summary is left out. A template includes it.");

  // Positions and projects
  const blocks = new Map([...content.experience, ...content.projects].map((b) => [b.factId, b.bullets]));
  const heads = uniq(before.facts.filter((f) => !f.parentId).flatMap((f) => f.meta.para ?? []));
  for (const f of before.facts.filter((x) => x.kind === "experience" || x.kind === "project")) {
    if (f.meta.para === undefined) continue;
    const head = f.meta.para;
    const kids = before.facts.filter((k) => k.parentId === f.id);
    const lines = uniq(kids.flatMap(span)).filter((n) => !heads.includes(n));
    const cur = now.get(f.id);
    const dropped = !cur || (f.kind === "project" && !blocks.has(f.id));
    if (dropped) {
      const end = Math.max(head, ...lines);
      for (let i = head; i <= end; i++) if (i === head || !heads.includes(i)) removeParagraph(ps[i]!);
      continue;
    }
    const next = lines[0] ?? heads.find((h) => h > head) ?? head + 1;
    patch(f, cur, els(range(head, Math.max(next, head + 1))));
    const bullets = blocks.get(f.id) ?? [];
    if (lines.length) fill(els(lines), bullets.map((b) => ({ text: b.text })));
    else if (bullets.length) notes.push(`"${f.text}" has no separate bullet lines in your file, so its original wording is kept.`);
  }
  for (const f of snap.facts) if ((f.kind === "experience" || f.kind === "project") && blocks.get(f.id) && !before.facts.some((b) => b.id === f.id))
    notes.push(`"${f.text}" was added after the upload and has no place in your file. Add it there and upload again, or use a template.`);

  // Education and certifications
  for (const f of before.facts.filter((x) => x.kind === "education" || x.kind === "certification")) {
    if (f.meta.para === undefined) continue;
    const cur = now.get(f.id);
    if (cur) patch(f, cur, els(range(f.meta.para, heads.find((h) => h > f.meta.para!) ?? f.meta.para + 1)));
    else removeParagraph(ps[f.meta.para]!);
  }

  // Skills
  const oldSkills = before.facts.filter((f) => f.kind === "skill" && f.meta.para !== undefined);
  const skillParas = uniq(oldSkills.map((f) => f.meta.para!)).filter((n) => !before.facts.some((f) => f.kind !== "skill" && f.meta.para === n));
  if (skillParas.length) {
    const sample = texts[skillParas[0]!]!;
    const each = skillParas.length > 1 && oldSkills.length <= skillParas.length * 1.2;
    const sep = [" | ", " \u2022 ", " \u00b7 ", "; "].find((s) => sample.includes(s)) ?? ", ";
    const join = (items: { text: string }[]) => items.map((i) => i.text).join(sep);
    if (each) fill(els(skillParas), content.skills.flatMap((g) => g.items).map((i) => ({ text: i.text })));
    else if (skillParas.length === 1 && !/^[^:,]{2,40}:/.test(sample)) fill(els(skillParas), [{ text: join(content.skills.flatMap((g) => g.items)) }]);
    else fill(els(skillParas), content.skills.map((g) => ({ label: `${g.group}: `, text: join(g.items) })));
  } else if (content.skills.length) notes.push("Your file has no separate skills section, so skills are not updated. A template includes them.");

  // Contact details edited in the profile
  const heading = await Promise.all(headerNames.map(async (name) => ({ name, doc: (await read(name))! })));
  const everywhere = [...paragraphs(main), ...heading.flatMap((h) => paragraphs(h.doc))];
  for (const key of ["name", "email", "phone", "location"] as const) {
    const from = before.contact[key], to = snap.contact[key];
    if (from && from !== to && !swap(everywhere, from, to)) notes.push(`Your new ${key} could not be placed in the file. Change it there after downloading.`);
  }

  // Layout risks worth knowing about
  if (main.getElementsByTagNameNS(W, "tbl").length) notes.push("Your file uses tables. Some ATS software reads table cells out of order.");
  if (main.getElementsByTagNameNS(W, "txbxContent").length) notes.push("Your file uses text boxes. Many ATS products skip them.");
  if (Array.from(main.getElementsByTagNameNS(W, "cols")).some((c) => Number(c.getAttributeNS(W, "num")) > 1)) notes.push("Your file uses columns. Some ATS software mixes their lines together.");
  const bodyText = paragraphs(main).map(paraText).join(" ");
  if (snap.contact.email && !bodyText.includes(snap.contact.email)) notes.push("Your email is in the page header, or missing from the body. Some ATS software ignores page headers.");

  zip.file("word/document.xml", serialize(main));
  for (const h of heading) zip.file(h.name, serialize(h.doc));
  return { docx: await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }), notes: [...new Set(notes)] };

  function range(a: number, b: number) { return Array.from({ length: Math.max(0, b - a) }, (_, i) => a + i); }
  function patch(old: Fact, cur: Fact, where: Element[]) {
    const pairs = [[old.text, cur.text], [old.meta.org, cur.meta.org], [old.meta.location, cur.meta.location], [old.meta.start, cur.meta.start], [old.meta.end, cur.meta.end]] as const;
    for (const [a = "", b = ""] of pairs) if (a !== b && !(a && swap(where, a, b))) notes.push(`An edit to "${cur.text}" could not be placed in your file. Check that entry after downloading.`);
  }
}
