import { BULLET_POINTS } from "lib/parse-resume-from-pdf/extract-resume-from-sections/lib/bullet-points";
import { isBold } from "lib/parse-resume-from-pdf/extract-resume-from-sections/lib/common-features";
import type { Lines, Line, Subsections } from "lib/parse-resume-from-pdf/types";

/**
 * Divide lines into subsections based on difference in line gap or bold text.
 *
 * For profile section, we can directly pass all the text items to the feature
 * scoring systems. But for other sections, such as education and work experience,
 * we have to first divide the section into subsections since there can be multiple
 * schools or work experiences in the section. The feature scoring system then
 * process each subsection to retrieve each's resume attributes and append the results.
 */
export const divideSectionIntoSubsections = (lines: Lines): Subsections => {
  // When the section uses bullet points, its structure is the most reliable
  // signal: an entry is a block of header lines followed by bullets. This does
  // not depend on spacing, which varies a lot between resumes.
  const byBullets = createSubsectionsByBulletStructure(lines);
  if (byBullets) return byBullets;

  // The main heuristic to determine a subsection is to check if its vertical line gap
  // is larger than the typical line gap * 1.4
  const isLineNewSubsectionByLineGap =
    createIsLineNewSubsectionByLineGap(lines);

  let subsections = createSubsections(lines, isLineNewSubsectionByLineGap);

  // Fallback heuristic if the main heuristic doesn't apply to check if the text item is bolded
  if (subsections.length === 1) {
    const isLineNewSubsectionByBold = (line: Line, prevLine: Line) => {
      if (
        !isBold(prevLine[0]) &&
        isBold(line[0]) &&
        // Ignore bullet points that sometimes being marked as bolded
        !BULLET_POINTS.includes(line[0].text)
      ) {
        return true;
      }
      return false;
    };

    subsections = createSubsections(lines, isLineNewSubsectionByBold);
  }

  return subsections;
};

type IsLineNewSubsection = (line: Line, prevLine: Line) => boolean;

const createIsLineNewSubsectionByLineGap = (
  lines: Lines
): IsLineNewSubsection => {
  // Extract the common typical line gap
  const lineGapToCount: { [lineGap: number]: number } = {};
  const linesY = lines.map((line) => line[0].y);
  let lineGapWithMostCount: number = 0;
  let maxCount = 0;
  for (let i = 1; i < linesY.length; i++) {
    const lineGap = Math.round(linesY[i - 1] - linesY[i]);
    if (!lineGapToCount[lineGap]) lineGapToCount[lineGap] = 0;
    lineGapToCount[lineGap] += 1;
    if (lineGapToCount[lineGap] > maxCount) {
      lineGapWithMostCount = lineGap;
      maxCount = lineGapToCount[lineGap];
    }
  }
  // Use common line gap to set a sub section threshold
  const subsectionLineGapThreshold = lineGapWithMostCount * 1.4;

  const isLineNewSubsection = (line: Line, prevLine: Line) => {
    return Math.round(prevLine[0].y - line[0].y) > subsectionLineGapThreshold;
  };

  return isLineNewSubsection;
};

const createSubsections = (
  lines: Lines,
  isLineNewSubsection: IsLineNewSubsection
): Subsections => {
  const subsections: Subsections = [];
  let subsection: Lines = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (i === 0) {
      subsection.push(line);
      continue;
    }
    if (isLineNewSubsection(line, lines[i - 1])) {
      subsections.push(subsection);
      subsection = [];
    }
    subsection.push(line);
  }
  if (subsection.length > 0) {
    subsections.push(subsection);
  }
  return subsections;
};

const lineText = (line: Line) => line.map((item) => item.text).join(" ").trim();
const isBulletLine = (line: Line) =>
  BULLET_POINTS.some((bullet) => lineText(line).startsWith(bullet));
const hasDate = (line: Line) =>
  /\b(19|20)\d{2}\b|\bpresent\b|\bcurrent\b/i.test(lineText(line));

/**
 * Splits a bulleted section into entries. A line is a bullet's wrapped
 * continuation if it is indented past the section's left edge, or if it follows
 * a bullet closely and looks like running text (not bold, no date). Any other
 * line after a bullet starts a new entry.
 */
const createSubsectionsByBulletStructure = (lines: Lines): Subsections | null => {
  if (lines.length < 2) return null;
  const bullets = lines.map(isBulletLine);
  if (bullets.filter(Boolean).length < 2) return null;

  const leftEdge = Math.min(
    ...lines.filter((_, i) => !bullets[i]).map((line) => line[0].x),
    ...lines.filter((_, i) => bullets[i]).map((line) => line[0].x)
  );
  // Typical gap between consecutive lines, from lines inside the same bullet.
  const gaps: number[] = [];
  for (let i = 1; i < lines.length; i++) {
    const gap = lines[i - 1][0].y - lines[i][0].y;
    if (gap > 0) gaps.push(gap);
  }
  gaps.sort((a, b) => a - b);
  const typicalGap = gaps.length ? gaps[Math.floor(gaps.length / 2)] : 0;

  const isContinuation = (line: Line, prev: Line) => {
    if (line[0].x > leftEdge + 3) return true;
    const gap = prev[0].y - line[0].y;
    // A negative gap is a page break; treat it like a normal gap.
    const close = gap < 0 || typicalGap === 0 || gap <= typicalGap * 1.3;
    return close && !isBold(line[0]) && !hasDate(line);
  };

  const subsections: Subsections = [];
  let current: Lines = [];
  let inBullets = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (bullets[i]) {
      inBullets = true;
      current.push(line);
      continue;
    }
    if (inBullets && isContinuation(line, lines[i - 1])) {
      current.push(line);
      continue;
    }
    // A header line. After bullets, it starts the next entry.
    if (inBullets && current.length) {
      subsections.push(current);
      current = [];
    }
    inBullets = false;
    current.push(line);
  }
  if (current.length) subsections.push(current);
  return subsections;
};
