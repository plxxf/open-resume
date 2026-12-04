import {
  json,
  error,
  sameOrigin,
  getUser,
  usage,
  addUsage,
  missingConfig,
} from "../../server/lib.js";
import { MAX_JD, str, cleanResume, hasContent, callOpenAI } from "../../server/resume.js";
import { getAccess, passFrom, settings, takeRunLock, dropRunLock } from "../../server/billing.js";
import { guardEdits, guardRemovals, lengthPlan, LINES_PER_PAGE } from "../../server/guards.js";

// Shortens a resume to its page target: suggests bullets and entries to cut and
// long bullets to tighten. Every result is a suggestion the user accepts or rejects.
// It does not use up tailoring runs; it has its own daily cap, like adding keywords.

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["remove", "edits"],
  properties: {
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
  },
};

const SYSTEM = `You shorten a resume so it fits its page target, for students and new graduates.
You get the resume, how many lines must go, and (if given) the job it is for.
"remove": bullets or entries to cut, least useful first, until about the required number of lines is freed.
- "bullet" = index of a bullet to delete, or -1 to delete a whole entry.
- Cut first: bullets unrelated to the job, bullets that repeat another bullet, minor duties, old or weak entries.
- When two bullets say the same thing, cut only the weaker one; the other stays.
- Keep the most recent job, every degree (you may cut its bullets), the only entry of a section, and at least one bullet in each entry you keep.
- Keep bullets with numbers and results over bullets without.
"edits": long bullets (or the summary) rewritten shorter, keeping the same facts and every number. Only suggest an edit that saves at least a quarter of the line. Never add anything. Do not edit a bullet you cut.
Indexes: "work", "projects", "education": entry = index of the entry, bullet = index of the bullet. "custom": entry 0, bullet = index of the line. "summary": entry 0, bullet 0.
"why": one short sentence (e.g. "Repeats the bullet above", "Not related to this data role").`;

export const onRequestPost = async ({ request, env }) => {
  if (!sameOrigin(request)) return error("forbidden", "Bad origin.", 403);
  const missingCfg = missingConfig(env, ["OPENAI_API_KEY", "SESSION_SECRET", "AIRESUME_KV"]);
  if (missingCfg.length) return error("not_configured", "AI tailoring is not set up yet.", 503);

  const user = await getUser(request, env);
  const passToken = passFrom(request);
  const access = await getAccess(env, user, passToken);
  if (access.kind === "none")
    return error("login_required", "Sign in with Google to use AI tailoring.", 401);
  const caller = user || { sub: `pass:${passToken.slice(0, 16)}` };
  const used = await usage(env, caller.sub, "trim");
  const perDay = access.kind === "free" ? 6 : 20;
  if (access.kind !== "admin" && used.mine >= perDay)
    return error("trim_limit", "You have shortened your resume many times today. Try again tomorrow.", 429);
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
  const pages = Number.isInteger(body.pages) && body.pages > 0 && body.pages < 20 ? body.pages : 0;
  const target = body.target === 2 ? 2 : 1;
  const plan = lengthPlan(resume, pages, target);
  if (!plan.over)
    return json({ edits: [], remove: [], plan, note: "Your resume already fits." });

  if (!(await takeRunLock(env, `trim:${caller.sub}`)))
    return error("busy", "Still working on your last request. Please wait.", 429);
  await addUsage(env, caller.sub, used, "trim");
  let out;
  try {
    out = await callOpenAI(
      env,
      caller,
      SYSTEM,
      `${jd ? `JOB DESCRIPTION:\n${jd}\n\n` : ""}RESUME (JSON):\n${JSON.stringify(resume)}\n\nLENGTH: about ${
        plan.est
      } lines, ${plan.pages} pages now; one page holds about ${LINES_PER_PAGE} lines. Target: ${
        plan.target
      } page${plan.target === 1 ? "" : "s"}. Free about ${plan.over} lines.`,
      "trim",
      SCHEMA
    );
  } catch {
    return error("upstream_error", "The AI service is busy. Please try again.", 500);
  } finally {
    await dropRunLock(env, `trim:${caller.sub}`);
  }

  const { edits, seen } = guardEdits(resume, out.edits, { shorterOnly: true });
  const remove = guardRemovals(resume, out.remove, seen);
  return json({ edits, remove, plan });
};
