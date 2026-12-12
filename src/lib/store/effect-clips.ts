"use client";

import { nextFreeName } from "@/lib/utils/names";
import { create } from "zustand";
import { clipSpan, scorePosAt, type EffectClip, type EffectType } from "@/shared/effect-clips";
import type { InfoMap } from "@/shared/info-map";
import { DEFAULT_EFFECT, effectDef, isEffectType } from "@/lib/effects/registry";
import { useProject, type EditOptions } from "./project";
import { useEditor } from "./editor";
import { useCustomizeUi } from "./customize-ui";
import { useEditorLayout } from "./editor-layout";
import { usePreferences } from "./preferences";

/**
 * Effect clip editing on Customize (ADR 0036, 0039): which clip is selected,
 * and the commands the Timeline's effects row, the Effects library and the
 * Editor panel share. The clips live in `display.effectClips` (project store),
 * so every change is undoable and autosaved with display. A selected clip is
 * the Editor panel's `effect` context; leaving that context deselects it.
 */

interface ClipUiState {
  selectedId: string | null;
  /** the effect being dragged from the library, so a track can preview its length before the drop */
  dragging: EffectType | null;
  select: (id: string | null) => void;
  setDragging: (type: EffectType | null) => void;
  reset: () => void;
}

export const useClipUi = create<ClipUiState>((set) => ({
  selectedId: null,
  dragging: null,
  select: (selectedId) => {
    set({ selectedId });
    const ui = useCustomizeUi.getState();
    if (selectedId) {
      // the clip's settings open in the Editor panel
      useEditor.getState().select(null);
      ui.setContext({ kind: "effect", id: selectedId });
      useEditorLayout.getState().showPanel("editor");
    } else if (ui.context.kind === "effect") {
      ui.setContext({ kind: "global" });
    }
  },
  setDragging: (dragging) => set({ dragging }),
  reset: () => set({ selectedId: null, dragging: null }),
}));

// another context in the Editor panel (a part, a transform, Display) deselects the clip
useCustomizeUi.subscribe((s, prev) => {
  if (s.context === prev.context) return;
  const id = useClipUi.getState().selectedId;
  if (id && !(s.context.kind === "effect" && s.context.id === id)) useClipUi.setState({ selectedId: null });
});

