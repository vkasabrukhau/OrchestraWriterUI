"use client";

import { create } from "zustand";
import type { EditorPanel } from "./editor";

/**
 * The Customize editor's layout (ADR 0027), remembered per browser
 * (localStorage), like the Sync layout. View state only: never part of the
 * project. Written on user changes only; when the window is too small for
 * the stored sizes, `fitPanels` shrinks what is shown without storing it.
 *
 * - `editor`: the Editor panel's width, px
 * - `timeline`: the Timeline's height, px
 * - `renderScale`: the Viewer's canvas resolution (1, ½, ¼); export always renders at full scale
 */
export type EditorPanelSizes = Record<EditorPanel, number>;
export type RenderScale = 1 | 0.5 | 0.25;
export const RENDER_SCALES: readonly RenderScale[] = [1, 0.5, 0.25];

export const DEFAULT_PANEL_SIZES: EditorPanelSizes = { editor: 300, timeline: 260 };

/** [min, max] per panel, px */
export const PANEL_LIMITS: Record<EditorPanel, readonly [number, number]> = {
  editor: [260, 480],
  timeline: [150, 560],
};

/** the Viewer never gets narrower than this when the Editor panel grows */
export const VIEWER_MIN_WIDTH = 420;
/** the Viewer (stage and transport) never gets shorter than this when the Timeline grows */
export const VIEWER_MIN_HEIGHT = 260;

const KEY = "ov:editor-layout:v2";
const PANELS: EditorPanel[] = ["editor", "timeline"];

const clamp = (v: number, [min, max]: readonly [number, number]) => Math.round(Math.max(min, Math.min(max, v)));

interface StoredLayout {
  sizes: EditorPanelSizes;
  renderScale: RenderScale;
}

const DEFAULTS: StoredLayout = { sizes: DEFAULT_PANEL_SIZES, renderScale: 1 };

/** The stored layout, or the defaults when it is missing, unreadable or blocked. */
export function readLayout(): StoredLayout {
  try {
    const raw = typeof window === "undefined" ? null : window.localStorage.getItem(KEY);
    if (!raw) return DEFAULTS;
    const v = JSON.parse(raw) as Partial<Record<EditorPanel | "renderScale", unknown>>;
    const sizes = { ...DEFAULT_PANEL_SIZES };
    for (const p of PANELS) {
      const n = v[p];
      if (typeof n === "number" && Number.isFinite(n)) sizes[p] = clamp(n, PANEL_LIMITS[p]);
    }
    const scale = RENDER_SCALES.find((s) => s === v.renderScale) ?? 1;
    return { sizes, renderScale: scale };
  } catch {
    return DEFAULTS;
  }
}

export interface FittedPanels {
  /** sizes to draw */
  size: EditorPanelSizes;
  /** the largest each panel can be dragged to right now */
  max: EditorPanelSizes;
}

/**
 * Fits the stored sizes into the editor (`width` × `height`, 0 when not
 * measured yet): the Editor panel gives up width so the Viewer keeps
 * `VIEWER_MIN_WIDTH`, the Timeline gives up height so it keeps
 * `VIEWER_MIN_HEIGHT`. No panel goes below its minimum.
 */
export function fitPanels(stored: EditorPanelSizes, box: { width: number; height: number }): FittedPanels {
  const max: EditorPanelSizes = {
    editor: box.width > 0 ? clamp(box.width - VIEWER_MIN_WIDTH, PANEL_LIMITS.editor) : PANEL_LIMITS.editor[1],
    timeline: box.height > 0 ? clamp(box.height - VIEWER_MIN_HEIGHT, PANEL_LIMITS.timeline) : PANEL_LIMITS.timeline[1],
  };
  return {
    size: {
      editor: Math.min(clamp(stored.editor, PANEL_LIMITS.editor), max.editor),
      timeline: Math.min(clamp(stored.timeline, PANEL_LIMITS.timeline), max.timeline),
    },
    max,
  };
}

interface EditorLayoutState extends StoredLayout {
  loaded: boolean;
  load: () => void;
  /** a user change: applied and remembered */
  resize: (panel: EditorPanel, px: number) => void;
  /** back to the default size (double-click on a border) */
  reset: (panel: EditorPanel) => void;
  setRenderScale: (scale: RenderScale) => void;
}

function write(layout: StoredLayout) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ ...layout.sizes, renderScale: layout.renderScale }));
  } catch {
    // storage blocked or full: the layout just isn't remembered
  }
}

export const useEditorLayout = create<EditorLayoutState>((set, get) => ({
  ...DEFAULTS,
  loaded: false,
  load: () => {
    if (get().loaded) return;
    set({ ...readLayout(), loaded: true });
  },
  resize: (panel, px) => {
    const sizes = { ...get().sizes, [panel]: clamp(px, PANEL_LIMITS[panel]) };
    set({ sizes });
    write({ sizes, renderScale: get().renderScale });
  },
  reset: (panel) => get().resize(panel, DEFAULT_PANEL_SIZES[panel]),
  setRenderScale: (renderScale) => {
    set({ renderScale });
    write({ sizes: get().sizes, renderScale });
  },
}));
