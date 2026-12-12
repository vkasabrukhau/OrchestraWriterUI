import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectDto } from "@/shared/api";
import type { InfoMap } from "@/shared/info-map";
import type { DisplaySettings } from "@/shared/project-file";

const { api } = vi.hoisted(() => ({
  api: {
    getProject: vi.fn(),
    fetchInfoMap: vi.fn(),
    getProjectUrls: vi.fn(),
    saveDisplay: vi.fn(),
    saveSync: vi.fn(),
    updateProject: vi.fn(),
  },
}));

vi.mock("@/lib/api", () => ({
  api,
  API_MOCK: false,
  onAuthRequired: () => () => {},
  errorMessage: (e: unknown, f: string) => (e instanceof Error ? e.message : f),
}));
vi.mock("@/lib/audio", () => ({ peaksFromInfoMap: () => [0.3, 0.3] }));

import { useProject } from "@/lib/store/project";
import { resolveGroups } from "@/shared/display";
import { legendNotes } from "@/lib/visualizer/glow/display-rules";
import { partColor } from "@/lib/visualizer/scene";

/** Color groups, movement and transforms in the project store (ADR 0030). */

const infoMap: InfoMap = {
  instruments: [
    { id: "P1", name: "Violin I", shortName: "Vln. I", section: "Strings", notes: [] },
    { id: "P2", name: "Viola", shortName: "Vla.", section: "Strings", notes: [] },
    { id: "P3", name: "Flûte I", shortName: "Fl. I", section: "Woodwinds", notes: [] },
    { id: "P4", name: "Harp", shortName: "Hp.", section: "Other", notes: [] },
  ],
  measures: [{ number: 1, startTime: 0, duration: 2 }],
  duration: 2,
  tempo: 120,
  timeSignature: "4/4",
  warnings: [],
};

function dto(overrides: Partial<ProjectDto> = {}): ProjectDto {
  return {
    id: "p1",
    title: "Symphony",
    composer: "X",
    movement: "I",
    parts: 4,
    measures: 1,
    durationSec: 2,
    hasRecording: false,
    scoreName: "s.musicxml",
    stage: "customize",
    status: "ready",
    updatedAt: "2026-11-11T10:00:00Z",
    createdAt: "2026-11-11T09:00:00Z",
    programIds: [],
    thumbnail: [],
    exports: 0,
    scoreKey: "k/score",
    audioFileId: null,
    audioKey: null,
    infoMapKey: "k/info-map.json",
    audioPeaks: null,
    parseJobId: null,
    sync: null,
    display: null,
    motifs: null,
    ...overrides,
  };
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  api.getProject.mockResolvedValue(dto());
  api.fetchInfoMap.mockResolvedValue(infoMap);
  api.getProjectUrls.mockResolvedValue({ score: "s", audio: null, infoMap: "i", expiresInSeconds: 900 });
  api.saveDisplay.mockImplementation(async (_id: string, display: DisplaySettings) => dto({ display }));
  api.updateProject.mockImplementation(async (_id: string, patch: Partial<ProjectDto>) => dto(patch));
  useProject.setState({ projectId: null, status: "idle", summary: null, infoMap: null, display: null, sync: null, dirty: false, savedAt: null });
  await useProject.getState().load("p1");
});

afterEach(() => {
  vi.useRealTimers();
});

const s = () => useProject.getState();

const groupOf = (id: string) => resolveGroups(infoMap.instruments, s().display!).groupOf[id];

