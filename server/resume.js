// Resume helpers shared by /api/tailor and /api/add.

export const MAX_JD = 12000;
export const MAX_FIELD = 400;
export const MAX_LINE = 600;
const MAX_ENTRIES = 12;
const MAX_LINES = 12;

export const str = (v, max = MAX_FIELD) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const lines = (v) =>
  Array.isArray(v) ? v.map((l) => str(l, MAX_LINE)).filter(Boolean).slice(0, MAX_LINES) : [];
// Bullets keep their positions (empty lines included) so edit indexes match the editor.
const bullets = (v) =>
  Array.isArray(v) ? v.slice(0, MAX_LINES).map((l) => str(l, MAX_LINE)) : [];
const list = (v, map) =>
  Array.isArray(v) ? v.filter((x) => x && typeof x === "object").slice(0, MAX_ENTRIES).map(map) : [];

export const cleanResume = (r = {}) => ({
  summary: str(r.summary, 1500),
  work: list(r.work, (w) => ({
    title: str(w.title),
    company: str(w.company),
    date: str(w.date, 60),
    bullets: bullets(w.bullets),
  })),
  projects: list(r.projects, (p) => ({
    name: str(p.name),
    date: str(p.date, 60),
    bullets: bullets(p.bullets),
  })),
  education: list(r.education, (e) => ({
    school: str(e.school),
    degree: str(e.degree),
    bullets: bullets(e.bullets),
  })),
  custom: bullets(r.custom),
  skills: lines(r.skills),
});

export const hasContent = (r) =>
  Boolean(r.summary || r.work.length || r.projects.length || r.education.length);

export const numbersIn = (s) =>
  (String(s).match(/\d+(?:[.,]\d+)*%?/g) || []).map((n) => n.replace(/,/g, ""));

/** The current text of the line an edit points at; "" for a new line, undefined if nowhere. */
export const beforeOf = (r, e) => {
  if (e.target === "summary") return r.summary;
  if (e.target === "custom") return e.bullet < 0 ? "" : r.custom[e.bullet];
  const entry = (r[e.target] || [])[e.entry];
  if (!entry) return undefined;
  return e.bullet < 0 ? "" : entry.bullets[e.bullet];
};

export const callOpenAI = async (env, user, system, content, name, schema) => {
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      authorization: `Bearer ${env.OPENAI_API_KEY}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: env.OPENAI_MODEL || "gpt-4.1-mini",
      messages: [
        { role: "system", content: system },
        { role: "user", content },
      ],
      response_format: { type: "json_schema", json_schema: { name, strict: true, schema } },
      max_completion_tokens: 4000,
      user: user.sub,
    }),
  });
  if (!res.ok) {
    console.log("openai error", res.status, (await res.text()).slice(0, 500));
    throw new Error("upstream");
  }
  const data = await res.json();
  return JSON.parse(data.choices[0].message.content);
};
