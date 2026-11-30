"use client";
import { useSyncExternalStore } from "react";
import type { Resume } from "lib/redux/types";

// Before/after comparison for AI changes. "original" is the resume as it was
// before the first AI change of this tailoring round; "showing" switches the
// preview to it. Only the preview changes: the editor and downloads always
// use the current resume.

interface CompareState {
  original: Resume | null;
  showing: boolean;
}

let state: CompareState = { original: null, showing: false };
const listeners = new Set<() => void>();
const set = (patch: Partial<CompareState>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const useCompare = () =>
  useSyncExternalStore(
    subscribe,
    () => state,
    () => state
  );

/** Remembers the resume before the first AI change; later changes keep it. */
export const rememberOriginal = (resume: Resume) => {
  if (!state.original) set({ original: resume });
};
/** A new tailoring run starts a new comparison. */
export const resetCompare = () => set({ original: null, showing: false });
export const showOriginal = (showing: boolean) => set({ showing });
