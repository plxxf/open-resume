import { str, numbersIn, beforeOf, MAX_LINE } from "./resume.js";

// Shared safety checks for AI suggestions (tailoring and trimming).

export const entryLabel = (r, target, entry) => {
  const e = r[target] && r[target][entry];
  if (!e) return "";
  if (target === "work") return [e.title, e.company].filter(Boolean).join(", ");
  if (target === "projects") return e.name;
  return [e.school, e.degree].filter(Boolean).join(", ");
};

/**
 * Keeps only safe cuts: real places, not the most recent job, the first
 * (highest) degree or a section's only entry, never a bullet that is also
 * being edited, and never every bullet of a kept entry.
 */
export const guardRemovals = (resume, list, edited) => {
  const wholeEntries = new Set();
  const bulletCuts = [];
  for (const raw of (Array.isArray(list) ? list : []).slice(0, 15)) {
    const target = raw && raw.target;
    const entry = Number.isInteger(raw.entry) ? raw.entry : -1;
    const bullet = Number.isInteger(raw.bullet) ? raw.bullet : -2;
    const why = str(raw.why, 200);
    if (target === "custom") {
      if (bullet >= 0 && resume.custom[bullet] && !edited.has(`custom:0:${bullet}`))
        bulletCuts.push({ target, entry: 0, bullet, why });
      continue;
    }
    const entries = resume[target];
    if (!Array.isArray(entries) || !entries[entry]) continue;
    if (bullet === -1) {
      if (entries.length < 2) continue; // only entry of its section
      // At most a third of a section's entries go (in the model's order: most irrelevant first).
      const cap = Math.floor(entries.length / 3);
      const already = [...wholeEntries].filter((k) => k.startsWith(`${target}:`)).length;
      if (already >= cap) continue;
      if (target === "education") continue; // degrees stay; only their bullets can go
      if (target === "work" && entry === 0) continue; // most recent job
      wholeEntries.add(`${target}:${entry}`);
      continue;
    }
    if (!entries[entry].bullets[bullet] || edited.has(`${target}:${entry}:${bullet}`)) continue;
    bulletCuts.push({ target, entry, bullet, why });
  }
  // Whole-entry cuts first; keep their reasons.
  const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const key = `${raw && raw.target}:${raw && raw.entry}`;
    if (raw && raw.bullet === -1 && wholeEntries.has(key)) {
      wholeEntries.delete(key);
      out.push({
        target: raw.target,
        entry: raw.entry,
        bullet: -1,
        before: entryLabel(resume, raw.target, raw.entry),
        why: str(raw.why, 200),
      });
    }
  }
  const cutEntries = new Set(out.map((c) => `${c.target}:${c.entry}`));
  // Bullet cuts: skip ones inside a cut entry; never empty an entry.
  const byEntry = new Map();
  for (const c of bulletCuts) {
    const key = `${c.target}:${c.entry}`;
    if (cutEntries.has(key)) continue;
    const set = byEntry.get(key) || new Map();
    set.set(c.bullet, c);
    byEntry.set(key, set);
  }
  for (const [key, cuts] of byEntry) {
    const [target, entryStr] = key.split(":");
    const lines = target === "custom" ? resume.custom : resume[target][Number(entryStr)].bullets;
    const kept = lines.filter((l, i) => l.trim() && !cuts.has(i)).length;
    let list = [...cuts.values()].sort((a, b) => a.bullet - b.bullet);
    if (kept === 0) list = list.slice(0, -1); // leave the last one
    for (const c of list)
      out.push({ ...c, before: target === "custom" ? resume.custom[c.bullet] : lines[c.bullet] });
  }
  return out;
};


/**
 * Keeps only edits that point at a real line and change it, add no number the
 * resume doesn't have, drop no number the line had, and mention none of the
 * keywords in `absent`. With `shorterOnly`, an edit must also make the line shorter.
 */
export const guardEdits = (resume, list, { absent = [], shorterOnly = false, maxGrowth = null } = {}) => {
  const known = new Set(numbersIn(JSON.stringify(resume)));
  const seen = new Set();
  const edits = (Array.isArray(list) ? list : [])
    .map((e) => ({ ...e, after: str(e.after, MAX_LINE * 3), why: str(e.why, 300) }))
    .filter((e) => {
      const before = beforeOf(resume, e);
      if (!before && e.target !== "summary") return false;
      if (before === undefined || !e.after || e.after === before) return false;
      if (e.after.length > Math.max(400, (before || "").length * 2 + 120)) return false;
      if (shorterOnly && before && e.after.length >= before.length) return false;
      if (maxGrowth && before && e.after.length > before.length * maxGrowth + 15) return false;
      if (numbersIn(e.after).some((n) => !known.has(n))) return false;
      // Never drop a number (a year, count or percentage) the line had.
      const kept = new Set(numbersIn(e.after));
      if (numbersIn(before || "").some((n) => !kept.has(n))) return false;
      const lowerAfter = e.after.toLowerCase();
      if (absent.some((k) => lowerAfter.includes(k))) return false;
      const key = `${e.target}:${e.entry}:${e.bullet}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((e) => ({ ...e, before: beforeOf(resume, e) || "" }));
  return { edits, seen };
};

// About 95 characters fit on a line and about 48 lines on a page in the
// editor's templates (11 pt text, Letter or A4).
const CHARS_PER_LINE = 95;
export const LINES_PER_PAGE = 48;
const linesOf = (text) => (text && text.trim() ? Math.ceil(text.trim().length / CHARS_PER_LINE) : 0);

/** A rough line count of the resume as the templates lay it out. */
export const estimateLines = (r) => {
  let n = 4; // name and contact
  if (r.summary) n += 2 + linesOf(r.summary);
  const section = (list, headLines) => {
    if (!list.length) return;
    n += 2;
    for (const e of list) n += headLines + 0.3 + e.bullets.reduce((a, b) => a + linesOf(b), 0);
  };
  section(r.work, 2);
  section(r.education, 2);
  section(r.projects, 1);
  if (r.skills.length) n += 2 + r.skills.reduce((a, s) => a + linesOf(s), 0);
  if (r.custom.some((l) => l.trim())) n += 2 + r.custom.reduce((a, l) => a + linesOf(l), 0);
  return Math.round(n);
};

/**
 * How much has to go for the resume to fit `target` pages.
 * Uses the real page count from the editor when it has one.
 */
export const lengthPlan = (resume, pages, target = 1) => {
  const realPages = pages || Math.ceil(estimateLines(resume) / LINES_PER_PAGE);
  // The estimate can't be less than the pages the PDF really fills.
  const est = Math.max(estimateLines(resume), LINES_PER_PAGE * (realPages - 1) + 6);
  const capacity = LINES_PER_PAGE * target;
  const over = realPages > target ? Math.max(4, est - capacity + 2) : 0;
  return { est, pages: realPages, target, over };
};
