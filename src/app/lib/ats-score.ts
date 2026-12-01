import type { Resume } from "lib/redux/types";

// ATS keyword match, the same method as the checker on airesume.blog:
// pick the skills, tools and phrases a job description asks for, then see
// which ones the resume already shows. Must-have keywords count 2 points,
// nice-to-have keywords 1 point.

export interface AtsKeyword {
  label: string;
  key: string;
  w: number;
  tier: "core" | "nice";
}
export interface AtsScore {
  pct: number;
  hit: AtsKeyword[];
  miss: AtsKeyword[];
  total: number;
}

const SKILLS = ['Python','SQL','Excel','Tableau','Power BI','Looker','Google Analytics','SAS','SPSS','Stata','MATLAB','Java','JavaScript','TypeScript','C++','C#','HTML','CSS','React','Node.js','Vue','Angular','Django','Flask','Spring','Git','GitHub','Linux','AWS','Azure','Google Cloud','Docker','Kubernetes','REST API','machine learning','deep learning','data analysis','data analytics','data visualization','data cleaning','data quality','dashboards','statistics','statistical analysis','A/B testing','ETL','pandas','NumPy','scikit-learn','TensorFlow','PyTorch','NLP','Jira','Confluence','Agile','Scrum','Figma','Photoshop','Illustrator','InDesign','Canva','user research','UX research','wireframing','prototyping','Salesforce','HubSpot','CRM','SEO','SEM','Google Ads','social media','content creation','copywriting','email marketing','digital marketing','market research','project management','product management','stakeholder management','communication','written communication','presentation','public speaking','leadership','teamwork','problem solving','critical thinking','time management','attention to detail','customer service','sales','negotiation','financial modeling','financial analysis','accounting','budgeting','forecasting','QuickBooks','SAP','Bloomberg','valuation','auditing','GAAP','AutoCAD','SolidWorks','CAD','laboratory','data entry','Microsoft Office','PowerPoint','Google Sheets','Spanish','Mandarin','French','bilingual','supply chain','logistics','operations','inventory','quality assurance','unit testing','CI/CD','cybersecurity','networking','troubleshooting','technical support','recruiting','onboarding','training','mentoring','event planning','editing','research','patient care','tutoring','LaTeX','Snowflake','BigQuery','Spark','Airflow','dbt','NoSQL','MongoDB','PostgreSQL','MySQL','generative AI','LLM','prompt engineering'];

const STOP: Record<string, 1> = (
  'a about above across after again against all also am an and any are as at be because been before being below between both but by can could did do does doing down during each either etc few for from further had has have having he her here hers him his how i if in into is it its itself just least less like make many may me might more most must my no nor not now of off on once only or other our ours out over own per please same shall she should so some such than that the their them then there these they this those through to too under until up upon us very via was we were what when where which while who whom why will with within without would you your yours ' +
  'able ability abilities strong excellent good great new work working works team teams role roles job jobs position candidate candidates company opportunity opportunities experience experienced year years day days time based level using use used related relevant require required requirement requirements prefer preferred qualification qualifications responsibility responsibilities skill skills knowledge understanding familiarity proficiency proficient plus bonus ideal ideally looking join help support ensure provide environment need needs want apply application applicant equal employer employment status gender race religion age disability veteran benefit benefits salary pay range hour hours full part remote hybrid office location usa united states minimum degree bachelor master preferably field fields one two three four five multiple various key high highly fast paced dynamic collaborate collaborative closely including include includes well eoe eeo inc llc data clear across day'
)
  .split(/\s+/)
  .reduce((o, w) => ((o[w] = 1), o), {} as Record<string, 1>);

