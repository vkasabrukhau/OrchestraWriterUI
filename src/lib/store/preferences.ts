"use client";

import { create } from "zustand";
import { DEFAULT_PREFERENCES, cleanToursDone, type Preferences, type TourPage } from "@/shared/api";
import { DEFAULT_PALETTE_ID, MAX_PALETTES, MAX_PALETTE_COLORS, readPalettes, type Palette } from "@/shared/palettes";
import { api } from "@/lib/api";
import { cleanRecentEffects, type EffectType } from "@/shared/effect-clips";
import { nextFreeName } from "@/lib/utils/names";

/** Debounce for PUT /api/me { preferences } after a change. */
export const PREFERENCES_SAVE_DEBOUNCE_MS = 600;

interface PreferencesState extends Preferences {
  /** true once a signed-in profile seeded the values; changes persist only then */
  hydrated: boolean;
  setReducedMotion: (v: boolean) => void;
  setShowLabelsDefault: (v: boolean) => void;
  setExportResolution: (v: Preferences["exportResolution"]) => void;
  setExportFrameRate: (v: Preferences["exportFrameRate"]) => void;
  setEmailOnExport: (v: boolean) => void;
  /** move `type` to the front of the recently used effects */
  pushRecentEffect: (type: EffectType) => void;
  /** color palettes (ADR 0034): saved to the account like the rest */
  setActivePalette: (id: string) => void;
  /** a new palette (selected); returns its id, or null at the limit */
  addPalette: (name: string, colors: string[]) => string | null;
  updatePalette: (id: string, patch: Partial<Omit<Palette, "id">>) => void;
  removePalette: (id: string) => void;
  /** this page's walkthrough was finished or skipped: it no longer starts by itself (ADR 0054) */
  setTourDone: (page: TourPage) => void;
  /** seed from GET /api/me; ignored while a local change is still being saved */
  hydrateFrom: (prefs: Partial<Preferences> | null | undefined) => void;
  /** back to defaults, stop persisting (sign-out) */
  reset: () => void;
}

/** "My palette 2": the lowest number none of your palettes uses. */
export function nextPaletteName(palettes: Palette[]): string {
  return nextFreeName("My palette", palettes.map((p) => p.name));
}

export function pickPreferences(s: Preferences): Preferences {
  return {
    theme: s.theme,
    reducedMotion: s.reducedMotion,
    showLabelsDefault: s.showLabelsDefault,
    exportResolution: s.exportResolution,
    exportFrameRate: s.exportFrameRate,
    emailOnExport: s.emailOnExport,
    recentEffects: s.recentEffects,
    palettes: s.palettes,
    activePalette: s.activePalette,
    toursDone: s.toursDone,
  };
}

function sanitize(prefs: Partial<Preferences> | null | undefined): Preferences {
  const p = prefs ?? {};
  return {
    // no longer offered (ADR 0048): the stored value is carried, never applied
    theme: p.theme === "stage" ? "stage" : "program",
    reducedMotion: typeof p.reducedMotion === "boolean" ? p.reducedMotion : DEFAULT_PREFERENCES.reducedMotion,
    showLabelsDefault: typeof p.showLabelsDefault === "boolean" ? p.showLabelsDefault : DEFAULT_PREFERENCES.showLabelsDefault,
    exportResolution: p.exportResolution === "720p" || p.exportResolution === "1080p" || p.exportResolution === "4k" ? p.exportResolution : DEFAULT_PREFERENCES.exportResolution,
    exportFrameRate: p.exportFrameRate === 30 || p.exportFrameRate === 60 ? p.exportFrameRate : DEFAULT_PREFERENCES.exportFrameRate,
    emailOnExport: typeof p.emailOnExport === "boolean" ? p.emailOnExport : DEFAULT_PREFERENCES.emailOnExport,
    recentEffects: Array.isArray(p.recentEffects) ? cleanRecentEffects(p.recentEffects) : DEFAULT_PREFERENCES.recentEffects,
    palettes: readPalettes(p.palettes ?? []),
    activePalette: typeof p.activePalette === "string" && p.activePalette ? p.activePalette : DEFAULT_PREFERENCES.activePalette,
    toursDone: Array.isArray(p.toursDone) ? cleanToursDone(p.toursDone) : DEFAULT_PREFERENCES.toursDone,
  };
}