function clipId(): string {
  return `clip-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

/** "Effect 3": the lowest number not already used. */
export function nextClipName(clips: EffectClip[]): string {
  return nextFreeName("Effect", clips.map((c) => c.name));
}

export function updateClip(id: string, fn: (clip: EffectClip) => EffectClip, opts?: EditOptions): void {
  useProject.getState().setEffectClips((clips) => clips.map((c) => (c.id === id ? fn(c) : c)), opts);
}

/** Where to put a new clip: a span in score seconds (drawn), or a point (inserted), which gets the effect's default length. */
export type ClipPlace = { from: number; to: number } | { at: number };

/** The effect that drawing on the track makes: the one inserted last, or the default. */
export function lastUsedEffect(): EffectType {
  const recent = usePreferences.getState().recentEffects[0];
  return isEffectType(recent) ? recent : DEFAULT_EFFECT;
}

/**
 * Score seconds [start, end) for a new clip. A point snaps back to the start
 * of its bar and covers `bars` bars (fewer at the end of the score); a span
 * is ordered and kept inside the score, and is at least one bar long.
 */
export function clipSpanFor(infoMap: InfoMap, place: ClipPlace, bars: number): { start: number; end: number } {
  if ("at" in place) {
    const t = Math.max(0, Math.min(place.at, infoMap.duration));
    const ms = infoMap.measures;
    const i = Math.max(0, ms.findLastIndex((m) => m.startTime <= t + 1e-9));
    const first = ms[i];
    if (!first) return { start: 0, end: Math.min(infoMap.duration, 8) };
    const last = ms[Math.min(ms.length - 1, i + Math.max(1, bars) - 1)];
    return { start: first.startTime, end: last.startTime + last.duration };
  }
  let start = Math.max(0, Math.min(place.from, place.to));
  let end = Math.min(infoMap.duration, Math.max(place.from, place.to));
  // a span shorter than a bar (a click or a tiny drag) grows to one bar, like a transform
  const bar = infoMap.measures[Math.max(0, infoMap.measures.findLastIndex((m) => m.startTime <= start + 1e-9))];
  const barLength = bar?.duration ?? 0;
  if (barLength > 0 && end - start < barLength - 1e-9) {
    end = Math.min(infoMap.duration, start + barLength);
    start = Math.max(0, end - barLength);
  }
  return { start, end };
}

/**
 * Put a new `type` clip on the timeline, on top of the others (ADR 0037). The
 * one command every picker, the track and the team's timeline call. It
 * snaps to beats, starts with the part selected on the stage (part effects
 * only), turns clips mode on, since a clip you just added should show,
 * selects the clip and remembers the type as recently used.
 */
export function insertEffect(type: EffectType, place: ClipPlace, parts?: string[]): EffectClip | null {
  const { infoMap, display, setEffectClips, setMotifMode } = useProject.getState();
  if (!infoMap || !display) return null;
  const def = effectDef(type);
  const { start: a, end: b } = clipSpanFor(infoMap, place, def.defaultBars);
  const start = scorePosAt(infoMap, a);
  let end = scorePosAt(infoMap, b);
  if (end.bar === start.bar && end.beat <= start.beat) end = scorePosAt(infoMap, Math.min(infoMap.duration, a + (infoMap.measures[0]?.duration ?? 2)), 1);
  const selected = useEditor.getState().selectedId;
  const clips = display.effectClips ?? [];
  const clip = def.create({
    id: clipId(),
    name: nextClipName(clips),
    start,
    end,
    parts: parts ?? (def.target === "parts" && selected ? [selected] : []),
  });
  setEffectClips((list) => [...list, clip]);
  if (display.motifMode !== "clips") setMotifMode("clips");
  useClipUi.getState().select(clip.id);
  usePreferences.getState().pushRecentEffect(type);
  return clip;
}

/** A clip drawn on the track over score seconds [from, to): the effect used last. */
export function createClip(from: number, to: number): EffectClip | null {
  return insertEffect(lastUsedEffect(), { from, to });
}

export function removeClip(id: string): void {
  useProject.getState().setEffectClips((clips) => clips.filter((c) => c.id !== id));
  if (useClipUi.getState().selectedId === id) useClipUi.getState().select(null);
}

/** A copy with the same settings, placed right after the original. */
export function duplicateClip(id: string): EffectClip | null {
  const { infoMap, display, setEffectClips } = useProject.getState();
  const clips = display?.effectClips ?? [];
  const src = clips.find((c) => c.id === id);
  if (!infoMap || !src) return null;
  const span = clipSpan(infoMap, src);
  const length = span.end - span.start;
  const from = Math.min(span.end, Math.max(0, infoMap.duration - length));
  const copy: EffectClip = {
    ...structuredClone(src),
    id: clipId(),
    name: nextClipName(clips),
    start: scorePosAt(infoMap, from),
    end: scorePosAt(infoMap, from + length),
  };
  setEffectClips((list) => [...list, copy]);
  useClipUi.getState().select(copy.id);
  return copy;
}

/** Move a clip up (wins over more clips) or down the stack where clips overlap. */
export function restackClip(id: string, direction: "up" | "down"): void {
  useProject.getState().setEffectClips((clips) => {
    const i = clips.findIndex((c) => c.id === id);
    const j = direction === "up" ? i + 1 : i - 1;
    if (i < 0 || j < 0 || j >= clips.length) return clips;
    const next = [...clips];
    [next[i], next[j]] = [next[j], next[i]];
    return next;
  });
}

/** Move or resize a clip to score seconds [from, to), snapped to beats. `merge` groups a drag into one undo step. */
export function retimeClip(id: string, from: number, to: number, merge?: string): void {
  const { infoMap } = useProject.getState();
  if (!infoMap) return;
  const start = scorePosAt(infoMap, Math.max(0, from));
  const end = scorePosAt(infoMap, Math.min(infoMap.duration, to));
  updateClip(id, (c) => ({ ...c, start, end }), merge ? { merge } : undefined);
}
