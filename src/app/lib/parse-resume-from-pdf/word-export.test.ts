import { normalizeText, stripEdgeSeparators } from "lib/parse-resume-from-pdf/normalize-text";
import { divideSectionIntoSubsections } from "lib/parse-resume-from-pdf/extract-resume-from-sections/lib/subsections";
import type { Line, TextItem } from "lib/parse-resume-from-pdf/types";

// Word exports draw bullets with U+F0B7 and keep a 12pt gap everywhere.
const item = (text: string, x: number, y: number, bold = false): TextItem => ({
  text,
  x,
  y,
  width: text.length * 5,
  height: 12,
  fontName: bold ? "TimesNewRomanPS-BoldMT" : "TimesNewRomanPSMT",
  hasEOL: true,
});
const line = (...items: TextItem[]): Line => items;

describe("Word-exported resumes", () => {
  it("maps symbol-font bullets to •", () => {
    expect(normalizeText("")).toBe("•");
    expect(normalizeText("▪ Led a team")).toBe("• Led a team");
  });

  it("drops | separators at the edges only", () => {
    expect(stripEdgeSeparators("EHS Intern |")).toBe("EHS Intern");
    expect(stripEdgeSeparators("| Singapore")).toBe("Singapore");
    expect(stripEdgeSeparators("Data | Digital")).toBe("Data | Digital");
  });

  it("keeps bullets and their wrapped lines in one entry per job", () => {
    const lines = [
      line(item("EHS Intern", 36, 700, true), item("Jul 2026 – Dec 2026", 470, 700, true)),
      line(item("•", 39, 686), item("Developed 3 safety onboarding videos for", 52, 686)),
      line(item("company-wide employee training.", 52, 672)),
      line(item("•", 39, 658), item("Developed and updated 3 SOPs covering", 52, 658)),
      line(item("incident ticket creation.", 52, 644)),
      line(item("Cost Engineer Intern", 36, 630, true), item("Jun 2024 - Aug 2024", 470, 630, true)),
      line(item("•", 39, 616), item("Supported cost estimation for a highway tunnel", 52, 616)),
    ];
    const subsections = divideSectionIntoSubsections(lines);
    expect(subsections.length).toBe(2);
    expect(subsections[0].length).toBe(5);
    expect(subsections[1].length).toBe(2);
  });
});
