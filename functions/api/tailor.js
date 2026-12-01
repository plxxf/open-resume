import {
  json,
  error,
  sameOrigin,
  getUser,
  missingConfig,
} from "../../server/lib.js";
import {
  MAX_JD,
  MAX_LINE,
  str,
  cleanResume,
  hasContent,
  numbersIn,
  beforeOf,
  callOpenAI,
} from "../../server/resume.js";
import { publicAccess } from "../../server/access-view.js";
import {
  getAccess,
  consumeRun,
  denyRun,
  settings as planSettings,
  freeRunsToday,
  passFrom,
  refundRun,
  takeRunLock,
  dropRunLock,
} from "../../server/billing.js";

// Rewrites resume wording for one job description with the OpenAI API.
// Rules: only facts already in the resume, every change is returned as a
// suggestion the user accepts or rejects in the editor.

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["edits", "skills", "remove", "missing"],
  properties: {
    edits: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["target", "entry", "bullet", "after", "why"],
        properties: {
          target: { type: "string", enum: ["summary", "work", "projects", "education", "custom"] },
          entry: { type: "integer" },
          bullet: { type: "integer" },
          after: { type: "string" },
          why: { type: "string" },
        },
      },
    },
    skills: { type: "array", items: { type: "string" } },
    remove: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["target", "entry", "bullet", "why"],
        properties: {
          target: { type: "string", enum: ["work", "projects", "education", "custom"] },
          entry: { type: "integer" },
          bullet: { type: "integer" },
          why: { type: "string" },
        },
      },
    },
    missing: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["keyword", "ask", "note", "target", "entry"],
        properties: {
          keyword: { type: "string" },
          ask: { type: "string" },
          note: { type: "string" },
          target: { type: "string", enum: ["summary", "work", "projects", "education", "skills"] },
          entry: { type: "integer" },
        },
      },
    },
  },
};

const SYSTEM = `You tailor resumes to a job description for students and new graduates.
Return suggested edits only. Hard rules:
- Use ONLY facts that are already in the resume. Never add a tool, skill, employer, title, degree, date, number, metric or achievement that the resume does not state.
- Do not change numbers. Keep every number exactly as written; do not add new ones.
- You may reword, reorder clauses, use the job description's terminology for things the candidate clearly did, start bullets with strong verbs, and tighten wording.
- Keep each bullet one line where possible (under about 30 words). Write in the resume's language. No first-person pronouns.
- Only suggest an edit when it is a real improvement for this job. Leave good lines alone.
Targets and indexes:
- In this call, "edits" is ONLY for the summary; the other sections are rewritten separately. Return at most one edit, with target "summary".
- "summary": rewrite the summary (entry 0, bullet 0) so it pitches the candidate for this job, using the job's terms for things the resume shows. If the resume has no summary, write one only from facts in the resume.
- "work", "projects", "education": entry = index of the entry, bullet = index of the bullet in that entry.
- "custom": entry 0, bullet = index of the line.
"skills": the skills section rewritten for this job: group the items under clear category labels that match the job (e.g. "EHS Standards: ISO 45001, ISO 14001"), put the groups and items this job cares about first, and you may rename or merge category labels. Every existing item must stay, spelled the same; never add an item. One group per line, "Label: item, item". Return [] only if it already fits the job well.
"missing": up to 8 important skills, duties or experiences from the job description that the resume does NOT show in any wording, most important first. Never put these into edits.
Before listing one, check the whole resume: if it already shows the same kind of work in other words (e.g. the job says "conduct trainings" and the resume says "developed safety onboarding videos"; the job says "audits and inspections" and the resume says "site inspections"), do NOT list it; cover it with an edit instead. Only list what is truly absent. For each:
- "keyword": a short NOUN phrase of 1–3 words taken from the job, with no leading verb (e.g. "incident management", "contractor management", "emergency response", "ISO 45001"; not "handle site incident management").
- "ask": one plain yes/no question to the candidate, e.g. "Have you investigated or reported a workplace incident?"
- "note": an example of what counts, in a few words (e.g. "near-miss reports, root-cause analysis, accident reports").
- "target" and "entry": where it would fit best in this resume: the work/projects/education entry index it most likely belongs to, or "skills" (entry 0) for a tool or certification, or "summary" (entry 0).
"why": one short sentence explaining the change in terms of the job.
"remove": cut what does not help this application, so the resume reads as made for this job and fits its page target (one page for students and new graduates unless they have several years of relevant work). Prefer trimming bullets over cutting whole entries. List the most clearly irrelevant cuts first. For each cut:
- "bullet" = index of a bullet to delete, or -1 to delete the whole entry.
- Cut bullets unrelated to this job, repetitive bullets that say the same thing as another, and minor details.
- Keep transferable experience: anything showing skills this job values even in another field (for a safety role: construction sites, monitoring, risk, compliance, inspections, documentation, training, leadership). Trim such an entry to its most relevant bullets instead of cutting it.
- Cut a whole entry only if nothing in it relates to this job. Never cut more than about a third of the entries in a section.
- Never cut the most recent work entry, any degree (education entry; you may cut its bullets), or the only entry of a section. Keep at least one bullet in every entry you keep. Do not both edit and cut the same bullet.
- If the resume is over its page target, trim more bullets; if it is short, cut only what is clearly irrelevant. Return [] if nothing should go.
- "why": one short sentence in terms of this job (e.g. "Software work is unrelated to this EHS role").`