describe("color groups", () => {
  it("making a group moves its parts in, gives it a free color, and is one undo step", () => {
    const id = s().createGroup("Melody", ["P1", "P3"])!;
    expect(groupOf("P1")).toBe(id);
    expect(groupOf("P3")).toBe(id);
    expect(groupOf("P2")).toBe("sec-strings");
    const g = s().display!.groups!.find((x) => x.id === id)!;
    expect(g.name).toBe("Melody");
    expect(g.rule.hue.by).toBe("instrument");
    // not one of the colors already in use
    const used = s().display!.groups!.filter((x) => x.id !== id).map((x) => x.rule.hue.base);
    expect(used).not.toContain(g.rule.hue.base);
    s().undo();
    expect(s().display!.groups).toBeUndefined();
    expect(groupOf("P1")).toBe("sec-strings");
  });

  it("a group can't be renamed to a name another group has (trimmed, any case)", () => {
    const id = s().createGroup("Melody", ["P1"])!;
    const name = () => s().display!.groups!.find((x) => x.id === id)!.name;
    expect(s().renameGroup(id, " strings ")).toBe(false);
    expect(name()).toBe("Melody");
    expect(s().renameGroup(id, "   ")).toBe(false);
    expect(s().renameGroup(id, " Tune ")).toBe(true);
    expect(name()).toBe("Tune");
    // its own name in another case is fine
    expect(s().renameGroup(id, "TUNE")).toBe(true);
    expect(name()).toBe("TUNE");
  });

  it("an unnamed new group takes the lowest free number, never a name still in use", () => {
    const a = s().createGroup("", [])!;
    const b = s().createGroup("", [])!;
    const names = () => s().display!.groups!.filter((g) => !g.section).map((g) => g.name);
    expect(names()).toEqual(["Group 1", "Group 2"]);
    s().deleteGroup(a);
    s().createGroup("", []);
    expect(names()).toEqual(["Group 2", "Group 1"]);
    void b;
  });

  it("deleting a group sends its parts back to their sections", () => {
    const id = s().createGroup("Melody", ["P1", "P3"])!;
    s().deleteGroup(id);
    expect(groupOf("P1")).toBe("sec-strings");
    expect(groupOf("P3")).toBe("sec-woodwinds");
    expect(s().display!.groups!.some((g) => g.id === id)).toBe(false);
  });

  it("a section color edit follows into its saved group; Reset all colors drops the groups", () => {
    s().createGroup("Melody", ["P3"]);
    s().setSectionColor("Strings", "#123456");
    expect(partColor(infoMap, s().display!, "P1")).toBe("#123456");
    s().resetColors();
    expect(s().display!.groups).toBeUndefined();
    expect(groupOf("P3")).toBe("sec-woodwinds");
  });

  it("a rule that isn't the written dynamic gets a legend line; the default doesn't", () => {
    expect(legendNotes(infoMap, s().display!, 0)).toEqual([]);
    const id = s().createGroup("Melody", ["P1"])!;
    const g = s().display!.groups!.find((x) => x.id === id)!;
    s().setGroupRule(id, { ...g.rule, hue: { ...g.rule.hue, by: "pitch", spread: 30 }, brightness: { by: "none", from: 0.6, to: 0.6 } });
    expect(legendNotes(infoMap, s().display!, 0)).toEqual(["Melody: Vln. I; color follows pitch (low → high); brightness fixed, not the dynamic"]);
  });
});

describe("palettes (ADR 0034)", () => {
  it("apply to the groups in order, repeating, turning set ends; one undo step", async () => {
    const { hueFromEnds, hexToLch, hueDistance } = await import("@/lib/visualizer/glow/color-rule");
    const strings = () => s().display!.groups?.find((g) => g.section === "Strings") ?? resolveGroups(infoMap.instruments, s().display!).groups.find((g) => g.section === "Strings")!;
    s().setGroupRule(strings().id, { ...strings().rule, hue: hueFromEnds({ ...strings().rule.hue, by: "pitch" }, "#204080", "#8040a0") });
    const before = s().display!;
    const width = hueDistance(hexToLch(strings().rule.hue.low!)[2], hexToLch(strings().rule.hue.high!)[2]);
    s().applyPalette(["#ff0000", "#00aa00"]);
    const groups = s().display!.groups!;
    expect(groups.map((g) => g.rule.hue.base)).toEqual(groups.map((_, i) => ["#ff0000", "#00aa00"][i % 2]));
    expect(s().display!.sectionColors.Strings).toBe(strings().rule.hue.base);
    const h = strings().rule.hue;
    expect(hueDistance(hexToLch(h.low!)[2], hexToLch(h.high!)[2])).toBeCloseTo(width, 0);
    s().undo();
    expect(s().display).toEqual(before);
  });
});

