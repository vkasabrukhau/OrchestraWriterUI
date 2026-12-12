"use client";

import { create } from "zustand";
import { usePreferences } from "@/lib/store/preferences";
import { GUIDE_STEPS, type GuideSnapshot } from "./content";

/**
 * The marker guide's state on the Sync page (ADR 0042).
 *
 * - `intro`: the dialog a first-time user gets before using the workspace.
 * - `coach`: the walkthrough panel in the sidebar, one step at a time.
 * - `reference`: the whole guide to read, from the help button.
 *
 * Whether the user is done with it lives on the profile
 * (`preferences.markerGuideDone`), so it follows them across devices. "Not
 * now" only lasts until the page is reloaded.
 */
export type GuidePhase = "idle" | "intro" | "coach" | "reference";

interface MarkerGuideState {
  phase: GuidePhase;
  step: number;
  /** the page when the walkthrough began, and when the open step opened */
  start: GuideSnapshot | null;
  entry: GuideSnapshot | null;
  /** ids of steps whose action the user has done (kept once seen) */
  completed: string[];
  /** "Not now" was chosen: don't open the intro again by itself in this page session */
  dismissed: boolean;
  /** open the intro by itself when the user has not done the guide */
  offer: () => void;
  begin: (now: GuideSnapshot) => void;
  go: (step: number, now: GuideSnapshot) => void;
  /** record the steps whose action is done at this moment */
  observe: (now: GuideSnapshot) => void;
  openReference: () => void;
  /** close without finishing; the intro comes back on the next visit */
  later: () => void;
  /** finished, or "don't show again": remembered on the profile */
  finish: () => void;
}

export const useMarkerGuide = create<MarkerGuideState>((set, get) => ({
  phase: "idle",
  step: 0,
  start: null,
  entry: null,
  completed: [],
  dismissed: false,
  offer: () => {
    const prefs = usePreferences.getState();
    if (get().phase !== "idle" || get().dismissed || !prefs.hydrated || prefs.markerGuideDone) return;
    set({ phase: "intro" });
  },
  begin: (now) => set({ phase: "coach", step: 0, start: now, entry: now, completed: [] }),
  go: (step, now) => {
    if (step < 0 || step >= GUIDE_STEPS.length) return;
    set({ step, entry: now });
  },
  observe: (now) => {
    const { phase, step, start, entry, completed } = get();
    if (phase !== "coach" || !start || !entry) return;
    const s = GUIDE_STEPS[step];
    if (!s?.done || completed.includes(s.id) || !s.done(now, entry, start)) return;
    set({ completed: [...completed, s.id] });
  },
  openReference: () => set({ phase: "reference" }),
  later: () => set({ phase: "idle", dismissed: true }),
  finish: () => {
    set({ phase: "idle", dismissed: true });
    if (!usePreferences.getState().markerGuideDone) usePreferences.getState().setMarkerGuideDone(true);
  },
}));
