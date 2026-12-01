"use client";
import { useState, useEffect } from "react";
import { readPdf } from "lib/parse-resume-from-pdf/read-pdf";
import type { TextItems } from "lib/parse-resume-from-pdf/types";
import { groupTextItemsIntoLines } from "lib/parse-resume-from-pdf/group-text-items-into-lines";
import { groupLinesIntoSections } from "lib/parse-resume-from-pdf/group-lines-into-sections";
import { extractResumeFromSections } from "lib/parse-resume-from-pdf/extract-resume-from-sections";
import { ResumeDropzone } from "components/ResumeDropzone";
import { cx } from "lib/cx";
import { ResumeTable } from "resume-parser/ResumeTable";
import { ResumeParserAlgorithmArticle } from "resume-parser/ResumeParserAlgorithmArticle";
import { scoreReadability, type Readability } from "resume-parser/score";

const MAIN_SITE = "https://airesume.blog";

const SAMPLES = [
  {
    fileUrl: "/resume-example/sample-single-column.pdf",
    name: "Single-column sample",
    note: "Plain headings, one column",
  },
  {
    fileUrl: "/resume-example/sample-two-column.pdf",
    name: "Two-column sample",
    note: "Sidebar and creative headings",
  },
];

const GRADE_COLOR: Record<Readability["grade"], string> = {
  Excellent: "#0f766e",
  Good: "#2563eb",
  "Needs work": "#b45309",
  "Hard to read": "#b91c1c",
};

const ScoreRing = ({ score, color }: { score: number; color: string }) => {
  const r = 52;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 128 128" className="h-32 w-32 flex-none" aria-hidden="true">
      <circle cx="64" cy="64" r={r} fill="none" stroke="#e2e8f0" strokeWidth="12" />
      <circle
        cx="64"
        cy="64"
        r={r}
        fill="none"
        stroke={color}
        strokeWidth="12"
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - score / 100)}
        transform="rotate(-90 64 64)"
        style={{ transition: "stroke-dashoffset .9s cubic-bezier(.3,.7,.2,1)" }}
      />
      <text x="64" y="70" textAnchor="middle" fontSize="30" fontWeight="700" fill="#0f172a">
        {score}
      </text>
      <text x="64" y="90" textAnchor="middle" fontSize="11" fill="#64748b">
        out of 100
      </text>
    </svg>
  );
};

const Mark = ({ ok }: { ok: boolean }) => (
  <span
    aria-hidden="true"
    className={cx(
      "mt-0.5 grid h-5 w-5 flex-none place-items-center rounded-full text-xs font-bold text-white",
      ok ? "bg-teal-500" : "bg-amber-500"
    )}
  >
    {ok ? "✓" : "!"}
  </span>
);

