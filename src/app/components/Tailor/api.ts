import type { Resume } from "lib/redux/types";

export interface TailorEdit {
  target: "summary" | "work" | "projects" | "education" | "custom";
  entry: number;
  bullet: number;
  before: string;
  after: string;
  why: string;
  /** Set on edits that add a confirmed keyword. */
  keyword?: string;
}
export interface MissingKeyword {
  keyword: string;
  ask: string;
  note: string;
  target: "summary" | "work" | "projects" | "education" | "skills";
  entry: number;
}
/** A suggested cut: a bullet, or a whole entry when bullet = -1. */
export interface TailorCut {
  target: "work" | "projects" | "education" | "custom";
  entry: number;
  bullet: number;
  /** The bullet's text, or the entry's label ("Title, Company"). */
  before: string;
  why: string;
}
export interface TailorResult {
  edits: TailorEdit[];
  skills: string[];
  missing: MissingKeyword[];
  remove: TailorCut[];
  access: Access;
}
/** What this visitor may do (see server/access-view.js). */
export interface Access {
  kind: "admin" | "plan" | "pass" | "free" | "none";
  plan: "sprint" | "lifetime" | null;
  until: number | null;
  canRun: boolean;
  canExport: boolean;
  /** Free accounts download AI-tailored resumes with an airesume mark. */
  watermark: boolean;
  runsLeft: number | null;
  fairUseLeft: number | null;
}
export const NO_ACCESS: Access = {
  kind: "none",
  plan: null,
  until: null,
  canRun: false,
  canExport: false,
  watermark: false,
  runsLeft: 0,
  fairUseLeft: null,
};

/** 30-resume pass bought without signing in, kept in this browser. */
export const PASS_KEY = "airesume-pass";
export const readPass = () => {
  try {
    return localStorage.getItem(PASS_KEY) || "";
  } catch {
    return "";
  }
};
export const savePass = (token: string) => {
  try {
    localStorage.setItem(PASS_KEY, token);
  } catch {
    // Ignore
  }
};
export interface AddResult {
  edits: TailorEdit[];
  /** Keywords to append to the skills list. */
  skills: string[];
  notPlaced: string[];
}
export interface TailorUser {
  email: string;
  name: string;
  picture: string;
}

export class ApiError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

const call = async <T,>(path: string, init?: RequestInit): Promise<T> => {
  let res: Response;
  try {
    res = await fetch(path, {
      credentials: "same-origin",
      ...init,
      headers: {
        "content-type": "application/json",
        ...(readPass() ? { "x-airesume-pass": readPass() } : {}),
        ...(init?.headers || {}),
      },
    });
  } catch {
    throw new ApiError("network", "Could not reach airesume. Check your connection.");
  }
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    // A 404 means static hosting without functions (e.g. local dev); anything
    // else is a server or gateway error page.
    if (res.status === 404)
      throw new ApiError("not_configured", "AI tailoring is not available here.");
    throw new ApiError(
      "upstream_error",
      "The AI service had a problem. Nothing was used; please try again in a moment."
    );
  }
  if (!res.ok) {
    throw new ApiError(
      data?.error?.code || "error",
      data?.error?.message || "Something went wrong. Please try again."
    );
  }
  return data as T;
};

export const getConfig = () =>
  call<{ googleClientId: string; freeRuns: number; aiReady: boolean; paymentsReady: boolean }>(
    "/api/config"
  );
export const getMe = () => call<{ user: TailorUser | null; access: Access }>("/api/me");

export type PlanKey = "single" | "lifetime";
export interface PlanFacts {
  ready: boolean;
  prices: Record<PlanKey, number>;
  freeRuns: number;
  passRuns: number;
  passDays: number;
  fairUse: number;
  lifetimeSeats: number;
  lifetimeLeft: number;
}
export const getPlans = () => call<PlanFacts>("/api/billing/plans");
export const startCheckout = (plan: PlanKey, back = "/resume-builder") =>
  call<{ url: string }>("/api/billing/checkout", {
    method: "POST",
    body: JSON.stringify({ plan, back }),
  });
