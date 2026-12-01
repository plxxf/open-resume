import {
  json,
  error,
  sameOrigin,
  getUser,
  usage,
  addUsage,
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
import { getAccess, passFrom, settings, takeRunLock, dropRunLock } from "../../server/billing.js";

// Adds job keywords the user has confirmed are true for them. The model may
// only use the resume's own facts plus what the user typed for each keyword.
// Every result comes back as a suggestion the user accepts or rejects.

const MAX_CONFIRMED = 8;
const TARGETS = ["summary", "work", "projects", "education", "skills"];

// Words that carry no meaning of their own in a job keyword ("handle site
// incident management", "perform audits and inspections").
// prettier-ignore
const FILLER = new Set(["and", "the", "for", "with", "of", "to", "in", "on", "a", "an", "all", "any", "related",
  "handle", "handling", "conduct", "conducting", "perform", "performing", "ensure", "ensuring", "provide",
  "providing", "support", "supporting", "carry", "out", "assist", "assisting", "help", "manage", "work",
  "working", "strong", "good", "excellent", "knowledge", "experience", "ability", "skills", "skill"]);
const words = (s) => s.toLowerCase().match(/[a-z0-9+#]+/g) || [];
const roots = (s) =>
  words(s)
    .filter((w) => !FILLER.has(w) && (w.length > 2 || /\d/.test(w)))
    .map((w) => w.slice(0, 5));

// The line must carry the keyword's meaning: most of its content words (by
// their first 5 letters, so "incident investigation" matches "Investigated
// near-miss incidents"). One of three may be missing.
const mentions = (text, kw) => {
  const have = new Set(words(text).map((w) => w.slice(0, 5)));
  const need = [...new Set(roots(kw))];
  if (!need.length) return false;
  const hits = need.filter((r) => have.has(r)).length;
  return need.length <= 2 ? hits === need.length : hits >= Math.ceil(need.length * 0.66);
};

// At least one content word in common, e.g. a line built from the note
// "emergency drills" that says "Took part in emergency drills".
const sharesRoot = (text, other) => {
  const have = new Set(words(text).map((w) => w.slice(0, 5)));
  return roots(other).some((r) => have.has(r));
};

const POLISH_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["lines"],
  properties: {
    lines: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["keyword", "line"],
        properties: { keyword: { type: "string" }, line: { type: "string" } },
      },
    },
  },
};

const POLISH_SYSTEM = `Turn each candidate's note into ONE polished resume bullet.
- Start with a strong past-tense verb, no first-person pronouns, under about 25 words.
- Use only what the note says, plus the keyword itself. Never add numbers, tools, employers, results or scale that the note does not give.
- Work the keyword in naturally if it fits; otherwise keep the note's own words.
Return one line per keyword, with the keyword copied exactly.`;

/** Where a new bullet for a confirmed keyword goes: its suggested entry, or the first one that exists. */
const placeFor = (resume, c) => {
  if (["work", "projects", "education"].includes(c.target) && resume[c.target][c.entry])
    return { target: c.target, entry: c.entry };
  if (resume.work.length) return { target: "work", entry: 0 };
  if (resume.projects.length) return { target: "projects", entry: 0 };
  return null;
};

// prettier-ignore
const BASE_VERBS = ["report", "lead", "conduct", "organize", "organise", "support", "assist", "plan", "manage",
  "prepare", "coordinate", "review", "train", "inspect", "participate", "join", "help", "handle", "draft",
  "develop", "create", "build", "run", "write", "update", "monitor", "track", "investigate", "audit", "attend"];
const IRREGULAR = { lead: "Led", run: "Ran", write: "Wrote", build: "Built", join: "Joined" };
const pastTense = (w) => {
  const lower = w.toLowerCase();
  if (IRREGULAR[lower]) return IRREGULAR[lower];
  const past = lower.endsWith("e") ? `${lower}d` : `${lower}ed`;
  return past.charAt(0).toUpperCase() + past.slice(1);
};

/** Last resort: the note itself, tidied into a bullet that starts with a verb. */
const tidyNote = (note) => {
  let t = note
    .trim()
    .replace(/\s+/g, " ")
    .replace(/^(i|we)\s+/i, "")
    .replace(/\b(my|our)\s+/gi, "")
    .replace(/[.;,\s]+$/, "");
  const [first, ...rest] = t.split(" ");
  const f = first.toLowerCase();
  if (/ed$/.test(f)) t = first.charAt(0).toUpperCase() + first.slice(1) + (rest.length ? ` ${rest.join(" ")}` : "");
  else if (BASE_VERBS.includes(f)) t = `${pastTense(f)}${rest.length ? ` ${rest.join(" ")}` : ""}`;
  else t = `Contributed to ${t.charAt(0).toLowerCase()}${t.slice(1)}`;
  return t;
};

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["edits", "skills"],
  properties: {
    edits: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["keyword", "target", "entry", "bullet", "after", "why"],
        properties: {
          keyword: { type: "string" },
          target: { type: "string", enum: ["summary", "work", "projects", "education"] },
          entry: { type: "integer" },
          bullet: { type: "integer" },
          after: { type: "string" },
          why: { type: "string" },
        },
      },
    },
    skills: { type: "array", items: { type: "string" } },
  },
};