// Skills check: a regrouped skills section may split, merge or reword items,
// but may not add anything (every word must already be in the skills) and
// may not drop a skill (every original item keeps at least one of its words).
const skillParts = (lines) =>
  lines.flatMap((line) => {
    const i = line.indexOf(":");
    const rest = i > 0 && i < 40 ? line.slice(i + 1) : line;
    return rest.split(/[,;]/).map((x) => x.trim()).filter(Boolean);
  });
const SKILL_FILLER = new Set(["and", "&", "the", "of", "for", "in", "with", "to", "a"]);
const skillWords = (text) =>
  (text.toLowerCase().match(/[a-z0-9+#.]+/g) || [])
    .map((w) => w.replace(/\.+$/, ""))
    .filter((w) => w && !SKILL_FILLER.has(w));
const sameSkillSet = (next, prev) => {
  const old = new Set(skillWords(skillParts(prev).join(" ")));
  const now = new Set(skillWords(skillParts(next).join(" ")));
  if ([...now].some((w) => !old.has(w))) return false; // something added
  return skillParts(prev).every((item) => skillWords(item).some((w) => now.has(w))); // nothing dropped
};

const SECTION_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["edits"],
  properties: {
    edits: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["entry", "bullet", "after", "why"],
        properties: {
          entry: { type: "integer" },
          bullet: { type: "integer" },
          after: { type: "string" },
          why: { type: "string" },
        },
      },
    },
  },
};

const SECTION_SYSTEM = `You tailor one part of a resume to a job description, for students and new graduates.
Go through EVERY entry listed under "ENTRIES TO REWRITE" and EVERY bullet in them, one by one. For each bullet, rewrite it so it speaks to this job wherever the facts allow:
- lead with the part of the work that matters most for this job, and use the job's own terms for things the candidate clearly did;
- start with a strong past-tense verb (present tense for current roles), cut filler, keep it to about one line (under 30 words);
- bring out transferable skills (e.g. for a safety role: risk, compliance, inspections, documentation, training, coordination) when the bullet supports them.
Leave a bullet unchanged only if it is already strong and on-target for this job. Most bullets should get an edit.
Hard rules:
- Use ONLY facts already in that bullet or entry. Never add a tool, skill, employer, title, date, number, metric, result or achievement the resume does not state.
- Keep every number exactly as written; do not add new ones.
- Write in the resume's language. No first-person pronouns.
- Awards, honors, certificates and scholarships: keep the official name, issuer, rank and year exactly as written. Only reorder or add a few words on why it matters for this job; otherwise leave it unchanged.
"entry" and "bullet" are the indexes shown in ENTRIES TO REWRITE. "why": one short sentence on how the change fits the job.`;

