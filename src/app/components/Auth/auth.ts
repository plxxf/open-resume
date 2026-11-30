"use client";
import { useSyncExternalStore } from "react";
import {
  getConfig,
  getMe,
  signIn,
  signOut,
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
  freePerDay: number;
  user: TailorUser | null;
  /** Runs left today and the daily allowance for this user. */
  left: number | null;
  perDay: number | null;
  /** Sign-in dialog: open, and why (shown as its subtitle). */
  dialog: { open: boolean; reason: string };
  error: string;
}

let state: AuthState = {
  loaded: false,
  aiReady: false,
  googleClientId: "",
  freePerDay: 0,
  user: null,
  left: null,
  perDay: null,
  dialog: { open: false, reason: "" },
  error: "",
};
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

const applyMe = (me: { user: TailorUser | null; left?: number; perDay?: number }) =>
  set({
    user: me.user,
    left: me.user ? me.left ?? null : null,
    perDay: me.user ? me.perDay ?? null : null,
  });

let started = false;
const load = () => {
  if (started) return;
  started = true;
  getConfig()
    .then((c) => {
      set({ aiReady: c.aiReady, googleClientId: c.googleClientId, freePerDay: c.freePerDay });
      return c.aiReady ? getMe().then(applyMe) : undefined;
    })
    .catch(() => set({ aiReady: false }))
    .finally(() => set({ loaded: true }));
};

export const useAuth = () => {
  if (typeof window !== "undefined") load();
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => state
  );
};

/** Current state, read outside React (e.g. in a callback that runs after sign-in). */
export const getAuthState = () => state;

export const setLeft = (left: number | null) => set({ left });
export const markSignedOut = () => set({ user: null, left: null, perDay: null });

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
    s.src = "https://accounts.google.com/gsi/client";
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
      });
    })
    .catch((e: Error) => set({ error: e.message }));
