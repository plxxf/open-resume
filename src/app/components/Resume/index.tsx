"use client";
import { useEffect, useState, useMemo } from "react";
import { ResumeIframeCSR } from "components/Resume/ResumeIFrame";
import { ResumePDF } from "components/Resume/ResumePDF";
import {
  ResumeControlBarCSR,
  ResumeControlBarBorder,
} from "components/Resume/ResumeControlBar";
import { FlexboxSpacer } from "components/FlexboxSpacer";
import { useAppSelector } from "lib/redux/hooks";
import { selectResume } from "lib/redux/resumeSlice";
import { selectSettings } from "lib/redux/settingsSlice";
import { DEBUG_RESUME_PDF_FLAG } from "lib/constants";
import {
  useRegisterReactPDFFont,
  useRegisterReactPDFHyphenationCallback,
} from "components/fonts/hooks";
import { NonEnglishFontsCSSLazyLoader } from "components/fonts/NonEnglishFontsCSSLoader";
import { showOriginal, useCompare } from "components/Tailor/compare";

/** Before/after switch, shown once AI has changed the resume. */
const CompareSwitch = ({ showing }: { showing: boolean }) => (
  <div className="absolute left-1/2 top-3 z-10 flex -translate-x-1/2 items-center gap-2">
    <div
      className="flex rounded-full border border-gray-300 bg-white p-1 text-sm shadow-md"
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
          className={`rounded-full px-4 py-1 font-medium ${
            showing === value ? "bg-blue-600 text-white" : "text-gray-600 hover:text-gray-900"
          }`}
        >
          {label}
        </button>
      ))}
    </div>
    {showing && (
      <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-medium text-amber-900 shadow">
        Viewing your resume before AI changes
      </span>
    )}
  </div>
);

export const Resume = () => {
  const [scale, setScale] = useState(0.8);
  const resume = useAppSelector(selectResume);
  const settings = useAppSelector(selectSettings);
  const compare = useCompare();
  // The preview can show the resume before AI changes; downloads never do.
  const shown = compare.showing && compare.original ? compare.original : resume;
  // Editing while viewing "Before" switches back, so the preview matches the form.
  useEffect(() => {
    showOriginal(false);
  }, [resume]);
  const document = useMemo(
    () => <ResumePDF resume={resume} settings={settings} isPDF={true} />,
    [resume, settings]
  );

  useRegisterReactPDFFont();
  useRegisterReactPDFHyphenationCallback(settings.fontFamily);

  return (
    <>
      <NonEnglishFontsCSSLazyLoader />
      <div className="relative flex justify-center md:justify-start">
        <FlexboxSpacer maxWidth={50} className="hidden md:block" />
        <div className="relative">
          {compare.original && <CompareSwitch showing={compare.showing} />}
          <section
            id="resume-preview"
            className="h-[calc(100vh-var(--top-nav-bar-height)-var(--resume-control-bar-height))] overflow-y-auto overflow-x-hidden md:p-[var(--resume-padding)]">
            <ResumeIframeCSR
              documentSize={settings.documentSize}
              scale={scale}
              enablePDFViewer={DEBUG_RESUME_PDF_FLAG}
            >
              <ResumePDF
                resume={shown}
                settings={settings}
                isPDF={DEBUG_RESUME_PDF_FLAG}
              />
            </ResumeIframeCSR>
          </section>
          <ResumeControlBarCSR
            scale={scale}
            setScale={setScale}
            documentSize={settings.documentSize}
            document={document}
            fileName={resume.profile.name + " - Resume"}
          />
        </div>
        <ResumeControlBarBorder />
      </div>
    </>
  );
};
