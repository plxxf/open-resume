"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  buyPlan,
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
  const [stuck, setStuck] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!ref.current || !googleClientId) return;
    setStuck(false);
    renderGoogleButton(ref.current, width);
    // If Google's button has not appeared after a few seconds, offer a retry.
    const t = window.setTimeout(() => {
      if (ref.current && !ref.current.querySelector("iframe")) setStuck(true);
    }, 6000);
    return () => window.clearTimeout(t);
  }, [googleClientId, width, attempt]);
  return (
    <div className="flex flex-col items-center">
      <div ref={ref} className="min-h-[44px]" />
      {(!googleClientId || stuck) && (
        <p className="mt-2 text-center text-sm text-gray-600">
          {googleClientId ? "The Google button is slow to load. " : "Loading Google sign-in… "}
          {googleClientId && (
            <button type="button" className="font-semibold text-blue-700 underline" onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </button>
          )}
        </p>
      )}
    </div>
  );
};

/** Modal sign-in, opened from the top bar or when a signed-out user tries AI. */
export const SignInDialog = () => {
  const { dialog, error, freeRuns, user, paymentsReady } = useAuth();
  const [buying, setBuying] = useState(false);
  const [buyError, setBuyError] = useState("");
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
          {freeRuns > 0 && (
            <li>
              ✓ {freeRuns} free AI {freeRuns === 1 ? "run" : "runs"} to see the result
            </li>
          )}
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
        {paymentsReady && (
          <div className="mt-5 border-t border-gray-100 pt-4 text-center">
            <p className="text-sm text-gray-700">Rather not sign in?</p>
            <button
              type="button"
              className="mt-1 text-sm font-semibold text-blue-700 underline disabled:opacity-60"
              disabled={buying}
              onClick={() => {
                setBuying(true);
                setBuyError("");
                buyPlan("single").then((err) => {
                  setBuying(false);
                  if (err) setBuyError(err);
                });
              }}
            >
              {buying ? "Opening checkout…" : "Get 30 AI rewrites for $9.9, no sign-in"}
            </button>
            <p className="mt-1 text-xs text-gray-500">
              Pay with your email. <a className="underline" href="/pricing">See all plans</a>
            </p>
            {buyError && <p className="mt-1 text-xs text-red-600">{buyError}</p>}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};

const PLAN_NAMES: Record<string, string> = {
  sprint: "30-day sprint",
  lifetime: "Lifetime",
};
const dateText = (ms: number) =>
  new Date(ms).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
/** One line about the visitor's plan, for the account menu. */
export const planLabel = (a: ReturnType<typeof useAuth>["access"]) => {
  if (a.kind === "admin") return "Owner account: unlimited";
  if (a.kind === "plan" && a.plan === "lifetime") return "Lifetime plan";
  if (a.kind === "plan" && a.until) return `${PLAN_NAMES[a.plan || ""] || "Plan"} until ${dateText(a.until)}`;
  if (a.kind === "pass")
    return `30-resume pass: ${a.runsLeft} AI ${a.runsLeft === 1 ? "run" : "runs"} left${
      a.until ? `, valid until ${dateText(a.until)}` : ""
    }`;
  if (a.kind === "free")
    return `Free: ${a.runsLeft} AI ${a.runsLeft === 1 ? "run" : "runs"} left (downloads watermarked)`;
  return "";
};

/** Top-bar entry: a clear Sign in button, or the account menu once signed in. */
export const NavAccount = () => {
  const { loaded, aiReady, user, access } = useAuth();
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
          <p className="nav-menu-runs">{planLabel(access)}</p>
          {(access.kind === "free" || access.kind === "pass") && (
            <a href="/pricing" className="nav-menu-upgrade">
              See plans
            </a>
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
