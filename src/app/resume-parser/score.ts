import type { Resume } from "lib/redux/types";
import type { ResumeSectionToLines } from "lib/parse-resume-from-pdf/types";

export interface Check {
  label: string;
  found: boolean;
  value: string;
  weight: number;
  tip: string;
}
export interface CheckGroup {
  title: string;
  checks: Check[];
}
export interface Readability {
  score: number;
  grade: "Excellent" | "Good" | "Needs work" | "Hard to read";
  found: number;
  total: number;
  groups: CheckGroup[];
  sections: string[];
}

const has = (s: string | undefined) => !!s && s.trim().length > 0;
const first = <T,>(list: T[], pick: (x: T) => string) =>
  list.map(pick).find((v) => has(v)) || "";

/** Scores how much a parser could pull out of the PDF. Weights add up to 100. */
export const scoreReadability = (
  resume: Resume,
  sections: ResumeSectionToLines
): Readability => {
  const p = resume.profile;
  const edu = resume.educations;
  const work = resume.workExperiences;
  const bullets = work.reduce((n, w) => n + w.descriptions.filter(has).length, 0);
  const skills = [
    ...resume.skills.descriptions,
    ...resume.skills.featuredSkills.map((s) => s.skill),
  ].filter(has);

  const c = (label: string, value: string, weight: number, tip: string): Check => ({
    label,
    found: has(value),
    value,
    weight,
    tip,
  });

  const groups: CheckGroup[] = [
    {
      title: "Contact",
      checks: [
        c("Name", p.name, 12, "Put your full name alone on the first line, in plain text (not inside an image or text box)."),
        c("Email", p.email, 12, "Write your email as plain text near the top, e.g. name@email.com."),
        c("Phone", p.phone, 8, "Add a phone number with digits and normal separators, e.g. (555) 014-2290."),
        c("Location", p.location, 5, "Add your city and state or country, e.g. Austin, TX."),
        c("Link", p.url, 3, "Optional: add your LinkedIn or portfolio link as text."),
      ],
    },
    {
      title: "Education",
      checks: [
        c("School", first(edu, (e) => e.school), 10, "Use a heading named EDUCATION and put the school name on its own line."),
        c("Degree", first(edu, (e) => e.degree), 8, "Write the degree in words, e.g. B.S. in Economics."),
        c("Graduation date", first(edu, (e) => e.date), 5, "Add a date like May 2026 on the same line as the school."),
      ],
    },
    {
      title: "Experience",
      checks: [
        c("Job title", first(work, (w) => w.jobTitle), 10, "Use a heading named EXPERIENCE and give each job a clear title line."),
        c("Company", first(work, (w) => w.company), 8, "Put the company name on its own line or next to the title."),
        c("Dates", first(work, (w) => w.date), 6, "Add dates like Jun 2025 - Aug 2025 for each role."),
        c("Bullet points", bullets ? `${bullets} found` : "", 5, "Describe each role in short bullet points that start with •, - or *."),
      ],
    },
    {
      title: "Skills",
      checks: [c("Skills list", skills.length ? `${skills.length} line${skills.length > 1 ? "s" : ""}` : "", 8, "Add a SKILLS heading with a plain comma-separated list.")],
    },
  ];

  const all = groups.flatMap((g) => g.checks);
  const total = all.reduce((n, x) => n + x.weight, 0);
  const got = all.reduce((n, x) => n + (x.found ? x.weight : 0), 0);
  const score = total ? Math.round((got / total) * 100) : 0;
  const grade =
    score >= 90 ? "Excellent" : score >= 70 ? "Good" : score >= 45 ? "Needs work" : "Hard to read";
  return {
    score,
    grade,
    found: all.filter((x) => x.found).length,
    total: all.length,
    groups,
    sections: Object.keys(sections).filter((k) => k !== "profile"),
  };
};