export default function ResumeParser() {
  const [fileUrl, setFileUrl] = useState(SAMPLES[0].fileUrl);
  const [textItems, setTextItems] = useState<TextItems>([]);
  const [loading, setLoading] = useState(true);
  const [readError, setReadError] = useState("");
  const lines = groupTextItemsIntoLines(textItems || []);
  const sections = groupLinesIntoSections(lines);
  const resume = extractResumeFromSections(sections);
  const result = scoreReadability(resume, sections);
  const sample = SAMPLES.find((s) => s.fileUrl === fileUrl);
  const empty = !loading && textItems.length === 0;

  useEffect(() => {
    let live = true;
    setLoading(true);
    setReadError("");
    readPdf(fileUrl)
      .then((items) => {
        if (!live) return;
        setTextItems(items);
        if (!items.length) setReadError("No text layer found. This PDF is probably a scanned image, which most ATS cannot read at all.");
      })
      .catch(() => {
        if (!live) return;
        setTextItems([]);
        setReadError("This PDF could not be opened. It may be password-protected or damaged.");
      })
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [fileUrl]);

  const missing = result.groups.flatMap((g) => g.checks).filter((x) => !x.found);
  const color = GRADE_COLOR[result.grade];

  return (
    <main className="w-full bg-slate-50 text-slate-900">
      {/* Hero */}
      <section className="mx-auto max-w-6xl px-5 pb-6 pt-10 md:px-8 md:pt-14">
        <p className="eyebrow">ATS readability test</p>
        <h1 className="mt-2 max-w-3xl text-3xl font-semibold leading-tight tracking-tight md:text-5xl">
          See your resume the way an ATS reads it
        </h1>
        <p className="mt-4 max-w-2xl text-base leading-relaxed text-slate-600 md:text-lg">
          Applicant tracking systems do not look at your design. They pull plain text out of your
          PDF and try to sort it into fields. This test runs the same kind of extraction and shows
          what comes out.
        </p>
        <ul className="mt-5 flex flex-wrap gap-2 text-sm text-slate-700">
          {["Runs in your browser, nothing uploaded", "Field-by-field results", "Free, no sign-in"].map((t) => (
            <li key={t} className="rounded-full border border-slate-200 bg-white px-3 py-1">
              {t}
            </li>
          ))}
        </ul>
      </section>

      <div className="mx-auto grid max-w-6xl gap-8 px-5 pb-20 md:px-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        {/* Left: the PDF */}
        <aside className="lg:sticky lg:top-[calc(var(--top-nav-bar-height)+1.5rem)] lg:self-start">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Your PDF</h2>
              {!sample && (
                <button
                  type="button"
                  className="text-sm font-medium text-primary underline underline-offset-2"
                  onClick={() => setFileUrl(SAMPLES[0].fileUrl)}
                >
                  Back to samples
                </button>
              )}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Sample resumes">
              {SAMPLES.map((s) => (
                <button
                  key={s.fileUrl}
                  type="button"
                  role="radio"
                  aria-checked={s.fileUrl === fileUrl}
                  onClick={() => setFileUrl(s.fileUrl)}
                  className={cx(
                    "rounded-xl border px-3 py-2 text-left transition",
                    s.fileUrl === fileUrl
                      ? "border-primary bg-blue-50"
                      : "border-slate-200 hover:border-slate-300 hover:bg-slate-50"
                  )}
                >
                  <span className="block text-sm font-semibold">{s.name}</span>
                  <span className="block text-xs text-slate-500">{s.note}</span>
                </button>
              ))}
            </div>
            <div className="mt-3 h-[420px] overflow-hidden rounded-xl border border-slate-200 bg-slate-100 md:h-[560px]">
              <iframe src={`${fileUrl}#navpanes=0&view=FitH`} className="h-full w-full" title="Resume PDF preview" />
            </div>
            <div className="mt-4">
              <p className="mb-2 text-sm font-semibold">Test your own resume</p>
              <ResumeDropzone
                onFileUrlChange={(url) => setFileUrl(url || SAMPLES[0].fileUrl)}
                playgroundView={true}
              />
            </div>
          </div>
        </aside>

        {/* Right: results */}
        <section className="min-w-0 space-y-6" aria-live="polite">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <p className="text-sm font-semibold uppercase tracking-wide text-slate-500">
              {sample ? `Result for the ${sample.name.toLowerCase()}` : "Result for your resume"}
            </p>
            {loading ? (
              <p className="mt-6 animate-pulse text-slate-500">Reading the text layer…</p>
            ) : (
              <div className="mt-4 flex flex-col items-start gap-5 sm:flex-row sm:items-center">
                <ScoreRing score={empty ? 0 : result.score} color={color} />
                <div>
                  <p className="text-2xl font-semibold" style={{ color }}>
                    {empty ? "No text found" : result.grade}
                  </p>
                  <p className="mt-1 text-slate-600">
                    {empty
                      ? readError
                      : `The parser found ${result.found} of ${result.total} key fields. ${
                          result.score >= 90
                            ? "An ATS should read this resume without trouble."
                            : result.score >= 70
                            ? "Most of it reads well. Fix the gaps below."
                            : "Important details are lost when software reads this file."
                        }`}
                  </p>
                  {!empty && result.sections.length > 0 && (
                    <p className="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                      Sections detected:
                      {result.sections.map((s) => (
                        <span key={s} className="rounded-md bg-slate-100 px-2 py-0.5 font-medium uppercase text-slate-700">
                          {s}
                        </span>
                      ))}
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>

          {!loading && !empty && (
            <div className="grid gap-4 sm:grid-cols-2">
              {result.groups.map((g) => (
                <div key={g.title} className="rounded-2xl border border-slate-200 bg-white p-5">
                  <h3 className="font-semibold">{g.title}</h3>
                  <ul className="mt-3 space-y-2.5">
                    {g.checks.map((x) => (
                      <li key={x.label} className="flex gap-2.5 text-sm">
                        <Mark ok={x.found} />
                        <span className="min-w-0">
                          <span className="font-medium">{x.label}</span>
                          <span className={cx("block truncate", x.found ? "text-slate-500" : "text-amber-700")}>
                            {x.found ? x.value : "Not found"}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}

          {!loading && !empty && missing.length > 0 && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5">
              <h3 className="font-semibold text-amber-900">How to fix what was missed</h3>
              <ul className="mt-3 space-y-2 text-sm text-amber-900">
                {missing.map((x) => (
                  <li key={x.label}>
                    <b>{x.label}:</b> {x.tip}
                  </li>
                ))}
                {result.score < 70 && (
                  <li>
                    <b>Layout:</b> sidebars, tables and text boxes often break the reading order. A
                    single-column layout with standard headings is the safest choice.
                  </li>
                )}
              </ul>
            </div>
          )}

          <div className="rounded-2xl bg-slate-900 p-6 text-white">
            <h3 className="text-lg font-semibold">Next: make it fit the job</h3>
            <p className="mt-1 text-sm text-slate-300">
              Rebuild it in an ATS-friendly template, or check it against a job description.
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              <a href="/" className="rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-slate-900 hover:bg-slate-100">
                Import into the editor →
              </a>
              <a
                href={MAIN_SITE}
                className="rounded-full border border-slate-600 px-5 py-2.5 text-sm font-semibold text-white hover:border-slate-400"
              >
                Check against a job ad
              </a>
            </div>
          </div>

          <details className="group rounded-2xl border border-slate-200 bg-white p-5">
            <summary className="cursor-pointer list-none font-semibold">
              Everything the parser extracted
              <span className="ml-2 text-sm font-normal text-slate-500 group-open:hidden">(show)</span>
            </summary>
            <div className="mt-3 overflow-x-auto">
              <ResumeTable resume={resume} />
            </div>
          </details>

          <details className="group rounded-2xl border border-slate-200 bg-white p-5">
            <summary className="cursor-pointer list-none font-semibold">
              How the parser works
              <span className="ml-2 text-sm font-normal text-slate-500 group-open:hidden">(technical, show)</span>
            </summary>
            <ResumeParserAlgorithmArticle textItems={textItems} lines={lines} sections={sections} />
          </details>

          <p className="text-xs leading-relaxed text-slate-500">
            This test shows how well text can be extracted from your PDF. Real applicant tracking
            systems each use their own parser, so results can differ; no tool can promise how
            every system behaves. The parser is based on the open-source OpenResume project
            (AGPL-3.0).
          </p>
        </section>
      </div>
    </main>
  );
}