export const confirmCheckout = (sessionId: string) =>
  call<{ plan: PlanKey; pass?: string; until?: number | null }>("/api/billing/confirm", {
    method: "POST",
    body: JSON.stringify({ session_id: sessionId }),
  });

/** Set once a resume has been changed by AI; exporting it then needs a plan. */
export const AI_EDITED_KEY = "airesume-ai-edited";
export const AI_EDITED_EVENT = "airesume:ai-edited";
export const readAiEdited = () => {
  try {
    return localStorage.getItem(AI_EDITED_KEY) === "1";
  } catch {
    return false;
  }
};
export const setAiEdited = (on: boolean) => {
  try {
    if (on) localStorage.setItem(AI_EDITED_KEY, "1");
    else localStorage.removeItem(AI_EDITED_KEY);
  } catch {
    // Ignore
  }
  window.dispatchEvent(new Event(AI_EDITED_EVENT));
};
export const signIn = (credential: string) =>
  call<{ user: TailorUser }>("/api/auth/google", {
    method: "POST",
    body: JSON.stringify({ credential }),
  });
export const signOut = () => call("/api/auth/logout", { method: "POST", body: "{}" });

/** The compact shape the server expects. Indexes match the editor's arrays. */
export const toCompact = (r: Resume) => ({
  summary: r.profile.summary,
  work: r.workExperiences.map((w) => ({
    title: w.jobTitle,
    company: w.company,
    date: w.date,
    bullets: w.descriptions,
  })),
  projects: r.projects.map((p) => ({ name: p.project, date: p.date, bullets: p.descriptions })),
  education: r.educations.map((e) => ({
    school: e.school,
    degree: e.degree,
    bullets: e.descriptions,
  })),
  custom: r.custom.descriptions,
  skills: r.skills.descriptions.filter((s) => s.trim()),
});

/** Page count of the current PDF, published by the preview's control bar. */
const currentPages = () => {
  const n = Number(document.documentElement.dataset.resumePages);
  return Number.isInteger(n) && n > 0 ? n : undefined;
};

export const tailor = (jd: string, resume: Resume) =>
  call<TailorResult>("/api/tailor", {
    method: "POST",
    body: JSON.stringify({ jd, resume: toCompact(resume), pages: currentPages() }),
  }).then((r) => ({ ...r, remove: r.remove || [] }));

/** The label the server uses for a whole entry, to check a cut still points at it. */
export const entryLabel = (r: Resume, target: TailorCut["target"], entry: number) => {
  if (target === "work") {
    const w = r.workExperiences[entry];
    return w ? [w.jobTitle, w.company].filter(Boolean).join(", ") : undefined;
  }
  if (target === "projects") return r.projects[entry]?.project;
  if (target === "education") {
    const e = r.educations[entry];
    return e ? [e.school, e.degree].filter(Boolean).join(", ") : undefined;
  }
  return undefined;
};

/**
 * Applies cuts from the bottom up so indexes stay valid, and only where the
 * line or entry still matches what the AI saw.
 */
const applyCuts = (next: Resume, cuts: TailorCut[]) => {
  const linesOf = (c: TailorCut) =>
    c.target === "custom"
      ? next.custom.descriptions
      : c.target === "work"
      ? next.workExperiences[c.entry]?.descriptions
      : c.target === "projects"
      ? next.projects[c.entry]?.descriptions
      : next.educations[c.entry]?.descriptions;
  const bulletCuts = cuts
    .filter((c) => c.bullet >= 0)
    .sort((a, b) => a.target.localeCompare(b.target) || a.entry - b.entry || b.bullet - a.bullet);
  for (const c of bulletCuts) {
    const lines = linesOf(c);
    if (lines && lines[c.bullet] === c.before) lines.splice(c.bullet, 1);
  }
  const entryCuts = cuts
    .filter((c) => c.bullet < 0 && c.target !== "custom")
    .sort((a, b) => b.entry - a.entry);
  for (const c of entryCuts) {
    if (entryLabel(next, c.target, c.entry) !== c.before) continue;
    if (c.target === "work") next.workExperiences.splice(c.entry, 1);
    else if (c.target === "projects") next.projects.splice(c.entry, 1);
    else if (c.target === "education") next.educations.splice(c.entry, 1);
  }
};

