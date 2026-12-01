import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "ATS Resume Readability Test",
  description:
    "See your resume the way an applicant tracking system reads it. Upload a PDF and check which fields are extracted: name, contact, education, experience and skills. Free, runs in your browser.",
};

export default function ResumeParserLayout({ children }: { children: React.ReactNode }) {
  return children;
}
