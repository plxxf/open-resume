"use client";
import { useEffect, useRef, useState } from "react";
import {
  clearPurchase,
  getAuthState,
  markSignedOut,
  openSignIn,
  setAccess,
  useAuth,
} from "components/Auth/auth";
import { rememberOriginal, showOriginal, useCompare } from "components/Tailor/compare";
import { selectSettings } from "lib/redux/settingsSlice";
import { downloadWord } from "lib/export-word";
import { useAppDispatch, useAppSelector } from "lib/redux/hooks";
import { selectResume, setResume } from "lib/redux/resumeSlice";
import type { Resume } from "lib/redux/types";
import {
  ApiError,
  JD_EVENT,
  FROM_CHECKER_KEY,
  addKeywords,
  JD_KEY,
  applyEdits,
  setAiEdited,
  tailor,
  type Access,
  type MissingKeyword,
  type TailorEdit,
  type TailorResult,
} from "components/Tailor/api";

const TARGET_LABEL: Record<string, string> = {
  summary: "Summary",
  work: "Work experience",
  projects: "Project",
  education: "Education",
  custom: "Extra section",
};

const placeLabel = (resume: Resume, target: string, entry: number) => {
  if (target === "work") {
    const w = resume.workExperiences[entry];
    return w ? [w.jobTitle, w.company].filter(Boolean).join(", ") || "Work experience" : "Work experience";
  }
  if (target === "projects") return resume.projects[entry]?.project || "Project";
  if (target === "education") return resume.educations[entry]?.school || "Education";
  return TARGET_LABEL[target] || target;
};

const EditItem = ({
  edit,
  checked,
  onToggle,
  resume,
}: {
  edit: TailorEdit;
  checked: boolean;
  onToggle: () => void;
  resume: Resume;
}) => (
  <li className="rounded-md border border-gray-200 p-3">
    <label className="flex gap-3">
      <input type="checkbox" className="mt-1" checked={checked} onChange={onToggle} />
      <span className="flex flex-col gap-1 text-sm">
        <span className="text-xs font-semibold uppercase tracking-wide text-gray-500">
          {edit.target === "summary" ? "Summary" : placeLabel(resume, edit.target, edit.entry)}
          {edit.bullet < 0 ? " · new bullet" : ""}
          {edit.keyword ? ` · adds “${edit.keyword}”` : ""}
        </span>
        {edit.before && <span className="text-gray-400 line-through">{edit.before}</span>}
        <span className="text-gray-900">{edit.after}</span>
        {edit.why && <span className="text-xs text-blue-700">{edit.why}</span>}
      </span>
    </label>
  </li>
);

/** One line under the Tailor button about what this visitor has left. */
const runNote = (a: Access, freeRuns: number) => {
  if (a.kind === "none")
    return `${freeRuns} free AI ${freeRuns === 1 ? "run" : "runs"} with a Google sign-in`;
  if (a.kind === "free")
    return a.runsLeft
      ? `${a.runsLeft} free AI ${a.runsLeft === 1 ? "run" : "runs"} left`
      : "Free AI run used";
  if (a.kind === "pass") return `${a.runsLeft} AI ${a.runsLeft === 1 ? "run" : "runs"} left on your pass`;
  if (a.kind === "plan" && a.fairUseLeft !== null && a.fairUseLeft < 5)
    return `${a.fairUseLeft} AI runs left today`;
  return "";
};

const readJd = () => {
  try {
    return localStorage.getItem(JD_KEY) || "";
  } catch {
    return "";
  }
};