export interface TrimResult {
  edits: TailorEdit[];
  remove: TailorCut[];
  plan: { est: number; pages: number; target: number; over: number };
  note?: string;
}
/** Suggests cuts and shorter lines so the resume fits `target` pages. */
export const trimResume = (jd: string, resume: Resume, target = 1) =>
  call<TrimResult>("/api/trim", {
    method: "POST",
    body: JSON.stringify({ jd, resume: toCompact(resume), pages: currentPages(), target }),
  }).then((r) => ({ ...r, edits: r.edits || [], remove: r.remove || [] }));

/** The PDF preview reports its page count here; see ResumeControlBar. */
export const PAGES_EVENT = "airesume:pages";
export const pagesNow = () => currentPages() || 0;

export const addKeywords = (
  jd: string,
  resume: Resume,
  confirmed: { keyword: string; detail: string; target: string; entry: number }[]
) =>
  call<AddResult>("/api/add", {
    method: "POST",
    body: JSON.stringify({ jd, resume: toCompact(resume), confirmed }),
  });

/** Appends skills to the last non-empty skills line. */
const appendSkills = (lines: string[], add: string[]) => {
  const out = [...lines];
  let i = out.length - 1;
  while (i >= 0 && !out[i].trim()) i--;
  if (i < 0) return [add.join(", ")];
  const line = out[i].trim();
  out[i] = /[:：]$/.test(line) ? `${line} ${add.join(", ")}` : `${line}, ${add.join(", ")}`;
  return out;
};

/**
 * Returns a new resume with the chosen edits applied. bullet = -1 adds a new
 * bullet at the end of that entry.
 */
export const applyEdits = (
  resume: Resume,
  edits: TailorEdit[],
  skills: string[] | null,
  addSkills: string[] = [],
  cuts: TailorCut[] = []
): Resume => {
  const next: Resume = structuredClone(resume);
  for (const e of edits) {
    if (e.target === "summary") {
      if (next.profile.summary.trim() === e.before.trim()) next.profile.summary = e.after;
      continue;
    }
    const lines =
      e.target === "custom"
        ? next.custom.descriptions
        : e.target === "work"
        ? next.workExperiences[e.entry]?.descriptions
        : e.target === "projects"
        ? next.projects[e.entry]?.descriptions
        : next.educations[e.entry]?.descriptions;
    if (!lines) continue;
    if (e.bullet < 0) {
      // New bullet: reuse a trailing empty line if the entry has one.
      const last = lines.length - 1;
      if (last >= 0 && !lines[last].trim()) lines[last] = e.after;
      else lines.push(e.after);
      continue;
    }
    // Only replace a line that still says what the AI saw.
    if (lines[e.bullet] === e.before) lines[e.bullet] = e.after;
  }
  if (skills && skills.length) next.skills.descriptions = skills;
  if (addSkills.length) next.skills.descriptions = appendSkills(next.skills.descriptions, addSkills);
  // Cuts last: edits and additions above use the original indexes.
  if (cuts.length) applyCuts(next, cuts);
  return next;
};

export const JD_KEY = "airesume-jd";
export const JD_EVENT = "airesume:jd";
/** Set for one page load when the checker hands over a resume and a job description. */
export const FROM_CHECKER_KEY = "airesume-from-checker";
