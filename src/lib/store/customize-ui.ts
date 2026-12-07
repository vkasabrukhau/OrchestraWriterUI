"use client";

import { create } from "zustand";

/**
 * View state of the Customize page (ADR 0027). Never saved to the project:
 * it resets when another project opens. Timeline clips live here in the
 * scaffold; they move into `display` when transforms and effects are built.
 */

/** "loading" until the page has read `display.layout` once for this visit */
export type CustomizePhase = "loading" | "style" | "arrangement" | "editor";

/** what the Editor panel is editing */
export type EditorContext =
  | { kind: "global" }
  | { kind: "part"; id: string }
  | { kind: "transform"; id: string }
  | { kind: "effect"; id: string };

/** the Editor panel's sections: Parts, Colors, Stage; the rest are later phase and not shown (ADR 0029) */
export type EditorSectionId = "parts" | "colors" | "stage" | "basic" | "movement" | "effects";

/** a transform clip on the timeline, in score seconds */
export interface TransformClip {
  id: string;
  name: string;
  start: number;
  end: number;
  mode: "stack" | "override";
}

/** a short effect on the timeline, in score seconds */
export interface EffectClip {
  id: string;
  name: string;
  at: number;
}

interface CustomizeUiState {
  projectId: string | null;
  phase: CustomizePhase;
  /** the info map the phase was read for: a replaced score reads it again (setup reruns) */
  latchedFor: object | null;
  /** where Arrangement returns to on Back */
  arrangementFrom: "style" | "editor";
  context: EditorContext;
  openSections: EditorSectionId[];
  transforms: TransformClip[];
  effects: EffectClip[];
  bind: (projectId: string) => void;
  setPhase: (phase: CustomizePhase, from?: "style" | "editor") => void;
  /** read the phase for this score once (see `initialPhase`) */
  latch: (phase: CustomizePhase, infoMap: object | null) => void;
  setContext: (context: EditorContext) => void;
  toggleSection: (id: EditorSectionId, solo?: boolean) => void;
  addTransform: (at: number, length: number) => string;
  updateTransform: (id: string, patch: Partial<Omit<TransformClip, "id">>) => void;
  removeTransform: (id: string) => void;
  addEffect: (at: number) => string;
  updateEffect: (id: string, patch: Partial<Omit<EffectClip, "id">>) => void;
  removeEffect: (id: string) => void;
}

const ALL_SECTIONS: EditorSectionId[] = ["parts", "colors", "stage", "basic", "movement", "effects"];

const initial = {
  phase: "loading" as CustomizePhase,
  latchedFor: null as object | null,
  arrangementFrom: "style" as const,
  context: { kind: "global" } as EditorContext,
  openSections: ["parts", "colors", "stage"] as EditorSectionId[],
  transforms: [] as TransformClip[],
  effects: [] as EffectClip[],
};

let seq = 0;
const nextId = (prefix: string) => `${prefix}_${Date.now().toString(36)}${(seq++).toString(36)}`;

export const useCustomizeUi = create<CustomizeUiState>((set, get) => ({
  projectId: null,
  ...initial,
  bind: (projectId) => {
    if (get().projectId === projectId) return;
    set({ projectId, ...initial, openSections: get().openSections });
  },
  setPhase: (phase, from) => set(from ? { phase, arrangementFrom: from } : { phase }),
  latch: (phase, latchedFor) => set({ phase, latchedFor, arrangementFrom: "style", context: { kind: "global" }, transforms: [], effects: [] }),
  setContext: (context) => set({ context }),
  toggleSection: (id, solo) =>
    set((s) => {
      if (solo) return { openSections: [id] };
      const open = s.openSections.includes(id);
      return { openSections: open ? s.openSections.filter((x) => x !== id) : ALL_SECTIONS.filter((x) => x === id || s.openSections.includes(x)) };
    }),
  addTransform: (at, length) => {
    const id = nextId("tf");
    const n = get().transforms.length + 1;
    set((s) => ({ transforms: [...s.transforms, { id, name: `Transform ${n}`, start: at, end: at + length, mode: "stack" }], context: { kind: "transform", id } }));
    return id;
  },
  updateTransform: (id, patch) => set((s) => ({ transforms: s.transforms.map((t) => (t.id === id ? { ...t, ...patch } : t)) })),
  removeTransform: (id) =>
    set((s) => ({ transforms: s.transforms.filter((t) => t.id !== id), context: s.context.kind === "transform" && s.context.id === id ? { kind: "global" } : s.context })),
  addEffect: (at) => {
    const id = nextId("fx");
    const n = get().effects.length + 1;
    set((s) => ({ effects: [...s.effects, { id, name: `Effect ${n}`, at }], context: { kind: "effect", id } }));
    return id;
  },
  updateEffect: (id, patch) => set((s) => ({ effects: s.effects.map((e) => (e.id === id ? { ...e, ...patch } : e)) })),
  removeEffect: (id) =>
    set((s) => ({ effects: s.effects.filter((e) => e.id !== id), context: s.context.kind === "effect" && s.context.id === id ? { kind: "global" } : s.context })),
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