describe("transforms", () => {
  it("are saved in the display, named in order, edited and removed with undo", () => {
    const a = s().addTransform(0, 1)!;
    const b = s().addTransform(0.5, 2)!;
    expect(s().display!.transforms!.map((t) => t.name)).toEqual(["Transform 1", "Transform 2"]);
    s().updateTransform(a, { combine: "add", shift: { hue: 30, saturation: 0, brightness: 0 } });
    expect(legendNotes(infoMap, s().display!, 0.5)).toEqual(["Transform 1: color turned +30°"]);
    expect(legendNotes(infoMap, s().display!, 1.5)).toEqual([]);
    s().removeTransform(b);
    expect(s().display!.transforms!.map((t) => t.id)).toEqual([a]);
    s().undo();
    expect(s().display!.transforms!.map((t) => t.id)).toEqual([a, b]);
  });

  it("whole-piece movement keeps defaults for what isn't set", () => {
    s().setMovement({ pull: { x: 0.5, y: 0.5, strength: 0.4 } });
    expect(s().display!.movement).toEqual({ shake: 1, together: 1, pull: { x: 0.5, y: 0.5, strength: 0.4 } });
  });
});

describe("review fixes", () => {
  it("deleting a group drops it from transform targets; ungrouping is one step even if the section group was deleted", () => {
    const g = s().createGroup("Melody", ["P1"])!;
    const t = s().addTransform(0, 1)!;
    s().updateTransform(t, { targets: { kind: "groups", ids: [g, "sec-strings"] } });
    s().deleteGroup(g);
    expect(s().display!.transforms![0].targets).toEqual({ kind: "groups", ids: ["sec-strings"] });

    const m = s().createGroup("Pair", ["P1", "P2"])!;
    s().deleteGroup("sec-strings");
    s().ungroupParts(["P1", "P2"]);
    expect(groupOf("P1")).toBe("sec-strings");
    expect(groupOf("P2")).toBe("sec-strings");
    s().undo();
    expect(groupOf("P1")).toBe(m);
  });

  it("fades are kept within what the server accepts", () => {
    const t = s().addTransform(0, 2000)!;
    s().updateTransform(t, { fadeIn: 750, fadeOut: -3 });
    expect(s().display!.transforms![0]).toMatchObject({ fadeIn: 600, fadeOut: 0 });
  });

  it("a transform that sets one color says so; a made group names its parts", () => {
    const g = s().createGroup("Solo", ["P3"])!;
    const t = s().addTransform(0, 1)!;
    s().updateTransform(t, { combine: "replace", rule: { hue: { base: "#ff0000", by: "none", spread: 0 } } });
    expect(legendNotes(infoMap, s().display!, 0.5)).toEqual(["Solo: Fl. I", "Transform 1: color changed"]);
    void g;
  });
});