/** Section parts to rewrite in parallel: [target, entry indexes]. Long sections are split. */
const sectionJobs = (resume) => {
  const jobs = [];
  for (const target of ["work", "projects", "education"]) {
    const idx = resume[target]
      .map((e, i) => (e.bullets.some((b) => b.trim()) ? i : -1))
      .filter((i) => i >= 0);
    for (let k = 0; k < idx.length; k += 3) jobs.push([target, idx.slice(k, k + 3)]);
  }
  if (resume.custom.some((l) => l.trim())) jobs.push(["custom", [0]]);
  return jobs.slice(0, 8);
};

const describeEntries = (resume, target, entries) => {
  if (target === "custom")
    return resume.custom.map((l, i) => (l.trim() ? `[entry 0, bullet ${i}] ${l}` : "")).filter(Boolean).join("\n");
  return entries
    .map((ei) => {
      const e = resume[target][ei];
      const head =
        target === "work"
          ? [e.title, e.company, e.date]
          : target === "projects"
          ? [e.name, e.date]
          : [e.school, e.degree];
      const bullets = e.bullets
        .map((b, bi) => (b.trim() ? `  [entry ${ei}, bullet ${bi}] ${b}` : ""))
        .filter(Boolean)
        .join("\n");
      return `Entry ${ei}: ${head.filter(Boolean).join(" | ")}\n${bullets}`;
    })
    .join("\n\n");
};

const SECTION_NAMES = {
  work: "WORK EXPERIENCE",
  projects: "PROJECTS",
  education: "EDUCATION",
  custom: "EXTRA SECTION (awards, activities...)",
};

/** Rewrites one part of the resume; returns edits in the main edit shape. */
const rewriteSection = async (env, user, jd, resume, target, entries) => {
  const out = await callOpenAI(
    env,
    user,
    SECTION_SYSTEM,
    `JOB DESCRIPTION:\n${jd}\n\nWHOLE RESUME, for context (JSON):\n${JSON.stringify(
      resume
    )}\n\nSECTION: ${SECTION_NAMES[target]}\nENTRIES TO REWRITE:\n${describeEntries(
      resume,
      target,
      entries
    )}`,
    "rewrite_section",
    SECTION_SCHEMA
  );
  const allowed = new Set(target === "custom" ? [0] : entries);
  return (out.edits || [])
    .filter((e) => allowed.has(target === "custom" ? 0 : e.entry))
    .map((e) => ({
      target,
      entry: target === "custom" ? 0 : e.entry,
      bullet: e.bullet,
      after: e.after,
      why: e.why,
    }));
};

