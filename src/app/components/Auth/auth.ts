"use client";
import { useEffect, useSyncExternalStore } from "react";
import {
  AI_EDITED_EVENT,
  startCheckout,
  type PlanKey,
  NO_ACCESS,
  confirmCheckout,
  getConfig,
  getMe,
  readAiEdited,
  savePass,
  signIn,
  signOut,
  type Access,
  type ApiError,
  type TailorUser,
} from "components/Tailor/api";

// One sign-in state for the whole app: the top bar, the sign-in dialog and
// the AI panel all read and update it here.

declare global {
  interface Window {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    google?: any;
  }
}

export interface AuthState {
  /** False until /api/config and /api/me have answered. */
  loaded: boolean;
  aiReady: boolean;
  googleClientId: string;
  freeRuns: number;
  paymentsReady: boolean;
  user: TailorUser | null;
  /** What this visitor may do: run AI, export AI-tailored resumes. */
  access: Access;
  /** This browser's resume has been changed by AI. */
  aiEdited: boolean;
  /** Result of coming back from Stripe, shown once. */
  purchase: { plan: string; restoreUrl?: string } | null;
  /** Sign-in dialog: open, and why (shown as its subtitle). */
  dialog: { open: boolean; reason: string };
  error: string;
}

const INITIAL: AuthState = {
  loaded: false,
  aiReady: false,
  googleClientId: "",
  freeRuns: 0,
  paymentsReady: false,
  user: null,
  access: NO_ACCESS,
  aiEdited: false,
  purchase: null,
  dialog: { open: false, reason: "" },
  error: "",
};
let state: AuthState = INITIAL;
const listeners = new Set<() => void>();
const set = (patch: Partial<AuthState>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** What to do once the user has signed in from the dialog (e.g. run tailoring). */
let afterSignIn: (() => void) | null = null;

const applyMe = (me: { user: TailorUser | null; access: Access }) =>
  set({ user: me.user, access: me.access || NO_ACCESS });

/** Re-reads what this visitor may do (after a run, a purchase or sign-in). */
export const refreshAccess = () =>
  getMe()
    .then(applyMe)
    .catch(() => undefined);

/** Back from Stripe (or a restore link): ?checkout=cs_... */
const handleCheckoutReturn = async () => {
  const url = new URL(window.location.href);
  const id = url.searchParams.get("checkout");
  if (!id) return;
  url.searchParams.delete("checkout");
  window.history.replaceState(null, "", url.pathname + url.search + url.hash);
  try {
    const r = await confirmCheckout(id);
    if (r.pass) savePass(r.pass);
    set({
      purchase: {
        plan: r.plan,
        // A one-resume pass lives in this browser; this link brings it back elsewhere.
        restoreUrl: r.pass ? `${url.origin}/resume-builder?checkout=${id}` : undefined,
      },
    });
  } catch (e) {
    set({ error: (e as ApiError).message || "We could not confirm the payment." });
  }
};

let started = false;
const load = () => {
  if (started) return;
  started = true;
  set({ aiEdited: readAiEdited() });
  window.addEventListener(AI_EDITED_EVENT, () => set({ aiEdited: readAiEdited() }));
  getConfig()
    .then(async (c) => {
      set({
        aiReady: c.aiReady,
        googleClientId: c.googleClientId,
        freeRuns: c.freeRuns,
        paymentsReady: c.paymentsReady,
      });
      if (!c.aiReady) return;
      await handleCheckoutReturn();
      return getMe().then(applyMe);
    })
    .catch(() => set({ aiReady: false }))
    .finally(() => set({ loaded: true }));
};

export const useAuth = () => {
  // Load after the first render, so the first client render matches the
  // server-rendered page (no hydration mismatch).
  useEffect(load, []);
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => INITIAL
  );
};

/** Current state, read outside React (e.g. in a callback that runs after sign-in). */
export const getAuthState = () => state;

export const setAccess = (access: Access) => set({ access });
export const clearPurchase = () => set({ purchase: null });
export const markSignedOut = () => {
  set({ user: null });
  refreshAccess(); // a one-resume pass may still apply
};

export const openSignIn = (reason = "", then?: () => void) => {
  afterSignIn = then || null;
  set({ dialog: { open: true, reason }, error: "" });
};
export const closeSignIn = () => {
  afterSignIn = null;
  set({ dialog: { open: false, reason: "" }, error: "" });
};

const onCredential = (response: { credential: string }) => {
  set({ error: "" });
  signIn(response.credential)
    .then(() => getMe())
    .then((me) => {
      applyMe(me);
      const next = afterSignIn;
      afterSignIn = null;
      set({ dialog: { open: false, reason: "" } });
      // Let React re-render with the signed-in user before continuing.
      if (next) window.setTimeout(next, 0);
    })
    .catch((e: ApiError) => set({ error: e.message }));
};

export const logout = () =>
  signOut().finally(() => {
    markSignedOut();
  });

/**
 * Starts checkout for a plan. Account plans ask for sign-in first and then
 * continue. Resolves with an error message if checkout could not start.
 */
export const buyPlan = (plan: PlanKey, back = "/resume-builder"): Promise<string | null> => {
  if (plan !== "single" && !state.user) {
    openSignIn("Sign in first, so your plan is saved to your account.", () => {
      buyPlan(plan, back);
    });
    return Promise.resolve(null);
  }
  return startCheckout(plan, back)
    .then((r) => {
      window.location.href = r.url;
      return null;
    })
    .catch((e: ApiError) => e.message || "Payment could not start. Please try again.");
};

const loadGoogleScript = () =>
  new Promise<void>((resolve, reject) => {
    if (window.google?.accounts?.id) return resolve();
    const existing = document.getElementById("gsi-client");
    if (existing) {
      existing.addEventListener("load", () => resolve());
      existing.addEventListener("error", () => reject(new Error("Google sign-in could not load.")));
      return;
    }
    const s = document.createElement("script");
    s.id = "gsi-client";
    s.src = "https://accounts.google.com/gsi/client?hl=en";
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("Google sign-in could not load. Check your connection."));
    document.head.appendChild(s);
  });

let initializedFor = "";
/** Draws Google's sign-in button into `el`. */
export const renderGoogleButton = (el: HTMLElement, width = 280) =>
  loadGoogleScript()
    .then(() => {
      if (!state.googleClientId) throw new Error("Sign-in is not set up yet.");
      if (initializedFor !== state.googleClientId) {
        window.google.accounts.id.initialize({
          client_id: state.googleClientId,
          callback: onCredential,
        });
        initializedFor = state.googleClientId;
      }
      el.innerHTML = "";
      window.google.accounts.id.renderButton(el, {
        theme: "filled_blue",
        size: "large",
        text: "continue_with",
        shape: "pill",
        width,
        locale: "en",
      });
    })
    .catch((e: Error) => set({ error: e.message }));
