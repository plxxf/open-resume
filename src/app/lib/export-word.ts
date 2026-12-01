"use client";
import type { Resume } from "lib/redux/types";
import type { Settings, ShowForm } from "lib/redux/settingsSlice";

// Word (.docx) export. The docx library is loaded from a CDN only when someone
// exports to Word, so the editor itself stays light. Same version as the
// airesume.blog checker uses.
const DOCX_URL = "https://cdn.jsdelivr.net/npm/docx@8.5.0/build/index.umd.js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Docx = any;
declare global {
  interface Window {
    docx?: Docx;
  }
}

let loading: Promise<Docx> | null = null;
const loadDocx = (): Promise<Docx> => {
  if (window.docx) return Promise.resolve(window.docx);
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    const s = window.document.createElement("script");
    s.src = DOCX_URL;
    s.async = true;
    s.crossOrigin = "anonymous";
    s.onload = () =>
      window.docx ? resolve(window.docx) : reject(new Error("The Word maker did not load."));
    s.onerror = () => {
      loading = null;
      reject(new Error("The Word maker could not load. Check your connection and try again."));
    };
    window.document.head.appendChild(s);
  });
  return loading;
};

const hex = (color: string) => (/^#[0-9a-f]{6}$/i.test(color) ? color.slice(1) : "2563EB");
const has = (s?: string) => Boolean(s && s.trim());
const lines = (list: string[]) => list.map((l) => l.trim()).filter(Boolean);

/** Builds the .docx file for the resume as it is now. */
export const makeWordBlob = async (
  resume: Resume,
  settings: Settings,
  watermark = false
): Promise<Blob> => {
  const D = await loadDocx();
  const template = settings.template || "standard";
  const font = template === "classic" ? "Times New Roman" : "Arial";
  const pt = Math.min(14, Math.max(8, Number(settings.fontSize) || 11));
  const sz = Math.round(pt * 2); // docx sizes are half-points
  const accent = hex(settings.themeColor);
  const ink = "171717";
  const grey = "475569";
  const a4 = settings.documentSize === "A4";
  const pageW = a4 ? 11906 : 12240;
  const pageH = a4 ? 16838 : 15840;
  const margin = 1008; // 0.7 inch
  const inner = pageW - margin * 2;
  const center = template === "classic";
  const align = center ? D.AlignmentType.CENTER : D.AlignmentType.LEFT;

  const run = (
    text: string,
    o: { bold?: boolean; italics?: boolean; color?: string; size?: number } = {}
  ) =>
    new D.TextRun({
      text,
      font,
      size: o.size || sz,
      bold: Boolean(o.bold),
      italics: Boolean(o.italics),
      color: o.color || ink,
    });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const kids: any[] = [];
  const p = resume.profile;

  if (has(p.name))
    kids.push(
      new D.Paragraph({
        alignment: align,
        spacing: { after: 40 },
        children: [
          run(p.name.trim(), {
            bold: true,
            size: sz * 2,
            color: template === "modern" ? accent : ink,
          }),
        ],
      })
    );
  if (has(p.headline))
    kids.push(
      new D.Paragraph({
        alignment: align,
        spacing: { after: 40 },
        children: [run(p.headline!.trim(), { italics: center, color: center ? ink : grey, size: sz + 2 })],
      })
    );
  const contact = [p.email, p.phone, p.location, p.url].filter(has).map((x) => x.trim());
  if (contact.length)
    kids.push(
      new D.Paragraph({
        alignment: align,
        spacing: { after: 120 },
        children: [run(contact.join("  ·  "), { color: grey, size: sz - 2 })],
      })
    );

  const heading = (title: string) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const para: any = {
      spacing: { before: 200, after: 80 },
      keepNext: true,
      children: [
        run(title.toUpperCase(), {
          bold: true,
          color: template === "modern" ? accent : ink,
          size: sz + 1,
        }),
      ],
    };
    if (template === "standard")
      para.shading = { type: D.ShadingType.CLEAR, color: "auto", fill: "EEF2F7" };
    else
      para.border = {
        bottom: {
          style: D.BorderStyle.SINGLE,
          size: center ? 8 : 6,
          color: center ? ink : "CBD5E1",
          space: 2,
        },
      };
    kids.push(new D.Paragraph(para));
  };
  const entryLine = (title: string, date: string) =>
    kids.push(
      new D.Paragraph({
        spacing: { before: 80 },
        keepNext: true,
        tabStops: [{ type: D.TabStopType.RIGHT, position: inner }],
        children: [run(title, { bold: true }), ...(has(date) ? [run(`\t${date.trim()}`)] : [])],
      })
    );
  const subLine = (text: string) =>
    kids.push(new D.Paragraph({ keepNext: true, children: [run(text, { italics: true })] }));
  const bullets = (list: string[], asBullets = true) =>
    lines(list).forEach((b) =>
      kids.push(
        new D.Paragraph(
          asBullets ? { bullet: { level: 0 }, children: [run(b)] } : { children: [run(b)] }
        )
      )
    );

  if (has(p.summary)) {
    heading("Summary");
    kids.push(new D.Paragraph({ spacing: { after: 60 }, children: [run(p.summary.trim())] }));
  }

  const show = settings.formToShow;
  const title = settings.formToHeading;
  const bulletsOn = settings.showBulletPoints;
  const sections: Record<ShowForm, () => void> = {
    workExperiences: () => {
      const list = resume.workExperiences.filter((w) => has(w.jobTitle) || has(w.company) || lines(w.descriptions).length);
      if (!list.length) return;
      heading(title.workExperiences);
      list.forEach((w) => {
        entryLine(w.jobTitle.trim() || w.company.trim(), w.date);
        if (has(w.jobTitle) && has(w.company)) subLine(w.company.trim());
        bullets(w.descriptions);
      });
    },
    educations: () => {
      const list = resume.educations.filter((e) => has(e.school) || has(e.degree));
      if (!list.length) return;
      heading(title.educations);
      list.forEach((e) => {
        entryLine(e.school.trim() || e.degree.trim(), e.date);
        const degree = [has(e.school) ? e.degree.trim() : "", has(e.gpa) ? `GPA ${e.gpa.trim()}` : ""]
          .filter(Boolean)
          .join(" · ");
        if (degree) subLine(degree);
        bullets(e.descriptions, bulletsOn.educations);
      });
    },
    projects: () => {
      const list = resume.projects.filter((pr) => has(pr.project) || lines(pr.descriptions).length);
      if (!list.length) return;
      heading(title.projects);
      list.forEach((pr) => {
        entryLine(pr.project.trim(), pr.date);
        bullets(pr.descriptions, bulletsOn.projects);
      });
    },
    skills: () => {
      const featured = resume.skills.featuredSkills.map((f) => f.skill.trim()).filter(Boolean);
      const desc = lines(resume.skills.descriptions);
      if (!featured.length && !desc.length) return;
      heading(title.skills);
      if (featured.length) kids.push(new D.Paragraph({ children: [run(featured.join(", "))] }));
      desc.forEach((line) => {
        const i = line.indexOf(":");
        const children =
          i > 0 && i < 40
            ? [run(line.slice(0, i + 1) + " ", { bold: true }), run(line.slice(i + 1).trim())]
            : [run(line)];
        kids.push(
          new D.Paragraph(
            bulletsOn.skills ? { bullet: { level: 0 }, children } : { spacing: { after: 30 }, children }
          )
        );
      });
    },
    custom: () => {
      if (!lines(resume.custom.descriptions).length) return;
      heading(title.custom);
      bullets(resume.custom.descriptions, bulletsOn.custom);
    },
  };
  settings.formsOrder.forEach((form) => {
    if (show[form]) sections[form]();
  });

  const doc = new D.Document({
    creator: "airesume.blog",
    title: `${p.name.trim() || "Resume"} resume`,
    styles: { default: { document: { run: { font, size: sz } } } },
    sections: [
      {
        properties: {
          page: {
            size: { width: pageW, height: pageH },
            margin: { top: margin, right: margin, bottom: margin, left: margin },
          },
        },
        ...(watermark
          ? {
              headers: {
                default: new D.Header({
                  children: [
                    new D.Paragraph({
                      alignment: D.AlignmentType.CENTER,
                      children: [
                        new D.TextRun({ text: "airesume.blog · free version", font, size: 16, color: "94A3B8" }),
                      ],
                    }),
                  ],
                }),
              },
              footers: {
                default: new D.Footer({
                  children: [
                    new D.Paragraph({
                      alignment: D.AlignmentType.CENTER,
                      children: [
                        new D.TextRun({
                          text: "Made with the free version of airesume.blog",
                          font,
                          size: 16,
                          color: "94A3B8",
                        }),
                      ],
                    }),
                  ],
                }),
              },
            }
          : {}),
        children: kids,
      },
    ],
  });
  return D.Packer.toBlob(doc);
};

/** Builds the Word file and starts the download. */
export const downloadWord = async (
  resume: Resume,
  settings: Settings,
  fileName: string,
  watermark = false
) => {
  const blob = await makeWordBlob(resume, settings, watermark);
  const url = URL.createObjectURL(blob);
  const a = window.document.createElement("a");
  a.href = url;
  a.download = `${fileName}.docx`;
  a.style.display = "none";
  window.document.body.appendChild(a);
  a.click();
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
    a.remove();
  }, 1500);
};