const SYSTEM = `You add job keywords to a resume. The candidate has CONFIRMED that each keyword below is true for them, sometimes with a short note on what they did.
For each confirmed keyword, do exactly one of these. Use the keyword's important words in the line, in natural grammar (for "handle site incident management" you may write "...supporting site incident management").
- Rewrite one existing bullet in the suggested entry (or the best-fitting entry) so it naturally includes the keyword. Use "bullet" = that bullet's index. Prefer this when an existing bullet is clearly about related work.
- Add one new bullet to an entry. Use "bullet" = -1. Build it only from the candidate's note and facts already in that entry.
- If it is a tool, software, certification or standard (e.g. "ISO 45001", "AutoCAD"), and the note gives no context for a bullet, put the keyword in "skills" instead of an edit.
Hard rules:
- Never invent details the candidate did not give: no new numbers, employers, dates, tools, results or scale. If the note is empty, keep the new wording general and modest (e.g. "Supported incident investigations ...").
- Do not mention any keyword that is not in the confirmed list unless the resume already shows it.
- Never change numbers already in a bullet. Use strong verbs, no first-person pronouns, under about 30 words, in the resume's language.
- Each keyword appears in at most one edit. Do not edit the same bullet twice.
- "summary" target: rewrite the whole summary (entry 0, bullet 0) only if the resume has a summary and that is the best place.
"skills": the keywords to add to the skills list, exactly as written in the confirmed list. [] if none.
"why": one short sentence saying where you put the keyword and why.`;

export const onRequestPost = async ({ request, env }) => {
  if (!sameOrigin(request)) return error("forbidden", "Bad origin.", 403);
  const missingCfg = missingConfig(env, ["OPENAI_API_KEY", "SESSION_SECRET", "AIRESUME_KV"]);
  if (missingCfg.length) return error("not_configured", "AI tailoring is not set up yet.", 503);

  // Anyone who can use AI tailoring (account or one-resume pass) may add the
  // keywords they confirmed; it does not use up tailoring runs, but has a daily cap.
  const user = await getUser(request, env);
  const passToken = passFrom(request);
  const access = await getAccess(env, user, passToken);
  if (access.kind === "none")
    return error("login_required", "Sign in with Google to use AI tailoring.", 401);
  const caller = user || { sub: `pass:${passToken.slice(0, 16)}` };
  const used = await usage(env, caller.sub, "add");
  const perDay = access.kind === "free" ? 6 : 20;
  if (access.kind !== "admin" && used.mine >= perDay)
    return error("add_limit", "You have added keywords many times today. Try again tomorrow.", 429);
  if (access.kind !== "admin" && used.all >= settings(env).siteAddCap)
    return error("busy", "The AI is busy today. Please try again tomorrow.", 429);

  let body;
  try {
    body = await request.json();
  } catch {
    return error("bad_request", "Bad request.", 400);
  }
  const jd = str(body.jd, MAX_JD);
  const resume = cleanResume(body.resume);
  if (!hasContent(resume)) return error("bad_request", "Add your resume content first.", 400);
  const confirmed = (Array.isArray(body.confirmed) ? body.confirmed : [])
    .filter((c) => c && typeof c === "object")
    .slice(0, MAX_CONFIRMED)
    .map((c) => ({
      keyword: str(c.keyword, 80),
      detail: str(c.detail, 300),
      target: TARGETS.includes(c.target) ? c.target : "skills",
      entry: Number.isInteger(c.entry) ? c.entry : 0,
    }))
    .filter((c) => c.keyword);
  if (!confirmed.length) return error("bad_request", "Tick at least one keyword first.", 400);

  // Count it before calling the AI, one request at a time per account or pass.
  if (!(await takeRunLock(env, `add:${caller.sub}`)))
    return error("busy", "Still working on your last request. Please wait.", 429);
  await addUsage(env, caller.sub, used, "add");
  try {
    return await addKeywords(env, caller, jd, resume, confirmed);
  } finally {
    await dropRunLock(env, `add:${caller.sub}`);
  }
};

