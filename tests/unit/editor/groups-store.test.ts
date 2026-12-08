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

