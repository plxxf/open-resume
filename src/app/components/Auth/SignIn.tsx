"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  closeSignIn,
  logout,
  openSignIn,
  renderGoogleButton,
  useAuth,
} from "components/Auth/auth";

/** The Google button, drawn when this element mounts. */
export const GoogleButton = ({ width = 280 }: { width?: number }) => {
  const ref = useRef<HTMLDivElement>(null);
  const { googleClientId } = useAuth();
  useEffect(() => {
    if (ref.current && googleClientId) renderGoogleButton(ref.current, width);
  }, [googleClientId, width]);
  return <div ref={ref} className="min-h-[44px]" />;
};

/** Modal sign-in, opened from the top bar or when a signed-out user tries AI. */
export const SignInDialog = () => {
  const { dialog, error, freePerDay, user } = useAuth();
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!dialog.open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && closeSignIn();
    window.addEventListener("keydown", onKey);
    panel.current?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [dialog.open]);

  if (!dialog.open || user || typeof document === "undefined") return null;
  // Render on <body>: the sticky top bar uses backdrop-filter, which would
  // otherwise trap this fixed overlay inside the bar.
  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-slate-900/40 p-4"
      onMouseDown={(e) => e.target === e.currentTarget && closeSignIn()}
    >
      <div
        ref={panel}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="signin-title"
        className="relative my-auto w-full max-w-sm rounded-2xl bg-white p-7 shadow-2xl outline-none"
      >
        <button
          type="button"
          aria-label="Close"
          className="absolute right-4 top-3 text-2xl leading-none text-gray-400 hover:text-gray-700"
          onClick={closeSignIn}
        >
          ×
        </button>
        <h2 id="signin-title" className="text-xl font-semibold text-gray-900">
          Sign in to airesume
        </h2>
        <p className="mt-1 text-sm text-gray-600">
          {dialog.reason || "Tailor your resume to any job with AI."}
        </p>
        <ul className="mt-4 flex flex-col gap-2 text-sm text-gray-700">
          <li>✓ AI rewrites your resume for the job you paste</li>
          <li>✓ Adds the requirements you have done but left out</li>
          {freePerDay > 0 && <li>✓ {freePerDay} free runs every day</li>}
        </ul>
        <div className="mt-5 flex justify-center">
          <GoogleButton width={300} />
        </div>
        {error && (
          <p className="mt-3 text-center text-sm text-red-600" role="alert">
            {error}
          </p>
        )}
        <p className="mt-4 text-center text-xs text-gray-500">
          We only use your name and email to sign you in. Your resume stays in this browser.
        </p>
      </div>
    </div>,
    document.body
  );
};

/** Top-bar entry: a clear Sign in button, or the account menu once signed in. */
export const NavAccount = () => {
  const { loaded, aiReady, user, left, perDay } = useAuth();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  // Links from airesume.blog add ?signin=1 to open the sign-in dialog here.
  useEffect(() => {
    if (!loaded) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get("signin") !== "1") return;
    url.searchParams.delete("signin");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    if (aiReady && !user) openSignIn();
  }, [loaded, aiReady, user]);

  if (!loaded || !aiReady) return null;

  if (!user)
    return (
      <button type="button" className="nav-signin" onClick={() => openSignIn()}>
        Sign in
      </button>
    );

  const initial = (user.name || user.email).trim().charAt(0).toUpperCase();
  return (
    <div className="nav-account" ref={box}>
      <button
        type="button"
        className="nav-avatar"
        aria-label="Account"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {user.picture ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={user.picture} alt="" referrerPolicy="no-referrer" />
        ) : (
          <span>{initial}</span>
        )}
      </button>
      {open && (
        <div className="nav-menu" role="menu">
          <p className="nav-menu-name">{user.name || "Signed in"}</p>
          <p className="nav-menu-email">{user.email}</p>
          {left !== null && perDay !== null && perDay < 1000 && (
            <p className="nav-menu-runs">
              {left} of {perDay} AI runs left today
            </p>
          )}
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              logout();
            }}
          >
            Sign out
          </button>
        </div>
      )}
    </div>
  );
};
