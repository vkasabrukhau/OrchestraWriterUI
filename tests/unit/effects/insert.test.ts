import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({
  api: { saveDisplay: vi.fn(() => Promise.resolve()), updateProfile: vi.fn(() => Promise.resolve()) },
  API_MOCK: false,
  onAuthRequired: () => () => {},
  errorMessage: (e: unknown, f: string) => (e instanceof Error ? e.message : f),
}));
vi.mock("@/lib/audio", () => ({ peaksFromInfoMap: () => [0.3] }));

import type { DisplaySettings } from "@/shared/project-file";
import { useProject } from "@/lib/store/project";
import { useEditor } from "@/lib/store/editor";
import { usePreferences } from "@/lib/store/preferences";
import { clipSpanFor, createClip, insertEffect, lastUsedEffect, useClipUi } from "@/lib/store/effect-clips";
import { makeInfoMap } from "../motifs/helpers";

// 4/4 at 60 bpm: 4 s bars, 6 bars
const infoMap = makeInfoMap([{ id: "Vn", notes: [[60, 0, 24]] }, { id: "Vc", notes: [[48, 0, 24]] }]);

beforeEach(() => {
  usePreferences.getState().reset();
  useEditor.setState({ selectedId: null });
  useClipUi.getState().reset();
  useProject.setState({ infoMap, display: { motifMode: "auto", effectClips: [] } as unknown as DisplaySettings });
});

describe("clipSpanFor", () => {
  it("snaps a point to its bar and covers the effect's bars, shorter at the end", () => {
    expect(clipSpanFor(infoMap, { at: 9.5 }, 4)).toEqual({ start: 8, end: 24 });
    expect(clipSpanFor(infoMap, { at: 22 }, 4)).toEqual({ start: 20, end: 24 });
    expect(clipSpanFor(infoMap, { at: 99 }, 2)).toEqual({ start: 20, end: 24 });
  });
  it("orders and clamps a drawn span", () => {
    expect(clipSpanFor(infoMap, { from: 30, to: 5 }, 4)).toEqual({ start: 5, end: 24 });
  });
  it("grows a span shorter than a bar (a click or a tiny drag) to one bar, inside the score", () => {
    expect(clipSpanFor(infoMap, { from: 9, to: 9 }, 4)).toEqual({ start: 9, end: 13 });
    expect(clipSpanFor(infoMap, { from: 9, to: 10 }, 4)).toEqual({ start: 9, end: 13 });
    expect(clipSpanFor(infoMap, { from: 23, to: 23.5 }, 4)).toEqual({ start: 20, end: 24 });
    expect(clipSpanFor(infoMap, { from: 4, to: 8 }, 4)).toEqual({ start: 4, end: 8 });
  });
  it("a drawn clip is never a sliver", () => {
    const clip = createClip(8, 9)!; // one beat
    expect(clip.start).toEqual({ bar: 3, beat: 1 });
    expect(clip.end).toEqual({ bar: 4, beat: 1 });
  });
});

describe("insertEffect", () => {
  it("adds a clip at the playhead bar on top, turns clips mode on and selects it", () => {
    useEditor.setState({ selectedId: "Vc" });
    const clip = insertEffect("note-rings", { at: 5 })!;
    expect(clip).toMatchObject({ effect: "note-rings", start: { bar: 2, beat: 1 }, end: { bar: 6, beat: 1 }, parts: ["Vc"] });
    const display = useProject.getState().display!;
    expect(display.effectClips?.at(-1)?.id).toBe(clip.id);
    expect(display.motifMode).toBe("clips");
    expect(useClipUi.getState().selectedId).toBe(clip.id);
  });

  it("keeps clips that overlap: a second insert at the same bar stacks on top", () => {
    const a = insertEffect("note-rings", { at: 5 })!;
    const b = insertEffect("note-rings", { at: 5 }, ["Vn"])!;
    expect(useProject.getState().display!.effectClips!.map((c) => c.id)).toEqual([a.id, b.id]);
    expect(b.parts).toEqual(["Vn"]);
  });

  it("remembers the type as recently used, and drawing uses it", () => {
    expect(lastUsedEffect()).toBe("note-rings");
    insertEffect("note-rings", { at: 0 });
    expect(usePreferences.getState().recentEffects).toEqual(["note-rings"]);
    expect(createClip(4, 12)?.effect).toBe("note-rings");
  });

  it("gives a whole-stage effect no parts, and a parts effect the selected part", () => {
    useEditor.setState({ selectedId: "Vc" });
    expect(insertEffect("rhythm-line", { at: 0 })).toMatchObject({ effect: "rhythm-line", parts: [], end: { bar: 7, beat: 1 } }) // 8 bars, cut at the end of this 6-bar score;
    // the new clip is selected, and its settings replace the part in the Editor panel (ADR 0039)
    expect(useEditor.getState().selectedId).toBeNull();
    useEditor.setState({ selectedId: "Vc" });
    expect(insertEffect("spotlight", { at: 0 })).toMatchObject({ effect: "spotlight", parts: ["Vc"], darkness: 0.6 });
    useEditor.setState({ selectedId: "Vc" });
    expect(insertEffect("pitch-trail", { at: 0 })).toMatchObject({ effect: "pitch-trail", parts: ["Vc"], heads: {} });
    expect(usePreferences.getState().recentEffects.slice(0, 3)).toEqual(["pitch-trail", "spotlight", "rhythm-line"]);
  });

  it("does nothing without a score", () => {
    useProject.setState({ infoMap: null });
    expect(insertEffect("note-rings", { at: 0 })).toBeNull();
  });
});