let timer: ReturnType<typeof setTimeout> | null = null;
/** trimmed, at most 60 characters, never cutting an emoji in half */
const clip60 = (s: string) => Array.from(s.trim()).slice(0, 60).join("");
/** keys changed since the last save */
const dirty = new Set<keyof Preferences>();
let inflight = 0;

/** Preferences live on the profile (requirement 8: no localStorage). */
export const usePreferences = create<PreferencesState>((set, get) => {
  const persist = () => {
    if (!get().hydrated) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      const all = pickPreferences(get());
      const changed: Partial<Preferences> = {};
      for (const k of dirty) (changed as Record<string, unknown>)[k] = all[k];
      dirty.clear();
      inflight++;
      void api
        // only the keys this tab changed: another tab's palettes survive a toggle here
        .updateProfile({ preferences: changed })
        .catch(() => {
          /* keep the local value; the next change retries */
        })
        .finally(() => {
          inflight--;
        });
    }, PREFERENCES_SAVE_DEBOUNCE_MS);
  };
  const update = (patch: Partial<Preferences>) => {
    set(patch);
    for (const k of Object.keys(patch) as (keyof Preferences)[]) dirty.add(k);
    persist();
  };

  return {
    ...DEFAULT_PREFERENCES,
    hydrated: false,
    setReducedMotion: (reducedMotion) => update({ reducedMotion }),
    setShowLabelsDefault: (showLabelsDefault) => update({ showLabelsDefault }),
    setExportResolution: (exportResolution) => update({ exportResolution }),
    setExportFrameRate: (exportFrameRate) => update({ exportFrameRate }),
    setEmailOnExport: (emailOnExport) => update({ emailOnExport }),
    pushRecentEffect: (type) => {
      const recentEffects = cleanRecentEffects([type, ...get().recentEffects]);
      if (recentEffects.join() !== get().recentEffects.join()) update({ recentEffects });
    },
    setActivePalette: (activePalette) => update({ activePalette }),
    addPalette: (name, colors) => {
      const list = get().palettes;
      if (list.length >= MAX_PALETTES) return null;
      const id = `pal-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const palette: Palette = { id, name: clip60(name) || "My palette", colors: colors.slice(0, MAX_PALETTE_COLORS).map((c) => c.toLowerCase()) };
      if (palette.colors.length === 0) palette.colors = ["#e2b04c"];
      update({ palettes: [...list, palette], activePalette: id });
      return id;
    },
    updatePalette: (id, patch) => {
      const palettes = get().palettes.map((p) => {
        if (p.id !== id) return p;
        const next = { ...p, ...patch, id };
        next.name = clip60(next.name) || p.name;
        next.colors = next.colors.slice(0, MAX_PALETTE_COLORS).map((c) => c.toLowerCase());
        if (next.colors.length === 0) next.colors = p.colors;
        return next;
      });
      update({ palettes });
    },
    removePalette: (id) => {
      const s = get();
      update({ palettes: s.palettes.filter((p) => p.id !== id), activePalette: s.activePalette === id ? DEFAULT_PALETTE_ID : s.activePalette });
    },
    setTourDone: (page) => {
      const done = get().toursDone;
      if (!done.includes(page)) update({ toursDone: cleanToursDone([...done, page]) });
    },
    hydrateFrom: (prefs) => {
      // A local edit is still on its way to the server: don't let an older
      // profile response roll it back.
      if (timer || inflight > 0) {
        set({ hydrated: true });
        return;
      }
      set({ ...sanitize(prefs), hydrated: true });
    },
    reset: () => {
      if (timer) clearTimeout(timer);
      timer = null;
      dirty.clear();
      set({ ...DEFAULT_PREFERENCES, hydrated: false });
    },
  };
});
