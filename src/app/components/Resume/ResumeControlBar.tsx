"use client";
import type { JSX } from "react";
import { useEffect, useState } from "react";
import { useSetDefaultScale } from "components/Resume/hooks";
import {
  MagnifyingGlassIcon,
  ArrowDownTrayIcon,
} from "@heroicons/react/24/outline";
import { usePDF } from "@react-pdf/renderer";
import dynamic from "next/dynamic";
import { showOriginal, useCompare } from "components/Tailor/compare";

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
    if (pageCount) window.document.documentElement.dataset.resumePages = String(pageCount);
  }, [pageCount]);

  return (
    <div className="sticky bottom-0 left-0 right-0 flex h-[var(--resume-control-bar-height)] items-center justify-center px-[var(--resume-padding)] text-gray-600 lg:justify-between">
      <div className="flex items-center gap-2">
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
      <div className="flex items-center">
      <CompareSwitch />
      {pageCount !== null && (
        <span className="ml-2 whitespace-nowrap text-sm text-gray-500">
          {pageCount} {pageCount === 1 ? "page" : "pages"}
        </span>
      )}
      <a
        id="resume-download"
        className="ml-1 flex items-center gap-1 rounded-md border border-gray-300 px-3 py-0.5 hover:bg-gray-100 lg:ml-8"
        href={instance.url!}
        download={fileName}
      >
        <ArrowDownTrayIcon className="h-4 w-4" />
        <span className="whitespace-nowrap">Download Resume</span>
      </a>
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
