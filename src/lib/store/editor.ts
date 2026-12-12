"use client";

import { useEffect, useRef } from "react";
import { create } from "zustand";
import type { Dynamic } from "@/shared/dynamics";

/**
 * View state of the editor pages (Customize today). Nothing here is part of
 * the project: it is never saved to the server or the project file, and it
 * resets when another project opens.
 */

export type PartFilter = "all" | "playing" | "hidden";
export type EditorDialog = "rename" | "shortcuts" | "about" | "goto" | null;

interface EditorState {
  /** the project this state belongs to */
  projectId: string | null;
  selectedId: string | null;
  /** select only, no dragging on the stage */
  locked: boolean;
  showSeating: boolean;
  showLegend: boolean;
  search: string;
  filter: PartFilter;
  dialog: EditorDialog;
  /**
   * Bumps when "Full screen" runs; the Viewer owns the element. A request,
   * not state: read it with `useEditorRequest`, which only reacts to bumps
   * after mount, so a remount does not replay an old request.
   */
  fullscreen: number;
  /**
   * The quick-insert effect picker on the Timeline's effects row is open.
   * State rather than a request: "Insert effect" may first have to open the
   * Timeline panel, and the picker must open once it mounts.
   */
  effectPicker: boolean;
  /** bumps when "Add transform" (T) runs; the Timeline owns the playhead and the bars */
  addTransform: number;
  /** forget everything when the editor opens another project */
  bind: (projectId: string) => void;
  select: (id: string | null) => void;
  setLocked: (v: boolean) => void;
  setShowSeating: (v: boolean) => void;
  setShowLegend: (v: boolean) => void;
  setSearch: (v: string) => void;
  setFilter: (v: PartFilter) => void;
  openDialog: (d: EditorDialog) => void;
  requestFullscreen: () => void;
  /** open the quick-insert effect picker (the caller opens the Timeline panel) */
  requestInsertEffect: () => void;
  setEffectPicker: (open: boolean) => void;
  requestAddTransform: () => void;
}

const initial = {
  selectedId: null,
  locked: false,
  showSeating: true,
  showLegend: true,
  search: "",
  filter: "all" as PartFilter,
  dialog: null as EditorDialog,
  fullscreen: 0,
  effectPicker: false,
  addTransform: 0,
};

export const useEditor = create<EditorState>((set, get) => ({
  projectId: null,
  ...initial,
  bind: (projectId) => {
    if (get().projectId === projectId) return;
    set({ projectId, ...initial });
  },
  select: (selectedId) => set({ selectedId }),
  setLocked: (locked) => set({ locked }),
  setShowSeating: (showSeating) => set({ showSeating }),
  setShowLegend: (showLegend) => set({ showLegend }),
  setSearch: (search) => set({ search }),
  setFilter: (filter) => set({ filter }),
  openDialog: (dialog) => set({ dialog }),
  requestFullscreen: () => set((s) => ({ fullscreen: s.fullscreen + 1 })),
  requestInsertEffect: () => set({ effectPicker: true }),
  setEffectPicker: (effectPicker) => set({ effectPicker }),
  requestAddTransform: () => set((s) => ({ addTransform: s.addTransform + 1 })),
}));

/**
 * Runs `fn` each time the `fullscreen` counter bumps after this component
 * mounted. The counter outlives the component, so reacting to its value in an
 * effect would replay the last request on every remount.
 */
export function useEditorRequest(which: "fullscreen" | "addTransform", fn: () => void) {
  const ref = useRef(fn);
  useEffect(() => {
    ref.current = fn;
  });
  useEffect(
    () =>
      useEditor.subscribe((s, prev) => {
        if (s[which] !== prev[which]) ref.current();
      }),
    [which],
  );
}

/**
 * Which parts are sounding now and at which written dynamic (id → dynamic,
 * null while resting). Written ~10×/s from the Stage's frame callback and read
 * only by the parts list, so the rest of the editor does not re-render.
 */
export const usePartActivity = create<{ activity: Record<string, Dynamic | null>; key: string; set: (parts: Array<{ id: string; playing: boolean; dynamic: Dynamic }>) => void }>((set, get) => ({
  activity: {},
  key: "",
  set: (parts) => {
    const key = parts.map((p) => (p.playing ? p.dynamic : "-")).join(",");
    if (key === get().key) return;
    const activity: Record<string, Dynamic | null> = {};
    for (const p of parts) activity[p.id] = p.playing ? p.dynamic : null;
    set({ activity, key });
  },
}));