const addKeywords = async (env, caller, jd, resume, confirmed) => {
  let out;
  try {
    out = await callOpenAI(
      env,
      caller,
      SYSTEM,
      `JOB DESCRIPTION (for wording only):\n${jd}\n\nRESUME (JSON):\n${JSON.stringify(
        resume
      )}\n\nCONFIRMED KEYWORDS (keyword, candidate's note, suggested place):\n${JSON.stringify(
        confirmed
      )}`,
      "add_keywords",
      SCHEMA
    );
  } catch {
    return error("upstream_error", "The AI service is busy. Please try again.", 500);
  }

  // Guard rails: numbers may only come from the resume or the user's notes;
  // each edit must carry a confirmed keyword and point at a real place.
  const resumeText = JSON.stringify(resume);
  const known = new Set(numbersIn(resumeText + " " + confirmed.map((c) => c.detail).join(" ")));
  const confirmedLower = confirmed.map((c) => c.keyword.toLowerCase());
  const seenPlace = new Set();
  const seenKeyword = new Set();
  const edits = (out.edits || [])
    .map((e) => ({ ...e, after: str(e.after, MAX_LINE), why: str(e.why, 300) }))
    .filter((e) => {
      const kw = str(e.keyword, 80).toLowerCase();
      if (!confirmedLower.includes(kw) || seenKeyword.has(kw)) return false;
      const note = confirmed.find((c) => c.keyword.toLowerCase() === kw)?.detail || "";
      if (!mentions(e.after, kw) && !(note && sharesRoot(e.after, note))) return false;
      const bullet = Number.isInteger(e.bullet) ? e.bullet : -1;
      e.bullet = e.target === "summary" ? 0 : bullet < 0 ? -1 : bullet;
      e.entry = e.target === "summary" ? 0 : e.entry;
      const before = beforeOf(resume, e);
      if (before === undefined) return false;
      if (e.target === "summary" && !before) return false;
      if (e.bullet >= 0 && !before) return false;
      if (e.after === before) return false;
      if (e.after.length > Math.max(320, (before || "").length * 2 + 120)) return false;
      if (numbersIn(e.after).some((n) => !known.has(n))) return false;
      const place = `${e.target}:${e.entry}:${e.bullet}`;
      if (e.bullet >= 0 && seenPlace.has(place)) return false;
      seenPlace.add(place);
      seenKeyword.add(kw);
      return true;
    })
    .map((e) => ({
      keyword: str(e.keyword, 80),
      target: e.target,
      entry: e.entry,
      bullet: e.bullet,
      before: beforeOf(resume, e) || "",
      after: e.after,
      why: e.why,
    }));

  const lowerResume = resumeText.toLowerCase();
  const skills = (Array.isArray(out.skills) ? out.skills : [])
    .map((s) => str(s, 80))
    .filter((s) => {
      const k = s.toLowerCase();
      return confirmedLower.includes(k) && !seenKeyword.has(k) && !lowerResume.includes(k);
    })
    .filter((s, i, a) => a.findIndex((x) => x.toLowerCase() === s.toLowerCase()) === i);

  // Everything the user ticked must end up in the resume. For anything the
  // first pass could not place: polish the user's note into a bullet; if
  // that fails too, use the note as written; with no note, add to skills.
  const placed = () => new Set([...seenKeyword, ...skills.map((x) => x.toLowerCase())]);
  const left = () => confirmed.filter((c) => !placed().has(c.keyword.toLowerCase()));

  const withNote = left().filter((c) => c.detail && placeFor(resume, c));
  if (withNote.length) {
    let polished = [];
    try {
      const res = await callOpenAI(
        env,
        caller,
        POLISH_SYSTEM,
        JSON.stringify(withNote.map((c) => ({ keyword: c.keyword, note: c.detail }))),
        "polish_notes",
        POLISH_SCHEMA
      );
      polished = res.lines || [];
    } catch {
      // Fall through to the notes as written.
    }
    for (const c of withNote) {
      const kw = c.keyword.toLowerCase();
      const p = polished.find((x) => str(x.keyword, 80).toLowerCase() === kw);
      let line = p ? str(p.line, 320) : "";
      const ok =
        line &&
        !numbersIn(line).some((n) => !known.has(n)) &&
        (sharesRoot(line, c.detail) || mentions(line, c.keyword));
      if (!ok) line = tidyNote(c.detail);
      const { target, entry } = placeFor(resume, c);
      edits.push({
        keyword: c.keyword,
        target,
        entry,
        bullet: -1,
        before: "",
        after: line,
        why: "Added from your note.",
      });
      seenKeyword.add(kw);
    }
  }
  for (const c of left()) {
    if (!lowerResume.includes(c.keyword.toLowerCase())) skills.push(c.keyword);
  }

  return json({ edits, skills, notPlaced: left().map((c) => c.keyword).filter((k) => !skills.includes(k)) });
};