export const TailorPanel = () => {
  const dispatch = useAppDispatch();
  const resume = useAppSelector(selectResume);

  const auth = useAuth();
  const compare = useCompare();
  const { user, access } = auth;
  const [jd, setJd] = useState("");
  const [busy, setBusy] = useState(false);
  // upgrade: also show a link to the plans.
  const [message, setMessage] = useState<{ text: string; bad?: boolean; upgrade?: boolean } | null>(
    null
  );
  const [result, setResult] = useState<TailorResult | null>(null);
  const [picked, setPicked] = useState<boolean[]>([]);
  const [pickSkills, setPickSkills] = useState(true);
  const [pickedCuts, setPickedCuts] = useState<boolean[]>([]);
  const [missing, setMissing] = useState<MissingKeyword[]>([]);
  // Missing keywords the user says are true for them, with an optional note.
  const [have, setHave] = useState<Record<string, { on: boolean; detail: string }>>({});
  // Lines just added from ticked keywords, shown under the message.
  const [added, setAdded] = useState<string[]>([]);
  const [undo, setUndo] = useState<Resume | null>(null);

  // Job description: kept in this browser, also filled by the checker hand-off.
  useEffect(() => {
    setJd(readJd());
    const onJd = () => setJd(readJd());
    window.addEventListener(JD_EVENT, onJd);
    return () => window.removeEventListener(JD_EVENT, onJd);
  }, []);
  // Arrived from the ATS check with a job description: show the panel and the next step.
  const panelRef = useRef<HTMLElement>(null);
  const [fromChecker, setFromChecker] = useState(false);
  useEffect(() => {
    if (!auth.loaded || !panelRef.current) return;
    let flagged = false;
    try {
      flagged = sessionStorage.getItem(FROM_CHECKER_KEY) === "1";
      sessionStorage.removeItem(FROM_CHECKER_KEY);
    } catch {
      // Ignore
    }
    if (!flagged) return;
    setFromChecker(true);
    panelRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [auth.loaded]);

  const changeJd = (value: string) => {
    setJd(value);
    try {
      localStorage.setItem(JD_KEY, value);
    } catch {
      // Ignore
    }
  };

  const run = () => {
    const now = getAuthState().access;
    if (now.kind === "none") {
      // Sign in (or buy a one-resume pass), then carry on with this run.
      openSignIn("Sign in to tailor your resume to this job.", () => runRef.current());
      return;
    }
    if (!now.canRun && (now.kind === "free" || now.kind === "pass") && getAuthState().paymentsReady) {
      setMessage({
        text:
          now.kind === "free"
            ? "You have used your free AI run. Choose a plan to keep tailoring and to download."
            : "This resume pass has no AI runs left. Choose a plan to keep tailoring.",
        bad: true,
        upgrade: true,
      });
      return;
    }
    setFromChecker(false);
    setMessage(null);
    setResult(null);
    setMissing([]);
    setHave({});
    setAdded([]);
    setUndo(null);
    if (jd.trim().length < 80) {
      setMessage({ text: "Paste the full job description first.", bad: true });
      return;
    }
    setBusy(true);
    tailor(jd, resume)
      .then((r) => {
        setResult(r);
        setMissing(r.missing);
        setPicked(r.edits.map(() => true));
        setPickedCuts(r.remove.map(() => true));
        setPickSkills(true);
        setAccess(r.access);
        if (!r.edits.length && !r.skills.length && !r.remove.length)
          setMessage({ text: "No changes suggested: your wording already fits this job well." });
      })
      .catch((e: ApiError) => {
        if (e.code === "login_required") markSignedOut();
        setMessage({
          text: e.message,
          bad: true,
          upgrade: ["free_quota_used", "pass_used"].includes(e.code),
        });
      })
      .finally(() => setBusy(false));
  };

  const apply = () => {
    if (!result) return;
    const chosen = result.edits.filter((_, i) => picked[i]);
    const cuts = result.remove.filter((_, i) => pickedCuts[i]);
    const next = applyEdits(resume, chosen, pickSkills ? result.skills : null, [], cuts);
    if (chosen.length || cuts.length || pickSkills) setAiEdited(true);
    rememberOriginal(resume);
    showOriginal(false);
    setUndo(resume);
    dispatch(setResume(next));
    // Whole entries were removed: point missing keywords at the right entries again.
    const gone = cuts.filter((c) => c.bullet < 0);
    if (gone.length)
      setMissing((list) =>
        list.map((m): MissingKeyword => {
          if (m.target !== "work" && m.target !== "projects" && m.target !== "education") return m;
          const removed = gone.filter((c) => c.target === m.target);
          if (removed.some((c) => c.entry === m.entry)) return { ...m, target: "work", entry: 0 };
          return { ...m, entry: m.entry - removed.filter((c) => c.entry < m.entry).length };
        })
      );
    const n = chosen.length + (pickSkills && result.skills.length ? 1 : 0);
    setResult(null);
    setMessage({
      text:
        `Applied ${n} change${n === 1 ? "" : "s"}` +
        (cuts.length ? ` and removed ${cuts.length} item${cuts.length === 1 ? "" : "s"}` : "") +
        ". Check every line before you export.",
    });
  };

  const revert = () => {
    if (!undo) return;
    dispatch(setResume(undo));
    setUndo(null);
    setAdded([]);
    setMessage({ text: "Changes undone." });
  };

  const ticked = missing.filter((m) => have[m.keyword]?.on);
  const reviewing = Boolean(
    result && (result.edits.length > 0 || result.skills.length > 0 || result.remove.length > 0)
  );

  const showPreview = () => {
    const el = document.getElementById("resume-preview");
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    el.classList.add("ring-4", "ring-blue-300");
    window.setTimeout(() => el.classList.remove("ring-4", "ring-blue-300"), 1500);
  };
  const settings = useAppSelector(selectSettings);
  // A resume changed by AI needs a plan (or pass) to export.
  const exportLocked = auth.aiEdited && !access.canExport;
  const lockedMessage = () =>
    setMessage({
      text: "Downloading a resume tailored with AI needs a plan or a one-resume pass. Your edits are kept.",
      bad: true,
      upgrade: true,
    });
  const downloadWordFile = () => {
    if (exportLocked) return lockedMessage();
    downloadWord(resume, settings, `${resume.profile.name || "Resume"} - Resume`).catch((e: Error) =>
      setMessage({ text: e.message || "The Word file could not be created.", bad: true })
    );
  };
  const downloadResume = () => {
    if (exportLocked) return lockedMessage();
    const link = document.getElementById("resume-download") as HTMLAnchorElement | null;
    if (link && link.href) link.click();
    else setMessage({ text: "The PDF is still being prepared. Try again in a moment.", bad: true });
  };

  const runAdd = () => {
    if (!ticked.length) return;
    setMessage(null);
    setBusy(true);
    addKeywords(
      jd,
      resume,
      ticked.map((m) => ({
        keyword: m.keyword,
        detail: have[m.keyword]?.detail || "",
        target: m.target,
        entry: m.entry,
      }))
    )
      .then((r) => {
        // The user already confirmed these: add them straight away (Undo is there).
        const next = applyEdits(resume, r.edits, null, r.skills);
        if (r.edits.length || r.skills.length) setAiEdited(true);
        rememberOriginal(resume);
        showOriginal(false);
        setUndo(resume);
        dispatch(setResume(next));
        const done = new Set(
          [...r.edits.map((e) => e.keyword || ""), ...r.skills].map((k) => k.toLowerCase())
        );
        setMissing((list) => list.filter((m) => !done.has(m.keyword.toLowerCase())));
        setHave({});
        setAdded([
          ...r.edits.map((e) => `${placeLabel(resume, e.target, e.entry)}: ${e.after}`),
          ...(r.skills.length ? [`Skills: ${r.skills.join(", ")}`] : []),
        ]);
        const n = r.edits.length + r.skills.length;
        setMessage({
          text: n
            ? `Added ${n} line${n === 1 ? "" : "s"} to your resume. Check the wording before you export.`
            : "Nothing new to add: your resume already shows these.",
          bad: !n,
        });
      })
      .catch((e: ApiError) => {
        if (e.code === "login_required") markSignedOut();
        setMessage({ text: e.message, bad: true });
      })
      .finally(() => setBusy(false));
  };

  // run() needs the latest state when it continues after sign-in.
  const runRef = useRef(run);
  runRef.current = run;

  if (!auth.loaded) return null;

  return (
    <section
      ref={panelRef}
      className={`flex flex-col gap-3 rounded-md border bg-white p-6 pt-4 shadow ${
        fromChecker ? "border-blue-400 ring-4 ring-blue-100" : "border-blue-100"
      }`}
    >
      {fromChecker && !result && !undo && (
        <p className="rounded-md bg-blue-50 px-3 py-2 text-sm text-blue-900" role="status">
          Your resume and the job description from the ATS check are loaded. Next: click{" "}
          <b>Tailor my resume</b>.
        </p>
      )}
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-lg font-semibold text-gray-900">Tailor to a job with AI</h2>
        {user && <span className="text-xs text-gray-500">Signed in as {user.email}</span>}
      </div>
      {auth.purchase && (
        <div className="rounded-md border border-green-200 bg-green-50 p-3 text-sm text-gray-900" role="status">
          <p className="font-semibold">Payment received. Thank you!</p>
          {auth.purchase.restoreUrl ? (
            <>
              <p className="mt-1">
                Your one-resume pass is active in this browser. To use it on another device,
                open this link there (keep it private):
              </p>
              <input
                readOnly
                className="mt-1 block w-full rounded border border-gray-300 bg-white px-2 py-1 text-xs"
                value={auth.purchase.restoreUrl}
                onFocus={(e) => e.target.select()}
              />
            </>
          ) : (
            <p className="mt-1">Your plan is active on this account. AI tailoring and downloads are unlocked.</p>
          )}
          <button type="button" className="mt-2 text-xs underline" onClick={clearPurchase}>
            Dismiss
          </button>
        </div>
      )}
      <p className="text-sm text-gray-600">
        Paste the job description. AI rewrites your summary and bullet points in
        the job&apos;s language using only facts already in your resume. Then
        you tick any job requirements you have done but left out, and we add
        those too. You approve every change.
      </p>
      <label className="text-base font-medium text-gray-700">
        Job description
        <textarea
          className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-sm font-normal text-gray-900 shadow-sm outline-none"
          rows={5}
          value={jd}
          placeholder="Paste responsibilities, requirements and nice-to-haves"
          onChange={(e) => changeJd(e.target.value)}
        />
      </label>

      {!auth.aiReady ? (
        <p className="text-sm text-gray-500">AI tailoring is coming soon.</p>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            className="btn-primary"
            onClick={run}
            disabled={busy}
          >
            {busy ? "Tailoring…" : "Tailor my resume"}
          </button>
          <span className="text-sm text-gray-500">{runNote(access, auth.freeRuns)}</span>
          {(access.kind === "free" || access.kind === "pass" || access.kind === "none") && (
            <a href="/pricing" className="text-sm font-medium text-blue-700 underline">
              Plans
            </a>
          )}
        </div>
      )}

      {message && (
        <p className={`text-sm ${message.bad ? "text-red-600" : "text-gray-700"}`} role="status">
          {message.text}{" "}
          {message.upgrade && (
            <a href="/pricing" className="font-semibold text-blue-700 underline">
              See plans
            </a>
          )}{" "}
          {undo && (
            <button type="button" className="underline" onClick={revert}>
              Undo
            </button>
          )}
        </p>
      )}

      {added.length > 0 && (
        <ul className="flex flex-col gap-1 rounded-md border border-green-200 bg-green-50 p-3 text-sm text-gray-900">
          {added.map((line, i) => (
            <li key={i}>+ {line}</li>
          ))}
        </ul>
      )}

      {undo && !reviewing && (
        <div className="flex flex-col gap-3 rounded-md border border-blue-200 bg-blue-50 p-4">
          <div>
            <p className="text-sm font-semibold text-gray-900">
              {missing.length
                ? "Next: add anything else you have done, or check and download"
                : "Next: check your resume and download it"}
            </p>
            <p className="mt-1 text-xs text-gray-700">
              Read the new lines in the preview. To change a word, edit it in the form
              below; the preview updates as you type.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <button type="button" className="btn-primary" onClick={downloadResume}>
              Download PDF
            </button>
            <button type="button" className="btn-secondary" onClick={downloadWordFile}>
              Download Word
            </button>
            <button type="button" className="btn-secondary" onClick={showPreview}>
              Check the preview
            </button>
            {compare.original && (
              <button
                type="button"
                className="btn-secondary"
                aria-pressed={compare.showing}
                onClick={() => {
                  showOriginal(!compare.showing);
                  showPreview();
                }}
              >
                {compare.showing ? "Back to new version" : "Compare with before"}
              </button>
            )}
          </div>
        </div>
      )}

      {result && reviewing && (
        <div className="flex flex-col gap-3">
          <p className="text-sm font-medium text-gray-800">
            Suggested changes: untick any you don&apos;t want.
          </p>
          <ul className="flex flex-col gap-3">
            {result.edits.map((e, i) => (
              <EditItem
                key={i}
                edit={e}
                resume={resume}
                checked={picked[i] ?? false}
                onToggle={() => setPicked((p) => p.map((v, j) => (j === i ? !v : v)))}
              />
            ))}
            {result.skills.length > 0 && (
              <li className="rounded-md border border-gray-200 p-3">
                <label className="flex gap-3">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={pickSkills}
                    onChange={() => setPickSkills((v) => !v)}
                  />
                  <span className="flex flex-col gap-1 text-sm">
                    <span className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                      Skills, regrouped for this job
                    </span>
                    {result.skills.map((s, i) => (
                      <span key={i} className="text-gray-900">
                        {s}
                      </span>
                    ))}
                    <span className="text-xs text-blue-700">
                      The same skills you listed, grouped and ordered for this job. Nothing added.
                    </span>
                  </span>
                </label>
              </li>
            )}
          </ul>
          {result.remove.length > 0 && (
            <>
              <p className="mt-2 text-sm font-medium text-gray-800">
                Suggested cuts: these add little for this job. Untick anything you want to keep.
              </p>
              <ul className="flex flex-col gap-3">
                {result.remove.map((c, i) => (
                  <li key={`cut-${i}`} className="rounded-md border border-red-100 bg-red-50/40 p-3">
                    <label className="flex gap-3">
                      <input
                        type="checkbox"
                        className="mt-1"
                        checked={pickedCuts[i] ?? false}
                        onChange={() =>
                          setPickedCuts((p) => p.map((v, j) => (j === i ? !v : v)))
                        }
                      />
                      <span className="flex flex-col gap-1 text-sm">
                        <span className="text-xs font-semibold uppercase tracking-wide text-red-700">
                          {c.bullet < 0
                            ? `Remove whole ${c.target === "projects" ? "project" : "entry"}`
                            : `Remove bullet · ${
                                c.target === "custom"
                                  ? "Extra section"
                                  : placeLabel(resume, c.target, c.entry)
                              }`}
                        </span>
                        <span className="text-gray-500 line-through">{c.before}</span>
                        {c.why && <span className="text-xs text-red-700">{c.why}</span>}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </>
          )}
          <div className="flex gap-3">
            <button type="button" className="btn-primary" onClick={apply}>
              Apply selected
            </button>
            <button type="button" className="btn-secondary" onClick={() => setResult(null)}>
              Discard
            </button>
          </div>
        </div>
      )}

      {missing.length > 0 && !reviewing && (
        <div className="flex flex-col gap-3 rounded-md bg-amber-50 p-4">
          <div>
            <p className="text-sm font-semibold text-amber-900">
              This job also asks for {missing.length === 1 ? "this" : "these"}. Have you done any of
              {missing.length === 1 ? " it" : " them"}?
            </p>
            <p className="mt-1 text-xs text-amber-800">
              Tick only what is true for you and add a short note on what you did. We polish
              it into a bullet and add it to your resume. Anything you leave unticked stays out.
            </p>
          </div>
          <ul className="flex flex-col gap-2">
            {missing.map((m) => {
              const h = have[m.keyword] || { on: false, detail: "" };
              const set = (patch: Partial<typeof h>) =>
                setHave((all) => ({ ...all, [m.keyword]: { ...h, ...patch } }));
              return (
                <li
                  key={m.keyword}
                  className={`rounded-md border p-3 ${h.on ? "border-blue-300 bg-white" : "border-amber-200 bg-amber-50"}`}
                >
                  <label className="flex gap-3">
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={h.on}
                      onChange={() => set({ on: !h.on })}
                    />
                    <span className="flex flex-col gap-0.5 text-sm">
                      <span className="font-semibold text-gray-900">{m.keyword}</span>
                      <span className="text-gray-700">{m.ask || `Have you done ${m.keyword}?`}</span>
                      {m.note && <span className="text-xs text-gray-500">e.g. {m.note}</span>}
                    </span>
                  </label>
                  {h.on && (
                    <div className="mt-2 pl-7">
                      <input
                        type="text"
                        className="block w-full rounded-md border border-gray-300 px-3 py-1.5 text-sm text-gray-900 outline-none focus:border-blue-400"
                        placeholder="Optional: what did you do? e.g. reported 3 near-misses during my internship"
                        maxLength={300}
                        value={h.detail}
                        onChange={(e) => set({ detail: e.target.value })}
                      />
                      <p className="mt-1 text-xs text-gray-500">
                        Goes into: {placeLabel(resume, m.target, m.entry)}
                      </p>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                className="btn-primary"
                onClick={runAdd}
                disabled={busy || !ticked.length || access.kind === "none"}
              >
                {busy ? "Adding…" : ticked.length ? `Add ${ticked.length} to my resume` : "Add to my resume"}
              </button>
              <button
                type="button"
                className="text-sm text-amber-900 underline"
                onClick={() => {
                  setMissing([]);
                  setHave({});
                }}
              >
                {missing.length === 1 ? "I haven't done this, skip" : "None of these apply, skip"}
              </button>
          </div>
        </div>
      )}
    </section>
  );
};
