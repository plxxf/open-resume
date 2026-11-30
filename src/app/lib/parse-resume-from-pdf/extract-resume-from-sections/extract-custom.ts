import type { ResumeSectionToLines } from "lib/parse-resume-from-pdf/types";
import { PROFILE_SECTION } from "lib/parse-resume-from-pdf/group-lines-into-sections";
import { getSectionNamesByKeywords } from "lib/parse-resume-from-pdf/extract-resume-from-sections/lib/get-section-lines";
import { getBulletPointsFromLines } from "lib/parse-resume-from-pdf/extract-resume-from-sections/lib/bullet-points";
import {
  PROJECT_SECTION_EXCLUDE,
  PROJECT_SECTION_KEYWORDS,
} from "lib/parse-resume-from-pdf/extract-resume-from-sections/extract-project";
import { WORK_EXPERIENCE_KEYWORDS_LOWERCASE } from "lib/parse-resume-from-pdf/extract-resume-from-sections/extract-work-experience";

const firstMatch = (sections: ResumeSectionToLines, keywords: string[]) =>
  getSectionNamesByKeywords(sections, keywords)[0];

const toTitle = (name: string) =>
  name
    .toLowerCase()
    .replace(/\b[a-z]/g, (c) => c.toUpperCase())
    .replace(/\bAnd\b/g, "and");

/**
 * Every section the other extractors don't read (Awards, Certifications,
 * Activities, Languages...) goes into the custom section so nothing from the
 * PDF is silently dropped.
 */
export const extractCustom = (sections: ResumeSectionToLines) => {
  const claimed = new Set(
    [
      PROFILE_SECTION,
      firstMatch(sections, ["education"]),
      firstMatch(sections, ["course"]),
      firstMatch(sections, WORK_EXPERIENCE_KEYWORDS_LOWERCASE),
      firstMatch(sections, ["skill"]),
      // Read into the profile summary.
      firstMatch(sections, ["summary"]),
      firstMatch(sections, ["objective"]),
      ...getSectionNamesByKeywords(sections, PROJECT_SECTION_KEYWORDS, PROJECT_SECTION_EXCLUDE),
    ].filter(Boolean)
  );
  const names = Object.keys(sections).filter(
    (name) => !claimed.has(name) && sections[name].length > 0
  );
  const multiple = names.length > 1;
  const descriptions = names.flatMap((name) => {
    const bullets = getBulletPointsFromLines(sections[name]);
    // With several sections in one box, label each line with its section.
    return multiple ? bullets.map((b) => `${toTitle(name)}: ${b}`) : bullets;
  });
  return {
    descriptions,
    title: names.length ? names.map((n) => n.toUpperCase()).join(" & ") : "",
  };
};
