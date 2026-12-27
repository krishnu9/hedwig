import { Document, Header, LevelFormat, Packer, Paragraph, TextRun, AlignmentType } from "docx";

/** An invented person's Word resume with the usual mix: bold labels, real bullets, coloured headings. */
export async function sampleDocx(opts: { email?: "body" | "header"; firstLine?: string } = {}): Promise<Buffer> {
  const h = (t: string) => new Paragraph({ children: [new TextRun({ text: t, bold: true, color: "7A1F5C", size: 26, font: "Georgia" })] });
  const b = (t: string) => new Paragraph({ numbering: { reference: "b", level: 0 }, children: [new TextRun({ text: t, font: "Georgia", size: 21 })] });
  const role = (t: string, rest: string) => new Paragraph({ children: [new TextRun({ text: t, bold: true, font: "Georgia" }), new TextRun({ text: rest, font: "Georgia" })] });
  const skill = (g: string, t: string) => new Paragraph({ children: [new TextRun({ text: `${g}: `, bold: true, font: "Georgia" }), new TextRun({ text: t, font: "Georgia" })] });
  const contact = "jordan.avery@example.com | +1 415 555 0134 | github.com/javery";
  return Packer.toBuffer(new Document({
    numbering: { config: [{ reference: "b", levels: [{ level: 0, format: LevelFormat.BULLET, text: "\u25aa", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 360, hanging: 240 } } } }] }] },
    sections: [{
      headers: opts.email === "header" ? { default: new Header({ children: [new Paragraph(contact)] }) } : undefined,
      children: [
        new Paragraph({ children: [new TextRun({ text: "Jordan Avery", bold: true, size: 40, font: "Georgia" })] }),
        ...(opts.email === "header" ? [] : [new Paragraph(contact)]),
        h("Summary"), new Paragraph({ children: [new TextRun({ text: "Software engineer who builds payment and reporting systems.", font: "Georgia" })] }),
        h("Experience"),
        role("Senior Software Engineer", " | Northwind Pay | Oakland, CA | Mar 2021 - Present"),
        b(opts.firstLine ?? "Built a settlement service in TypeScript and PostgreSQL that handles 40,000 payouts a day."),
        b("Cut report generation from 12 minutes to 90 seconds by moving it to a Kafka pipeline."),
        b("Mentored 3 engineers through their first on-call rotations."),
        role("Software Engineer", " | Lumen Books | Portland, OR | Jun 2017 - Feb 2021"),
        b("Developed React screens for the order desk used by 200 staff."),
        b("Maintained Python jobs that import publisher catalogues."),
        h("Skills"),
        skill("Languages", "TypeScript, Python, SQL"), skill("Tools", "PostgreSQL, Kafka, React, Docker"),
        h("Education"), new Paragraph("BSc Computer Science | Oregon State University | 2017"),
      ],
    }],
  }));
}

export const SAMPLE_JOB = `Senior Backend Engineer
Fernhill Logistics
About the role: you will own the services that price and route freight.
Requirements
• Strong experience with TypeScript and Node.js
• Production PostgreSQL experience
• Kubernetes in production
• Event pipelines with Kafka
Nice to have
• Terraform
• GraphQL`;
