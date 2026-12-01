"use client";
import { useMemo } from "react";
import type { Resume } from "lib/redux/types";
import { extractKeywords, jdLongEnough, resumeText, scoreAgainst } from "lib/ats-score";

const Bar = ({ pct, tone }: { pct: number; tone: "old" | "new" | "next" }) => (
  <div className="h-2 flex-1 overflow-hidden rounded-full bg-gray-100">
    <div
      className={`h-full rounded-full transition-[width] duration-700 ${
        tone === "old" ? "bg-gray-400" : tone === "next" ? "bg-blue-300" : "bg-gradient-to-r from-blue-600 to-teal-500"
      }`}
      style={{ width: `${pct}%` }}
    />
  </div>
);

const Row = ({ label, pct, tone }: { label: string; pct: number; tone: "old" | "new" | "next" }) => (
  <div className="flex items-center gap-3 text-sm">
    <span className="w-20 shrink-0 text-gray-600">{label}</span>
    <Bar pct={pct} tone={tone} />
    <span className={`w-12 shrink-0 text-right font-semibold ${tone === "old" ? "text-gray-500" : "text-gray-900"}`}>
      {pct}%
    </span>
  </div>
);

/**
 * Re-runs the airesume ATS keyword check on the resume as it is now, and
 * compares it with the resume before AI changes and, while reviewing, with
 * the suggestions that are ticked.
 */
export const AtsScore = ({
  jd,
  resume,
  original,
  projected,
}: {
  jd: string;
  resume: Resume;
  original: Resume | null;
  projected: Resume | null;
}) => {
  const keywords = useMemo(() => (jdLongEnough(jd) ? extractKeywords(jd) : []), [jd]);
  const now = useMemo(() => scoreAgainst(keywords, resumeText(resume)), [keywords, resume]);
  const before = useMemo(
    () => (original ? scoreAgainst(keywords, resumeText(original)) : null),
    [keywords, original]
  );
  const next = useMemo(
    () => (projected ? scoreAgainst(keywords, resumeText(projected)) : null),
    [keywords, projected]
  );
  if (!keywords.length) return null;

  const gain = before ? now.pct - before.pct : 0;
  const missing = now.miss.slice(0, 10);

  return (
    <div className="rounded-lg border border-gray-200 bg-gray-50 p-4" aria-live="polite">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-gray-900">ATS match for this job</h3>
        {before && gain !== 0 && (
          <span className={`text-sm font-semibold ${gain > 0 ? "text-teal-700" : "text-amber-700"}`}>
            {gain > 0 ? `+${gain}` : gain} points
          </span>
        )}
      </div>
      <div className="mt-3 flex flex-col gap-2">
        {before && <Row label="Before AI" pct={before.pct} tone="old" />}
        <Row label={before ? "Now" : "Your resume"} pct={now.pct} tone="new" />
        {next && next.pct !== now.pct && <Row label="If applied" pct={next.pct} tone="next" />}
      </div>
      <p className="mt-2 text-xs text-gray-500">
        {now.hit.length} of {now.total} job keywords found. Must-have keywords count double. Same
        check as the airesume.blog ATS checker; it updates as you edit.
      </p>
      {missing.length > 0 && (
        <div className="mt-3">
          <p className="text-xs font-medium text-gray-700">Still missing</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {missing.map((k) => (
              <span
                key={k.key}
                className="rounded-md border border-dashed border-gray-400 px-2 py-0.5 text-xs text-gray-600"
              >
                {k.label}
                {k.tier === "nice" && <span className="ml-1 text-gray-400">nice-to-have</span>}
              </span>
            ))}
          </div>
          {before ? (
            <p className="mt-3 rounded-md border border-amber-200 bg-amber-50 p-2.5 text-xs leading-relaxed text-amber-900">
              <b className="block text-sm">Why the score may not reach 100</b>
              airesume never invents experience. If this job asks for skills or tools you have not
              used, those keywords stay missing, so the score has a ceiling for this role. That is
              the honest result. If you have done one of these, tick it in &quot;Have you done any
              of these?&quot; or add it in the form below.
            </p>
          ) : (
            <p className="mt-2 text-xs text-gray-500">
              AI never adds a skill you have not confirmed, so the score stops where your real
              experience ends.
            </p>
          )}
        </div>
      )}
    </div>
  );
};
