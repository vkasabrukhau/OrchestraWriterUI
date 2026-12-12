"use client";

import { create } from "zustand";
import type { Transform } from "@/shared/display";

/**
 * View state of the Customize page (ADR 0027). Never saved to the project:
 * it resets when another project opens. Transforms are saved in
 * `display.transforms` (ADR 0030) and effect clips in `display.effectClips`
 * (ADR 0036); an `effect` context is the clip selected on the Timeline.
 */

/** "loading" until the page has read `display.layout` once for this visit */
export type CustomizePhase = "loading" | "style" | "arrangement" | "editor";

/** what the Editor panel is editing */
export type EditorContext =
  | { kind: "global" }
  | { kind: "part"; id: string }
  | { kind: "group"; id: string }
  | { kind: "transform"; id: string }
  | { kind: "layer"; id: string }
  | { kind: "effect"; id: string };

/**
 * The Editor panel's sections, top-down (ADR 0047): Parts & positions, Colors
 * (with Palettes inside), Look, Effects (with Motifs inside), Text on screen;
 * and the transform view's sections.
 */
export type EditorSectionId = "parts" | "colors" | "palettes" | "look" | "effects" | "motifs" | "text" | "t-color" | "t-movement" | "t-size" | "t-label";

/** a subsection opens with the section it sits in */
const PARENT: Partial<Record<EditorSectionId, EditorSectionId>> = { palettes: "colors", motifs: "effects" };

/** the stage is waiting for a click to set a pull's point */
export type PickTarget = { kind: "movement" } | { kind: "transform"; id: string };

interface CustomizeUiState {
  projectId: string | null;
  phase: CustomizePhase;
  /** the info map the phase was read for: a replaced score reads it again (setup reruns) */
  latchedFor: object | null;
  /** where Arrangement returns to on Back */
  arrangementFrom: "style" | "editor";
  context: EditorContext;
  openSections: EditorSectionId[];
  picking: PickTarget | null;
  /** parts ticked in the parts list's Select mode (for "Make a color group") */
  checked: string[] | null;
  /** a bar range marked on the timeline, score seconds; `layer` when marked on a layer's row */
  range: { start: number; end: number; layer?: string } | null;
  /** a copied transform layer (⌘C), pasted with ⌘V; per tab, cleared when another project opens */
  clipboard: Transform | null;
  setClipboard: (t: Transform | null) => void;
  bind: (projectId: string) => void;
  setPhase: (phase: CustomizePhase, from?: "style" | "editor") => void;
  /** read the phase for this score once (see `initialPhase`) */
  latch: (phase: CustomizePhase, infoMap: object | null) => void;
  setContext: (context: EditorContext) => void;
  toggleSection: (id: EditorSectionId, solo?: boolean) => void;
  setPicking: (p: PickTarget | null) => void;
  setChecked: (ids: string[] | null) => void;
  setRange: (r: { start: number; end: number; layer?: string } | null) => void;
  /** open a section of the Display view (and show Display) */
  openSection: (id: EditorSectionId) => void;
}

const ALL_SECTIONS: EditorSectionId[] = ["parts", "colors", "palettes", "look", "effects", "motifs", "text", "t-color", "t-movement", "t-size", "t-label"];

const initial = {
  phase: "loading" as CustomizePhase,
  latchedFor: null as object | null,
  arrangementFrom: "style" as const,
  context: { kind: "global" } as EditorContext,
  openSections: ["parts", "colors", "look", "t-color", "t-movement", "t-size", "t-label"] as EditorSectionId[],
  picking: null as PickTarget | null,
  checked: null as string[] | null,
  range: null as { start: number; end: number; layer?: string } | null,
  clipboard: null as Transform | null,
};


export const useCustomizeUi = create<CustomizeUiState>((set, get) => ({
  projectId: null,
  ...initial,
  bind: (projectId) => {
    if (get().projectId === projectId) return;
    set({ projectId, ...initial, openSections: get().openSections });
  },
  setPhase: (phase, from) => set(from ? { phase, arrangementFrom: from } : { phase }),
  latch: (phase, latchedFor) => set({ phase, latchedFor, arrangementFrom: "style", context: { kind: "global" }, picking: null, checked: null, range: null }),
  setContext: (context) => set({ context, picking: null }),
  setPicking: (picking) => set({ picking }),
  setChecked: (checked) => set({ checked }),
  setRange: (range) => set({ range }),
  setClipboard: (clipboard) => set({ clipboard }),
  toggleSection: (id, solo) =>
    set((s) => {
      if (solo) return { openSections: [id] };
      const open = s.openSections.includes(id);
      return { openSections: open ? s.openSections.filter((x) => x !== id) : ALL_SECTIONS.filter((x) => x === id || s.openSections.includes(x)) };
    }),
  openSection: (id) =>
    set((s) => ({
      context: { kind: "global" },
      picking: null,
      openSections: ALL_SECTIONS.filter((x) => x === id || x === PARENT[id] || s.openSections.includes(x)),
    })),
}));

/** Overlapping clips stacked into rows: each clip gets the first row where it fits. */
export function stackRows<T extends { id: string; start: number; end: number }>(clips: T[]): Map<string, number> {
  const rows: number[] = [];
  const out = new Map<string, number>();
  for (const c of [...clips].sort((a, b) => a.start - b.start || a.end - b.end)) {
    let r = rows.findIndex((end) => end <= c.start);
    if (r < 0) r = rows.length;
    rows[r] = c.end;
    out.set(c.id, r);
  }
  return out;
}

/** The phase to open with, read once per visit from the saved layout and the URL hash. */
export function initialPhase(layout: { confirmed: boolean } | undefined, hash: string): CustomizePhase {
  if (!layout || layout.confirmed) return "editor";
  return hash === "#arrangement" ? "arrangement" : "style";
}