const entryLabel = (r, target, entry) => {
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
const guardRemovals = (resume, list, edited) => {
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

export const onRequestPost = async ({ request, env }) => {
  if (!sameOrigin(request)) return error("forbidden", "Bad origin.", 403);
  const missingCfg = missingConfig(env, ["OPENAI_API_KEY", "SESSION_SECRET", "AIRESUME_KV"]);
  if (missingCfg.length) return error("not_configured", "AI tailoring is not set up yet.", 503);

  // Signed-in account (free or paid plan) or a one-resume pass from this browser.
  const user = await getUser(request, env);
  const passToken = passFrom(request);
  const access = await getAccess(env, user, passToken);
  const ps = planSettings(env);
  if (!access.canRun) {
    const [code, message] = denyRun(access, ps);
    return error(code, message, code === "login_required" ? 401 : 402);
  }
  if (access.kind === "free" && (await freeRunsToday(env)) >= ps.siteFreeCap)
    return error("busy", "Free AI runs are busy today. Please try again tomorrow, or choose a plan.", 429);
  const caller = user || { sub: `pass:${passToken.slice(0, 16)}` };

  let body;
  try {
    body = await request.json();
  } catch {
    return error("bad_request", "Bad request.", 400);
  }
  const jd = str(body.jd, MAX_JD);
  const resume = cleanResume(body.resume);
  const pages = Number.isInteger(body.pages) && body.pages > 0 && body.pages < 20 ? body.pages : 0;
  if (jd.length < 80) return error("bad_request", "Paste the full job description first.", 400);
  if (!hasContent(resume)) return error("bad_request", "Add your resume content first.", 400);

  // One call for the whole-resume decisions (summary, skills, gaps, cuts) and,
  // in parallel, one call per section part so every entry gets full attention.
  const prompt = `JOB DESCRIPTION:\n${jd}\n\nRESUME (JSON):\n${JSON.stringify(resume)}${
    pages ? `\n\nThe resume is currently ${pages} page${pages === 1 ? "" : "s"} long.` : ""
  }`;
  const jobs = sectionJobs(resume);

  // Count the run before calling the AI, so parallel requests can't slip past
  // the limit; give it back if the AI call fails.
  if (!(await takeRunLock(env, caller.sub)))
    return error("busy", "A rewrite is already running. Please wait for it to finish.", 429);
  await consumeRun(env, user, passToken, access);
  let main, parts;
  try {
    [main, ...parts] = await Promise.allSettled([
      callOpenAI(env, caller, SYSTEM, prompt, "tailor", SCHEMA),
      ...jobs.map(([target, entries]) => rewriteSection(env, caller, jd, resume, target, entries)),
    ]);
  } finally {
    await dropRunLock(env, caller.sub);
  }
  if (main.status !== "fulfilled") {
    await refundRun(env, user, passToken, access);
    return error("upstream_error", "The AI service is busy. Nothing was used; please try again.", 500);
  }
  const out = main.value;
  // A section part that failed just adds nothing; the rest still comes back.
  out.edits = [
    ...(out.edits || []).filter((e) => e.target === "summary"),
    ...parts.flatMap((p) => (p.status === "fulfilled" ? p.value : [])),
  ];

  // Guard rails: drop anything that points nowhere, adds numbers, or balloons.
  const allText = JSON.stringify(resume);
  const lowerText = allText.toLowerCase();
  const known = new Set(numbersIn(allText));
  // Keywords the model itself says the resume lacks must not slip into edits.
  const absent = (out.missing || [])
    .map((m) => str(m && m.keyword, 80).toLowerCase())
    .filter((k) => k && !lowerText.includes(k));
  const seen = new Set();
  const edits = (out.edits || [])
    .map((e) => ({ ...e, after: str(e.after, MAX_LINE * 3), why: str(e.why, 300) }))
    .filter((e) => {
      const before = beforeOf(resume, e);
      if (!before && e.target !== "summary") return false;
      if (before === undefined || !e.after || e.after === before) return false;
      if (e.after.length > Math.max(400, (before || "").length * 2 + 120)) return false;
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

  let skills = Array.isArray(out.skills)
    ? out.skills.map((x) => str(x, MAX_LINE)).filter(Boolean).slice(0, 12)
    : [];
  const sameSkills = sameSkillSet(skills, resume.skills);
  if (!sameSkills || skills.join("\n") === resume.skills.join("\n")) skills = [];

  const targets = ["summary", "work", "projects", "education", "skills"];
  const missing = (out.missing || [])
    .slice(0, 8)
    .map((m) => {
      let target = targets.includes(m.target) ? m.target : "skills";
      let entry = Number.isInteger(m.entry) ? m.entry : 0;
      if (["work", "projects", "education"].includes(target) && !resume[target][entry]) {
        target = resume.work.length ? "work" : "skills";
        entry = 0;
      }
      return {
        keyword: str(m.keyword, 80),
        ask: str(m.ask, 200),
        note: str(m.note, 240),
        target,
        entry,
      };
    })
    .filter((m) => m.keyword && !lowerText.includes(m.keyword.toLowerCase()));

  const remove = guardRemovals(resume, out.remove, seen);

  const after = await getAccess(env, user, passToken);
  return json({ edits, skills, missing, remove, access: publicAccess(after) });
};
