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
import { useAuth } from "components/Auth/auth";

/** Diagonal "airesume preview" marks over the preview of a locked resume. */
const Watermark = () => (
  <div
    aria-hidden="true"
    className="pointer-events-none absolute inset-0 z-10 overflow-hidden"
    style={{
      backgroundImage:
        "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='320' height='220'><text x='20' y='140' transform='rotate(-28 160 110)' font-family='Arial' font-size='26' font-weight='700' fill='rgba(37,99,235,0.16)'>airesume preview</text></svg>\")",
      backgroundRepeat: "repeat",
    }}
  />
);

/** Thin one-line notice on top of the preview while it shows the old version. */
const BeforeBanner = () => (
  <div className="pointer-events-none absolute left-0 right-0 top-0 z-10 flex justify-center px-4 pt-2">
    <p className="flex items-center gap-2 whitespace-nowrap rounded-full bg-amber-100 px-3 py-1 text-xs font-medium text-amber-900 shadow-sm">
      Before AI changes
      <button
        type="button"
        className="pointer-events-auto underline"
        onClick={() => showOriginal(false)}
      >
        Show new version
      </button>
    </p>
  </div>
);

export const Resume = () => {
  const [scale, setScale] = useState(0.8);
  const resume = useAppSelector(selectResume);
  const settings = useAppSelector(selectSettings);
  const compare = useCompare();
  const { aiEdited, access } = useAuth();
  const locked = aiEdited && !access.canExport;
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
          {compare.showing && compare.original && <BeforeBanner />}
          {locked && <Watermark />}
          {locked && (
            <a
              href="/pricing"
              className="absolute bottom-[calc(var(--resume-control-bar-height)+12px)] left-1/2 z-20 -translate-x-1/2 whitespace-nowrap rounded-full bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white shadow-lg hover:bg-blue-700"
            >
              Preview only · Unlock download
            </a>
          )}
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
