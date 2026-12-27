import { mkdirSync, writeFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import * as sample from "@/lib/ai/sample";
import { mapLines } from "@/lib/ai/judging";
import { openDocx, paragraphs, paraText, runsOf, serialize } from "@/lib/resume/docx-xml";
import { atsReview } from "@/lib/resume/ats-check";
import { applyToOriginal } from "@/lib/resume/original-layout";
import { fileKind, pdfText, readLines, toFacts } from "@/lib/resume/parse";
import { docxToPdf } from "@/lib/resume/pdf";
import { renderTemplate } from "@/lib/resume/templates";
import { TEMPLATE_IDS, type FactsSnapshot, type ResumeContent } from "@/lib/resume/types";
import { sampleDocx, SAMPLE_JOB } from "./fixtures";

mkdirSync(".tmp", { recursive: true });
let file: Buffer, snap: FactsSnapshot, content: ResumeContent;
const pages = async (pdf: Buffer) => (await import("unpdf")).getDocumentProxy(new Uint8Array(pdf)).then((d) => d.numPages);
const words = async (docx: Buffer) => paragraphs((await openDocx(docx)).main).map(paraText);

beforeAll(async () => {
  file = await sampleDocx();
  const lines = await readLines(file, "docx");
  snap = toFacts(sample.parseResume(lines), lines);
  const job = sample.analyzeJob(SAMPLE_JOB);
  content = sample.reviseResume({ job, snap, targets: { supported: ["Kafka", "TypeScript", "PostgreSQL"], unsupported: [] } }, null!);
});

describe("reading uploads", () => {
  it("reads facts and their paragraph numbers", () => {
    expect(snap.contact).toMatchObject({ name: "Jordan Avery", email: "jordan.avery@example.com" });
    expect(snap.facts.filter((f) => f.kind === "experience").map((f) => f.meta.org)).toEqual(["Northwind Pay", "Lumen Books"]);
    expect(snap.facts.every((f) => f.meta.para !== undefined && !f.meta.check)).toBe(true);
  });
  it("marks wording that is not in the upload", async () => {
    const lines = await readLines(file, "docx");
    const p = sample.parseResume(lines);
    p.experience[0]!.bullets[0]!.text = "Led a team of 90";
    expect(toFacts(p, lines).facts.filter((f) => f.meta.check).map((f) => f.text)).toEqual(["Led a team of 90"]);
  });
  it("tells file types by content", () => {
    expect(fileKind(file)).toBe("docx"); expect(fileKind(Buffer.from("%PDF-1.7"))).toBe("pdf"); expect(fileKind(Buffer.from("MZ..."))).toBeNull();
  });
  it("explains broken files", async () => {
    await expect(readLines(Buffer.from("PK\x03\x04junk"), "docx")).rejects.toThrow(/could not be opened/);
    await expect(readLines(Buffer.from("%PDF-junk"), "pdf")).rejects.toThrow(/could not be opened/);
  });
});

describe("templates", () => {
  it.each(TEMPLATE_IDS)("%s passes every ATS check as a PDF", async (id) => {
    const docx = await renderTemplate(id, content, snap);
    const pdf = await docxToPdf(docx);
    writeFileSync(`.tmp/${id}.pdf`, pdf);
    const r = atsReview(await pdfText(pdf), await pages(pdf), content, snap, id);
    expect(r.findings).toEqual([]); expect(r.score).toBe(100);
    expect(serialize((await openDocx(docx)).main)).not.toMatch(/<w:tbl>|txbxContent|<w:drawing/);
  });
  it("the ATS check notices a lost line and a missing email", async () => {
    const pdf = await docxToPdf(await renderTemplate("modern", content, snap));
    const more = mapLines(content, (id, l) => (id === "summary" ? { ...l, text: "Something not in the file" } : l));
    const r = atsReview((await pdfText(pdf)).replace("jordan.avery@example.com", ""), 1, more, snap, "modern");
    expect(r.passed).toBe(false); expect(r.findings).toHaveLength(2);
  });
});

describe("original layout", () => {
  it("replaces wording, keeps fonts, and passes the ATS check", async () => {
    const { docx, notes } = await applyToOriginal(file, content, snap, snap);
    const pdf = await docxToPdf(docx);
    writeFileSync(".tmp/original.pdf", pdf);
    expect(notes).toEqual([]);
    expect(atsReview(await pdfText(pdf), await pages(pdf), content, snap, "original").findings).toEqual([]);
    const before = paragraphs((await openDocx(file)).main), after = paragraphs((await openDocx(docx)).main);
    expect(after).toHaveLength(before.length);
    expect(serialize((await openDocx(docx)).main)).toContain("7A1F5C");
  });
  it("adds and removes bullets", async () => {
    const [j1, j2] = content.experience;
    const c = { ...content, experience: [{ ...j1!, bullets: [...j1!.bullets, { text: "Fourth bullet", factIds: [] }] }, { ...j2!, bullets: [{ text: "Only bullet", factIds: [] }] }] };
    const t = await words((await applyToOriginal(file, c, snap, snap)).docx);
    expect(t.indexOf("Fourth bullet")).toBe(t.findIndex((x) => x.startsWith("Software Engineer |")) - 1);
    expect(t).toContain("Only bullet"); expect(t.join()).not.toContain("publisher catalogues");
  });
  it("keeps the bold skill label apart from the skills", async () => {
    const c = { ...content, skills: [{ group: "Data", items: [{ text: "Kafka", factIds: [] }, { text: "SQL", factIds: [] }] }] };
    const { main } = await openDocx((await applyToOriginal(file, c, snap, snap)).docx);
    const p = paragraphs(main).find((x) => paraText(x) === "Data: Kafka, SQL")!;
    expect(serialize(runsOf(p)[0]! as never)).toContain("<w:b"); expect(serialize(runsOf(p)[1]! as never)).not.toContain("<w:b");
    expect(paragraphs(main).map(paraText).join()).not.toContain("Tools:");
  });
  it("carries profile edits and deletions into the file", async () => {
    const [j1, j2] = snap.facts.filter((f) => f.kind === "experience");
    const now: FactsSnapshot = {
      contact: { ...snap.contact, phone: "+1 415 555 9999" },
      facts: snap.facts.filter((f) => f.id !== j2!.id && f.parentId !== j2!.id).map((f) => (f.id === j1!.id ? { ...f, meta: { ...f.meta, start: "Apr 2021" } } : f)),
    };
    const { docx, notes } = await applyToOriginal(file, { ...content, experience: content.experience.slice(0, 1) }, snap, now);
    const t = (await words(docx)).join("\n");
    expect(notes).toEqual([]); expect(t).toContain("Apr 2021"); expect(t).toContain("555 9999"); expect(t).not.toContain("Lumen Books"); expect(t).toContain("Oregon State");
  });
  it("warns when the email is only in the page header", async () => {
    const f2 = await sampleDocx({ email: "header" });
    const lines = await readLines(f2, "docx");
    const p = sample.parseResume(lines); p.contact.name = "Jordan Avery";
    const s = toFacts(p, lines);
    expect(s.contact.email).toBe("jordan.avery@example.com");
    expect((await applyToOriginal(f2, content, s, s)).notes.join()).toContain("page header");
  });
});