describe("transform layers (ADR 0032, 0033)", () => {
  const ids = () => s().display!.transforms!.map((t) => t.id);
  const names = () => s().display!.transforms!.map((t) => t.name);

  it("a new layer and its first edits are one undo step until it is deselected", () => {
    s().setGlowScale(1.1);
    const t = s().addTransform(0, 1)!;
    s().updateTransform(t, { combine: "add" });
    s().updateTransform(t, { name: "Swell" });
    s().beginGesture();
    s().updateTransform(t, { start: 0.5, end: 1.5 });
    s().updateTransform(t, { start: 0.6, end: 1.6 });
    s().endGesture();
    s().updateTransform(t, { invert: true });
    // one undo removes the transform and everything done to it
    s().undo();
    expect(s().display!.transforms ?? []).toEqual([]);
    expect(s().display!.glowScale).toBe(1.1);
  });

  it("deselecting, or any other edit, closes the step", () => {
    const t = s().addTransform(0, 1)!;
    s().endLayerSession();
    s().updateTransform(t, { name: "Later" });
    s().undo();
    expect(names()).toEqual(["Transform 1"]);

    const u = s().addTransform(1, 2)!;
    s().setGlowScale(1.2);
    s().updateTransform(u, { name: "After" });
    s().undo();
    expect(names()).toEqual(["Transform 1", "Transform 2"]);
    // endLayerSession(keep) keeps the session of the layer still selected
    const v = s().addTransform(2, 3)!;
    s().endLayerSession(v);
    s().updateTransform(v, { name: "V" });
    s().undo();
    expect(ids()).not.toContain(v);
  });

  it("cancelling a drag during the session puts the clip back and keeps the layer", () => {
    const t = s().addTransform(0, 1)!;
    s().beginGesture();
    s().updateTransform(t, { start: 0.5, end: 1.5 });
    s().cancelGesture();
    expect(s().display!.transforms![0]).toMatchObject({ id: t, start: 0, end: 1 });
    expect(s().canUndo).toBe(true);
  });

  const layers = () => s().display!.layers!.map((l) => l.id);
  const layerOfT = (id: string) => s().display!.transforms!.find((t) => t.id === id)!.layer;

  it("a transform goes on the top layer when it's free there, else on a new layer on top (ADR 0033)", () => {
    const a = s().addTransform(0, 1)!;
    const b = s().addTransform(1, 2)!;
    expect(layers()).toHaveLength(1);
    expect(layerOfT(a)).toBe(layerOfT(b));
    const c = s().addTransform(0.5, 1.5)!;
    expect(layers()).toHaveLength(2);
    expect(layerOfT(c)).toBe(layers()[1]);
    // a chosen layer is used when it's free there
    const d = s().addTransform(1.5, 2, layers()[1])!;
    expect(layerOfT(d)).toBe(layers()[1]);
  });

  it("transforms on one layer never overlap: such an edit is refused", () => {
    const a = s().addTransform(0, 1)!;
    const b = s().addTransform(1, 2)!;
    s().updateTransform(b, { start: 0.5 });
    expect(s().display!.transforms!.find((t) => t.id === b)!.start).toBe(1);
    s().updateTransform(a, { end: 1 });
    // to another layer: only where it's free
    const l2 = s().addLayer()!;
    s().updateTransform(b, { layer: l2 });
    expect(layerOfT(b)).toBe(l2);
    s().updateTransform(b, { start: 0.5 });
    expect(s().display!.transforms!.find((t) => t.id === b)!.start).toBe(0.5);
  });

  it("layers: order, on/off, opacity, delete with their transforms; a new layer is one undo step", () => {
    const a = s().addTransform(0, 1)!;
    const l1 = layers()[0];
    s().endLayerSession();
    const l2 = s().addLayer()!;
    s().updateLayer(l2, { name: "Glow" });
    s().undo();
    expect(layers()).toEqual([l1]);
    const l3 = s().addLayer()!;
    s().endLayerSession();
    s().moveLayer(l3, 0);
    expect(layers()).toEqual([l3, l1]);
    s().updateLayer(l1, { enabled: false, opacity: 0.4 });
    expect(s().display!.layers!.find((l) => l.id === l1)).toMatchObject({ enabled: false, opacity: 0.4 });
    s().removeLayer(l1);
    expect(layers()).toEqual([l3]);
    expect(s().display!.transforms!.some((t) => t.id === a)).toBe(false);
  });

  it("duplicate, split and paste", () => {
    const a = s().addTransform(0, 1)!;
    s().endLayerSession();
    // room after it on its layer: there
    const c = s().duplicateTransform(a, 2)!;
    expect(s().display!.transforms!.find((t) => t.id === c)).toMatchObject({ start: 1, end: 2, name: "Transform 1 copy", layer: layerOfT(a) });
    // no room: the same bars one layer up
    const d = s().duplicateTransform(c, 2)!;
    expect(s().display!.transforms!.find((t) => t.id === d)).toMatchObject({ start: 1, end: 2 });
    expect(layerOfT(d)).toBe(layers()[1]);

    s().updateTransform(a, { fadeIn: 0.3, fadeOut: 0.3 });
    expect(s().splitTransform(a, 1)).toBeNull();
    const e = s().splitTransform(a, 0.5)!;
    const [first, second] = s().display!.transforms!.filter((t) => t.id === a || t.id === e);
    expect(first).toMatchObject({ start: 0, end: 0.5, fadeIn: 0.3, fadeOut: 0 });
    expect(second).toMatchObject({ start: 0.5, end: 1, fadeIn: 0, fadeOut: 0.3, name: "Transform 1 (2)", layer: layerOfT(a) });

    const src = s().display!.transforms![0];
    const pasted = s().pasteTransform({ ...src, targets: { kind: "groups", ids: ["gone"] } }, 1.5)!;
    expect(pasted.fellBack).toBe(true);
    expect(s().display!.transforms!.at(-1)).toMatchObject({ id: pasted.id, start: 1.5, end: 2, targets: { kind: "all" } }); // kept inside the piece (2 s)
    const ids = s().display!.transforms!.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("invert goes through updateTransform", () => {
    const t = s().addTransform(0, 1)!;
    s().updateTransform(t, { invert: true });
    expect(s().display!.transforms![0]).toMatchObject({ invert: true });
  });
});

describe("transform layers: review fixes (ADR 0032)", () => {
  it("with a part selected, T then edits are still one undo step", async () => {
    const { watchLayerSession } = await import("@/lib/editor/layer-actions");
    const { useEditor } = await import("@/lib/store/editor");
    const { useCustomizeUi } = await import("@/lib/store/customize-ui");
    const stop = watchLayerSession();
    try {
      useEditor.getState().select("P1");
      const t = s().addTransform(0, 1)!;
      // what the Timeline's selectClip does: deselect the part, then show the layer
      useEditor.getState().select(null);
      useCustomizeUi.getState().setContext({ kind: "transform", id: t });
      s().updateTransform(t, { combine: "add" });
      s().updateTransform(t, { invert: true });
      s().undo();
      expect(s().display!.transforms ?? []).toEqual([]);
      // selecting a part closes it
      const u = s().addTransform(0, 1)!;
      useCustomizeUi.getState().setContext({ kind: "transform", id: u });
      useEditor.getState().select("P2");
      s().updateTransform(u, { name: "Later" });
      s().undo();
      expect(s().display!.transforms!.map((x) => x.id)).toEqual([u]);
    } finally {
      stop();
      useCustomizeUi.getState().setContext({ kind: "global" });
    }
  });

  it("a drag left open can't cancel the next drag's undo step", async () => {
    const { beginDrag, cancelActiveDrag, startGestureDrag } = await import("@/lib/editor/drag");
    const t = s().addTransform(0, 1)!;
    s().endLayerSession();
    const stale = vi.fn();
    beginDrag({ cancel: stale }); // its element went away; never ended
    const end = startGestureDrag();
    s().updateTransform(t, { start: 0.5 });
    s().updateTransform(t, { start: 0.6 });
    end();
    expect(stale).toHaveBeenCalledTimes(1);
    expect(s().display!.transforms![0].start).toBe(0.6);
    s().undo();
    expect(s().display!.transforms![0].start).toBe(0);
    expect(cancelActiveDrag()).toBe(false);
  });

  it("a drag cancelled with a full history gives back the oldest step", async () => {
    const { startGestureDrag, cancelActiveDrag } = await import("@/lib/editor/drag");
    const { HISTORY_LIMIT } = await import("@/lib/store/project");
    for (let i = 0; i < HISTORY_LIMIT; i++) s().setGlowScale(1 + (i + 1) / 1000);
    startGestureDrag();
    s().setGlowScale(2);
    cancelActiveDrag();
    let n = 0;
    while (s().canUndo) {
      s().undo();
      n++;
    }
    expect(n).toBe(HISTORY_LIMIT);
    expect(s().display!.glowScale).toBe(1);
  });

  it("paste stays inside the piece", () => {
    const t = s().addTransform(0, 1.5)!;
    const src = s().display!.transforms!.find((x) => x.id === t)!;
    const r = s().pasteTransform(src, 1.8)!;
    const pasted = s().display!.transforms!.find((x) => x.id === r.id)!;
    expect(pasted.end).toBeLessThanOrEqual(2);
    expect(pasted.end - pasted.start).toBeCloseTo(1.5);
  });
});
