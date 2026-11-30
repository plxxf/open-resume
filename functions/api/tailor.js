import {
  json,
  error,
  sameOrigin,
  getUser,
  limits,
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

// Rewrites resume wording for one job description with the OpenAI API.
// Rules: only facts already in the resume, every change is returned as a
// suggestion the user accepts or rejects in the editor.

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["edits", "skills", "missing"],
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
- "summary": rewrite the summary (entry 0, bullet 0). If the resume has no summary, write one only from facts in the resume.
- "work", "projects", "education": entry = index of the entry, bullet = index of the bullet in that entry.
- "custom": entry 0, bullet = index of the line.
"skills": the same skill lines in a better order for this job, with the items inside each line reordered so job-relevant ones come first. Do not add, drop or rename items. Return [] if the order is already good.
"missing": up to 8 important skills, duties or experiences from the job description that the resume does NOT show in any wording, most important first. Never put these into edits.
Before listing one, check the whole resume: if it already shows the same kind of work in other words (e.g. the job says "conduct trainings" and the resume says "developed safety onboarding videos"; the job says "audits and inspections" and the resume says "site inspections"), do NOT list it; cover it with an edit instead. Only list what is truly absent. For each:
- "keyword": a short NOUN phrase of 1–3 words taken from the job, with no leading verb (e.g. "incident management", "contractor management", "emergency response", "ISO 45001"; not "handle site incident management").
- "ask": one plain yes/no question to the candidate, e.g. "Have you investigated or reported a workplace incident?"
- "note": an example of what counts, in a few words (e.g. "near-miss reports, root-cause analysis, accident reports").
- "target" and "entry": where it would fit best in this resume: the work/projects/education entry index it most likely belongs to, or "skills" (entry 0) for a tool or certification, or "summary" (entry 0).
"why": one short sentence explaining the change in terms of the job.`;

const items = (line) =>
  line
    .split(/[,;:]/)
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean)
    .sort()
    .join("|");

export const onRequestPost = async ({ request, env }) => {
  if (!sameOrigin(request)) return error("forbidden", "Bad origin.", 403);
  const missingCfg = missingConfig(env, ["OPENAI_API_KEY", "SESSION_SECRET", "AIRESUME_KV"]);
  if (missingCfg.length) return error("not_configured", "AI tailoring is not set up yet.", 503);

  const user = await getUser(request, env);
  if (!user) return error("login_required", "Sign in with Google to use AI tailoring.", 401);

  const { perUser, site } = limits(env, user);
  const used = await usage(env, user.sub);
  if (used.mine >= perUser)
    return error("free_quota_used", `You have used today's ${perUser} free tailoring runs. Try again tomorrow.`, 429);
  if (used.all >= site)
    return error("busy", "AI tailoring is busy today. Please try again tomorrow.", 429);

  let body;
  try {
    body = await request.json();
  } catch {
    return error("bad_request", "Bad request.", 400);
  }
  const jd = str(body.jd, MAX_JD);
  const resume = cleanResume(body.resume);
  if (jd.length < 80) return error("bad_request", "Paste the full job description first.", 400);
  if (!hasContent(resume)) return error("bad_request", "Add your resume content first.", 400);

  let out;
  try {
    out = await callOpenAI(
      env,
      user,
      SYSTEM,
      `JOB DESCRIPTION:\n${jd}\n\nRESUME (JSON):\n${JSON.stringify(resume)}`,
      "tailor",
      SCHEMA
    );
  } catch {
    return error("upstream_error", "The AI service is busy. Nothing was used; please try again.", 502);
  }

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
      const lowerAfter = e.after.toLowerCase();
      if (absent.some((k) => lowerAfter.includes(k))) return false;
      const key = `${e.target}:${e.entry}:${e.bullet}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((e) => ({ ...e, before: beforeOf(resume, e) || "" }));

  let skills = Array.isArray(out.skills) ? out.skills.map((s) => str(s, MAX_LINE)) : [];
  const sameSkills =
    skills.length === resume.skills.length &&
    skills.map(items).sort().join("#") === resume.skills.map(items).sort().join("#");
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

  await addUsage(env, user.sub, used);
  return json({ edits, skills, missing, left: Math.max(0, perUser - used.mine - 1) });
};
