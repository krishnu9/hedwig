import { AlignmentType, BorderStyle, Document, LevelFormat, Packer, Paragraph, TabStopType, TextRun } from "docx";
import type { Fact, FactsSnapshot, Line, ResumeContent, TemplateId } from "./types";

type Section = "summary" | "experience" | "skills" | "projects" | "education" | "certifications";
type Style = {
  name: string; about: string;
  font: string; size: number; nameSize: number; headSize: number;
  color: string; rule: boolean; centered: boolean; margin: number; gap: number;
  /** title and employer on one line instead of two */
  oneLine: boolean;
  order: Section[];
};

const STANDARD: Section[] = ["summary", "experience", "skills", "projects", "education", "certifications"];

/* All single column: no tables, text boxes, images or icons, so any parser reads them top to bottom. */
export const TEMPLATES: Record<TemplateId, Style> = {
  classic: { name: "Classic", about: "Serif, centred name. Suits finance, law, academia.", font: "Times New Roman", size: 11, nameSize: 20, headSize: 12, color: "000000", rule: true, centered: true, margin: 0.9, gap: 10, oneLine: false, order: STANDARD },
  modern: { name: "Modern", about: "Clean sans with a dark green accent. Suits most roles.", font: "Arial", size: 10, nameSize: 22, headSize: 12, color: "14532D", rule: false, centered: false, margin: 0.85, gap: 12, oneLine: false, order: STANDARD },
  compact: { name: "Compact", about: "Tight spacing to fit long experience on fewer pages.", font: "Calibri", size: 10, nameSize: 17, headSize: 11, color: "000000", rule: true, centered: false, margin: 0.6, gap: 6, oneLine: true, order: STANDARD },
  technical: { name: "Technical", about: "Skills come first. Suits engineering and data roles.", font: "Arial", size: 10, nameSize: 18, headSize: 11, color: "1F2937", rule: true, centered: false, margin: 0.75, gap: 9, oneLine: true, order: ["summary", "skills", "experience", "projects", "education", "certifications"] },
};
export const HEADINGS: Record<Section, string> = {
  summary: "Summary", experience: "Experience", skills: "Skills", projects: "Projects", education: "Education", certifications: "Certifications",
};

const PAGE = 8.5 * 1440;
const pt = (n: number) => n * 2, twip = (n: number) => Math.round(n * 20);

export async function renderTemplate(id: TemplateId, c: ResumeContent, snap: FactsSnapshot): Promise<Buffer> {
  const s = TEMPLATES[id];
  const margin = Math.round(s.margin * 1440);
  const tabStops = [{ type: TabStopType.RIGHT, position: PAGE - margin * 2 }];
  const align = s.centered ? AlignmentType.CENTER : AlignmentType.LEFT;
  const byId = new Map(snap.facts.map((f) => [f.id, f]));
  const of = (k: Fact["kind"]) => snap.facts.filter((f) => f.kind === k);

  const heading = (t: string) => new Paragraph({
    heading: "Heading1", keepNext: true, spacing: { before: twip(s.gap), after: twip(s.gap / 3) },
    border: s.rule ? { bottom: { style: BorderStyle.SINGLE, size: 4, color: s.color, space: 1 } } : undefined,
    children: [new TextRun({ text: t, bold: true, size: pt(s.headSize), color: s.color, font: s.font })],
  });
  const entry = (f: Fact, first: boolean) => {
    const dates = [f.meta.start, f.meta.end].filter(Boolean).join(" - ");
    const place = [f.meta.org, f.meta.location].filter(Boolean).join(", ");
    const before = twip(first ? 0 : s.gap * 0.6);
    const right = dates ? [new TextRun({ text: `\t${dates}` })] : [];
    if (s.oneLine) return [new Paragraph({ keepNext: true, tabStops, spacing: { before }, children: [new TextRun({ text: f.text, bold: true }), new TextRun({ text: place ? `, ${place}` : "" }), ...right] })];
    return [
      new Paragraph({ keepNext: true, tabStops, spacing: { before }, children: [new TextRun({ text: f.text, bold: true }), ...right] }),
      ...(place ? [new Paragraph({ keepNext: true, children: [new TextRun({ text: place, italics: id === "classic" })] })] : []),
    ];
  };
  const bullet = (l: Line) => new Paragraph({ numbering: { reference: "bullets", level: 0 }, spacing: { before: twip(1.5) }, children: [new TextRun(l.text)] });
  const blocks = (bs: ResumeContent["experience"]) => bs.flatMap((b, i) => { const f = byId.get(b.factId); return f ? [...entry(f, i === 0), ...b.bullets.map(bullet)] : []; });

  const body: Record<Section, Paragraph[]> = {
    summary: c.summary.text ? [new Paragraph(c.summary.text)] : [],
    experience: blocks(c.experience),
    skills: c.skills.map((g) => new Paragraph({ spacing: { before: twip(1.5) }, children: [new TextRun({ text: `${g.group}: `, bold: true }), new TextRun(g.items.map((i) => i.text).join(", "))] })),
    projects: blocks(c.projects),
    education: of("education").flatMap((f, i) => entry(f, i === 0)),
    certifications: of("certification").map((f) => new Paragraph(f.text)),
  };
  const k = snap.contact;
  const contact = [k.location, k.phone, k.email, ...k.links].filter(Boolean).join(" | ");
  const doc = new Document({
    title: `${k.name} - Resume`, creator: k.name,
    styles: { default: { document: { run: { font: s.font, size: pt(s.size) }, paragraph: { spacing: { line: 252 } } } } },
    numbering: { config: [{ reference: "bullets", levels: [{ level: 0, format: LevelFormat.BULLET, text: "\u2022", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 300, hanging: 200 } } } }] }] },
    sections: [{
      properties: { page: { size: { width: PAGE, height: 11 * 1440 }, margin: { top: margin, bottom: margin, left: margin, right: margin } } },
      children: [
        new Paragraph({ alignment: align, heading: "Title", spacing: { after: twip(2) }, children: [new TextRun({ text: k.name, bold: true, size: pt(s.nameSize), color: s.color, font: s.font })] }),
        ...(c.headline.text ? [new Paragraph({ alignment: align, children: [new TextRun({ text: c.headline.text, size: pt(s.size + 1) })] })] : []),
        new Paragraph({ alignment: align, children: [new TextRun(contact)] }),
        ...s.order.flatMap((sec) => (body[sec].length ? [heading(HEADINGS[sec]), ...body[sec]] : [])),
      ],
    }],
  });
  return Packer.toBuffer(doc);
}