const stem = (w: string) => {
  w = w.replace(/\.+$/, "");
  if (w.length > 4 && /ies$/.test(w)) return w.slice(0, -3) + "y";
  if (w.length > 4 && /s$/.test(w) && !/(ss|us|is)$/.test(w)) return w.slice(0, -1);
  return w;
};
const toks = (t: string) =>
  (String(t).toLowerCase().replace(/[’']/g, "").replace(/-/g, " ").match(/[a-z0-9+#.]+(?:\/[a-z0-9+#.]+)*/g) || [])
    .map(stem)
    .filter((w) => w && w !== ".");
const hay = (t: string) => " " + toks(t).join(" ") + " ";
const has = (h: string, phrase: string) => h.indexOf(" " + toks(phrase).join(" ") + " ") > -1;

const splitJD = (jd: string) => {
  const core: string[] = [];
  const nice: string[] = [];
  let mode: "core" | "nice" = "core";
  jd.split("\n").forEach((l) => {
    const s = l.trim().toLowerCase();
    if (s.length < 70) {
      if (/(preferred|nice to have|nice-to-have|bonus|desired|pluses|good to have)/.test(s)) mode = "nice";
      else if (/(require|qualification|must have|what you.?ll need|you have|minimum|responsibilit|what you.?ll do|about the role|the role)/.test(s))
        mode = "core";
    }
    (mode === "nice" ? nice : core).push(l);
  });
  return { core: core.join("\n"), nice: nice.join("\n") };
};

/** The keywords a job description asks for, most important first (max 30). */
export const extractKeywords = (jd: string): AtsKeyword[] => {
  const all = hay(jd);
  const parts = splitJD(jd);
  const coreH = hay(parts.core);
  const found: AtsKeyword[] = [];
  const keys: Record<string, 1> = {};
  const add = (label: string, w: number) => {
    const k = toks(label).join(" ");
    if (!k || keys[k]) return;
    for (const f of found)
      if ((" " + f.key + " ").includes(" " + k + " ") || (" " + k + " ").includes(" " + f.key + " ")) return;
    keys[k] = 1;
    found.push({ label, key: k, w, tier: has(coreH, label) || !parts.nice.trim() ? "core" : "nice" });
  };
  [...SKILLS]
    .sort((a, b) => b.length - a.length)
    .forEach((s) => {
      if (has(all, s)) add(s, 3 + all.split(" " + toks(s).join(" ") + " ").length - 1);
    });
  const t = toks(jd);
  const uni: Record<string, number> = {};
  const bi: Record<string, number> = {};
  for (let i = 0; i < t.length; i++) {
    const a = t[i];
    const b = t[i + 1];
    if (!STOP[a] && a.length > 2 && !/^\d/.test(a)) uni[a] = (uni[a] || 0) + 1;
    if (b && !STOP[a] && !STOP[b] && a.length > 2 && b.length > 2 && !/^\d/.test(a + b)) {
      const k = a + " " + b;
      bi[k] = (bi[k] || 0) + 1;
    }
  }
  const extra: [string, number][] = [];
  Object.keys(bi).forEach((k) => bi[k] >= 2 && extra.push([k, bi[k] + 1]));
  Object.keys(uni).forEach((k) => uni[k] >= 3 && extra.push([k, uni[k]]));
  extra
    .sort((x, y) => y[1] - x[1])
    .slice(0, 12)
    .forEach((e) => add(e[0], e[1]));
  found.sort((x, y) => Number(y.tier === "core") - Number(x.tier === "core") || y.w - x.w);
  return found.slice(0, 30);
};

/** All the text an ATS would read from the resume. */
export const resumeText = (r: Resume) =>
  [
    r.profile.name,
    r.profile.summary,
    r.profile.location,
    ...r.workExperiences.flatMap((w) => [w.jobTitle, w.company, ...w.descriptions]),
    ...r.educations.flatMap((e) => [e.school, e.degree, ...e.descriptions]),
    ...r.projects.flatMap((p) => [p.project, ...p.descriptions]),
    ...r.skills.descriptions,
    ...r.skills.featuredSkills.map((s) => s.skill),
    ...r.custom.descriptions,
  ]
    .filter(Boolean)
    .join("\n");

export const scoreAgainst = (keywords: AtsKeyword[], text: string): AtsScore => {
  const h = hay(text);
  const hit: AtsKeyword[] = [];
  const miss: AtsKeyword[] = [];
  let got = 0;
  let tot = 0;
  keywords.forEach((k) => {
    const w = k.tier === "core" ? 2 : 1;
    tot += w;
    if (h.includes(" " + k.key + " ")) {
      hit.push(k);
      got += w;
    } else miss.push(k);
  });
  return { pct: tot ? Math.round((got / tot) * 100) : 0, hit, miss, total: keywords.length };
};

/** Enough job text to score against (same minimum as the checker). */
export const jdLongEnough = (jd: string) => (jd.match(/\S+/g) || []).length >= 25;
