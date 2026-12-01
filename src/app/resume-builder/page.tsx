"use client";
import { Provider } from "react-redux";
import { store } from "lib/redux/store";
import { ResumeForm } from "components/ResumeForm";
import { Resume } from "components/Resume";
import { useEffect, useState } from "react";

/** Phones: the preview is below a long form, so offer a shortcut to it while it is out of view. */
const JumpToPreview = () => {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const target = document.getElementById("preview-and-download");
    if (!target) return;
    const check = () => setShow(target.getBoundingClientRect().top > window.innerHeight * 0.6);
    check();
    window.addEventListener("scroll", check, { passive: true });
    window.addEventListener("resize", check);
    return () => {
      window.removeEventListener("scroll", check);
      window.removeEventListener("resize", check);
    };
  }, []);
  if (!show) return null;
  return (
    <a
      href="#preview-and-download"
      className="fixed bottom-4 right-4 z-30 rounded-full bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-lg md:hidden"
    >
      Preview &amp; download ↓
    </a>
  );
};

export default function Create() {
  return (
    <Provider store={store}>
      <main className="relative h-full w-full overflow-hidden bg-gray-50">
        <div className="grid grid-cols-3 md:grid-cols-6">
          <div className="col-span-3">
            <ResumeForm />
          </div>
          <div className="col-span-3" id="preview-and-download">
            <Resume />
          </div>
        </div>
        <JumpToPreview />
      </main>
    </Provider>
  );
}
