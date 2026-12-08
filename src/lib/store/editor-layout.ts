"use client";

import { create } from "zustand";
import { DEFAULT_DOCK, isMinimized, parseDock, setHidden, setMinimized, type DockId, type DockModel } from "@/lib/editor/dock";

/**
 * The Customize editor's layout (ADR 0031), remembered per browser
 * (localStorage). View state only: never part of the project. Written on
 * user changes only.
 *
 * - `dock`: where each panel is, its size and state (`src/lib/editor/dock.ts`)
 * - `renderScale`: the Stage's canvas resolution while editing (1, ½, ¼);
 *   Preview and the export always render at full scale
 */
export type RenderScale = 1 | 0.5 | 0.25;
export const RENDER_SCALES: readonly RenderScale[] = [1, 0.5, 0.25];

const KEY = "ov:editor-layout:v3";
/** the fixed two-panel layout before the dock; only its render scale carries over */
const OLD_KEY = "ov:editor-layout:v2";

interface StoredLayout {
  dock: DockModel;
  renderScale: RenderScale;
}

const DEFAULTS: StoredLayout = { dock: DEFAULT_DOCK, renderScale: 1 };

function readScale(v: unknown): RenderScale {
  return RENDER_SCALES.find((s) => s === v) ?? 1;
}

/** The stored layout, or the defaults when it is missing, unreadable or blocked. */
export function readLayout(): StoredLayout {
  try {
    if (typeof window === "undefined") return DEFAULTS;
    const raw = window.localStorage.getItem(KEY);
    if (raw) {
      const v = JSON.parse(raw) as { dock?: unknown; renderScale?: unknown };
      return { dock: parseDock(v.dock) ?? DEFAULT_DOCK, renderScale: readScale(v.renderScale) };
    }
    const old = window.localStorage.getItem(OLD_KEY);
    if (old) return { dock: DEFAULT_DOCK, renderScale: readScale((JSON.parse(old) as { renderScale?: unknown }).renderScale) };
    return DEFAULTS;
  } catch {
    return DEFAULTS;
  }
}

function write(layout: StoredLayout) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(layout));
  } catch {
    // storage blocked or full: the layout just isn't remembered
  }
}

interface EditorLayoutState extends StoredLayout {
  loaded: boolean;
  load: () => void;
  /** a user change to the dock: applied and remembered */
  setDock: (dock: DockModel) => void;
  /** show or hide a panel (View menu, Alt+1…4) */
  togglePanel: (id: DockId) => void;
  /** make sure a panel is shown and not minimized (a command that needs it, like Insert effect) */
  showPanel: (id: DockId) => void;
  resetLayout: () => void;
  setRenderScale: (scale: RenderScale) => void;
}

export const useEditorLayout = create<EditorLayoutState>((set, get) => ({
  ...DEFAULTS,
  loaded: false,
  load: () => {
    if (get().loaded) return;
    set({ ...readLayout(), loaded: true });
  },
  setDock: (dock) => {
    if (dock === get().dock) return;
    set({ dock });
    write({ dock, renderScale: get().renderScale });
  },
  togglePanel: (id) => {
    const { dock } = get();
    get().setDock(setHidden(dock, id, !dock.hidden.includes(id)));
  },
  showPanel: (id) => {
    let { dock } = get();
    if (dock.hidden.includes(id)) dock = setHidden(dock, id, false);
    if (isMinimized(dock, id)) dock = setMinimized(dock, id, false);
    get().setDock(dock);
  },
  resetLayout: () => get().setDock(DEFAULT_DOCK),
  setRenderScale: (renderScale) => {
    set({ renderScale });
    write({ dock: get().dock, renderScale });
  },
}));

/** Whether a panel is shown (not hidden; it may be minimized). */
export function usePanelShown(id: DockId): boolean {
  return useEditorLayout((s) => !s.dock.hidden.includes(id));
}
