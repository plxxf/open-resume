"use client";
import type { JSX } from "react";
import { useEffect, useRef, useState } from "react";
import { useSetDefaultScale } from "components/Resume/hooks";
import {
  MagnifyingGlassIcon,
  ArrowDownTrayIcon,
} from "@heroicons/react/24/outline";
import { usePDF } from "@react-pdf/renderer";
import dynamic from "next/dynamic";
import { showOriginal, useCompare } from "components/Tailor/compare";
import { useAppSelector } from "lib/redux/hooks";
import { selectResume } from "lib/redux/resumeSlice";
import { selectSettings } from "lib/redux/settingsSlice";
import { downloadWord } from "lib/export-word";
import { useAuth } from "components/Auth/auth";

/** Download button with a choice of PDF or Word. */
const DownloadMenu = ({ pdfUrl, fileName }: { pdfUrl: string | null; fileName: string }) => {
  const resume = useAppSelector(selectResume);
  const settings = useAppSelector(selectSettings);
  const { aiEdited, access } = useAuth();
  // A resume changed by AI needs an account or a pass to download;
  // free accounts get it with an airesume mark.
  const locked = aiEdited && !access.canExport;
  const marked = aiEdited && access.watermark && !locked;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.document.addEventListener("mousedown", onDown);
    window.document.addEventListener("keydown", onKey);
    return () => {
      window.document.removeEventListener("mousedown", onDown);
      window.document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const word = () => {
    setBusy(true);
    setError("");
    downloadWord(resume, settings, fileName, marked)
      .then(() => setOpen(false))
      .catch((e: Error) => setError(e.message || "The Word file could not be created."))
      .finally(() => setBusy(false));
  };

  return (
    <div className="relative ml-1 lg:ml-8" ref={box}>
      {/* Always present so other parts of the page can start a PDF download. */}
      <a
        id="resume-download"
        className="hidden"
        href={locked ? undefined : pdfUrl || undefined}
        download={fileName}
      >
        Download PDF
      </a>
      <button
        type="button"
        className="flex items-center gap-1 rounded-md border border-gray-300 px-3 py-0.5 hover:bg-gray-100"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <ArrowDownTrayIcon className="h-4 w-4" />
        <span className="whitespace-nowrap">Download Resume</span>
        <span aria-hidden="true" className="text-xs">▾</span>
      </button>
      {open && locked && (
        <div
          role="dialog"
          className="absolute bottom-full right-0 z-20 mb-2 w-72 rounded-lg border border-gray-200 bg-white p-4 text-sm shadow-lg"
        >
          <p className="font-semibold text-gray-900">Unlock your tailored resume</p>
          <p className="mt-1 text-gray-600">
            Sign in with Google to download it free (with a watermark), or get 30
            resumes for $9.9 with no watermark. Your edits stay here.
          </p>
          <a href="/pricing" className="btn-primary mt-3 inline-block">
            See plans
          </a>
        </div>
      )}
      {open && !locked && (
        <div
          role="menu"
          className="absolute bottom-full right-0 z-20 mb-2 w-60 rounded-lg border border-gray-200 bg-white p-1.5 text-sm shadow-lg"
        >
          <a
            role="menuitem"
            href={pdfUrl || undefined}
            download={fileName}
            onClick={() => setOpen(false)}
            className="flex flex-col rounded-md px-3 py-2 hover:bg-gray-100"
          >
            <span className="font-medium text-gray-900">PDF</span>
            <span className="text-xs text-gray-500">Recommended for applications: exact layout</span>
          </a>
          <button
            type="button"
            role="menuitem"
            onClick={word}
            disabled={busy}
            className="flex w-full flex-col rounded-md px-3 py-2 text-left hover:bg-gray-100 disabled:opacity-60"
          >
            <span className="font-medium text-gray-900">{busy ? "Preparing Word…" : "Word (.docx)"}</span>
            <span className="text-xs text-gray-500">Editable; layout may shift a little</span>
          </button>
          {marked && (
            <a href="/pricing" className="block px-3 pb-1 pt-1 text-xs text-blue-700 underline">
              Free version: files carry an airesume watermark. Remove it from $9.9
            </a>
          )}
          {error && <p className="px-3 pb-1 pt-1 text-xs text-red-600">{error}</p>}
        </div>
      )}
    </div>
  );
};

/** Compact Before / After switch, shown once AI has changed the resume. */
const CompareSwitch = () => {
  const { original, showing } = useCompare();
  if (!original) return null;
  return (
    <div
      className="mr-3 flex shrink-0 rounded-full border border-gray-300 bg-white p-0.5 text-xs"
      role="group"
      aria-label="Compare with the resume before AI changes"
    >
      {(
        [
          ["Before", true],
          ["After", false],
        ] as const
      ).map(([label, value]) => (
        <button
          key={label}
          type="button"
          aria-pressed={showing === value}
          onClick={() => showOriginal(value)}
          className={`rounded-full px-3 py-0.5 font-medium ${
            showing === value ? "bg-blue-600 text-white" : "text-gray-600 hover:text-gray-900"
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
};

const ResumeControlBar = ({
  scale,
  setScale,
  documentSize,
  document,
  fileName,
}: {
  scale: number;
  setScale: (scale: number) => void;
  documentSize: string;
  document: JSX.Element;
  fileName: string;
}) => {
  const { scaleOnResize, setScaleOnResize } = useSetDefaultScale({
    setScale,
    documentSize,
  });

  const [instance, update] = usePDF({ document });

  // Hook to update pdf when document changes
  useEffect(() => {
    update(document);
  }, [update, document]);

  // Page count of the actual PDF that will be downloaded.
  const [pageCount, setPageCount] = useState<number | null>(null);
  useEffect(() => {
    if (!instance.blob) return;
    let cancelled = false;
    instance.blob.text().then((text) => {
      if (!cancelled) setPageCount((text.match(/\/Type \/Page\b(?!s)/g) || []).length || null);
    });
    return () => {
      cancelled = true;
    };
  }, [instance.blob]);
  // Let the AI panel know how long the resume is now.
  useEffect(() => {
    // window.document: this component has a prop named "document".
    if (!pageCount) return;
    window.document.documentElement.dataset.resumePages = String(pageCount);
    window.dispatchEvent(new CustomEvent("airesume:pages", { detail: pageCount }));
  }, [pageCount]);

  return (
    <div className="sticky bottom-0 left-0 right-0 flex h-[var(--resume-control-bar-height)] items-center justify-between gap-2 bg-gray-50 px-3 text-gray-600 md:justify-center md:bg-transparent md:px-[var(--resume-padding)] lg:justify-between">
      <div className="hidden items-center gap-2 md:flex">
        <MagnifyingGlassIcon className="h-5 w-5" aria-hidden="true" />
        <input
          type="range"
          min={0.5}
          max={1.5}
          step={0.01}
          value={scale}
          onChange={(e) => {
            setScaleOnResize(false);
            setScale(Number(e.target.value));
          }}
        />
        <div className="w-10">{`${Math.round(scale * 100)}%`}</div>
        <label className="hidden items-center gap-1 lg:flex">
          <input
            type="checkbox"
            className="mt-0.5 h-4 w-4"
            checked={scaleOnResize}
            onChange={() => setScaleOnResize((prev) => !prev)}
          />
          <span className="select-none">Autoscale</span>
        </label>
      </div>
      <div className="flex w-full items-center justify-end md:w-auto">
      <CompareSwitch />
      {pageCount !== null && (
        <span className="ml-2 whitespace-nowrap text-sm text-gray-500">
          {pageCount} {pageCount === 1 ? "page" : "pages"}
        </span>
      )}
      <DownloadMenu pdfUrl={instance.url} fileName={fileName} />
      </div>
    </div>
  );
};

/**
 * Load ResumeControlBar client side since it uses usePDF, which is a web specific API
 */
export const ResumeControlBarCSR = dynamic(
  () => Promise.resolve(ResumeControlBar),
  {
    ssr: false,
  }
);

export const ResumeControlBarBorder = () => (
  <div className="absolute bottom-[var(--resume-control-bar-height)] w-full border-t-2 bg-gray-50" />
);
