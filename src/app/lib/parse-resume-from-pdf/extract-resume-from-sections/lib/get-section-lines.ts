import type { ResumeSectionToLines } from "lib/parse-resume-from-pdf/types";

/**
 * Return section lines that contain any of the keywords.
 */
export const getSectionLinesByKeywords = (
  sections: ResumeSectionToLines,
  keywords: string[]
) => {
  for (const sectionName in sections) {
    const hasKeyWord = keywords.some((keyword) =>
      sectionName.toLowerCase().includes(keyword)
    );
    if (hasKeyWord) {
      return sections[sectionName];
    }
  }
  return [];
};

/** Names of every section whose title contains any of the keywords, in order. */
export const getSectionNamesByKeywords = (
  sections: ResumeSectionToLines,
  keywords: string[],
  exclude: string[] = []
) =>
  Object.keys(sections).filter((name) => {
    const lower = name.toLowerCase();
    return (
      keywords.some((k) => lower.includes(k)) && !exclude.some((k) => lower.includes(k))
    );
  });
