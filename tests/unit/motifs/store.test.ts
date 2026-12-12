import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectDto } from "@/shared/api";
import { emptyMotifMap, findSimilar, type MotifMap } from "@/shared/motifs";
import { MOTIF, filler, makeInfoMap, place } from "./helpers";

const { api } = vi.hoisted(() => ({
  api: {
    getProject: vi.fn(),
    fetchInfoMap: vi.fn(),
    getProjectUrls: vi.fn(),
    saveDisplay: vi.fn(),
    saveSync: vi.fn(),
    saveMotifs: vi.fn(),
    updateProject: vi.fn(),
  },
}));

vi.mock("@/lib/api", () => ({
  api,
  API_MOCK: false,
  onAuthRequired: () => () => {},
  errorMessage: (e: unknown, f: string) => (e instanceof Error ? e.message : f),
}));
vi.mock("@/lib/audio", () => ({ peaksFromInfoMap: () => [0.3] }));

import { MOTIFS_SAVE_DEBOUNCE_MS, useProject } from "@/lib/store/project";
import { findMotifs, findSimilarToSelection, useMotifUi } from "@/lib/store/motifs";

const infoMap = makeInfoMap([
  { id: "Fl", name: "Flute", section: "Woodwinds", notes: [...place(MOTIF, 72, 0), ...filler(51, 72, 7, 10), ...place(MOTIF, 74, 20), ...place(MOTIF, 70, 30)] },
  { id: "Vc", name: "Cello", notes: [...filler(52, 48, 0, 20), ...place(MOTIF, 48, 40)] },
]);

function dto(overrides: Partial<ProjectDto> = {}): ProjectDto {
  return {
    id: "p1",
    title: "Test",
    composer: "",
    movement: "",
    parts: 2,
    measures: infoMap.measures.length,
    durationSec: infoMap.duration,
    hasRecording: false,
    scoreName: "s.musicxml",
    stage: "customize",
    status: "ready",
    updatedAt: "2026-11-19T10:00:00Z",
    createdAt: "2026-11-19T09:00:00Z",
    programIds: [],
    thumbnail: [],
    exports: 0,
    scoreKey: "k",
    audioFileId: null,
    audioKey: null,
    infoMapKey: "im",
    audioPeaks: null,
    parseJobId: null,
    sync: null,
    display: null,
    motifs: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  api.getProject.mockResolvedValue(dto());
  api.fetchInfoMap.mockResolvedValue(infoMap);
  api.saveDisplay.mockImplementation(async (_id: string, display) => dto({ display }));
  api.saveMotifs.mockImplementation(async (_id: string, motifs: MotifMap) => dto({ motifs, updatedAt: "2026-11-19T10:05:00Z" }));
  useProject.setState({ projectId: null, status: "idle", summary: null, infoMap: null, display: null, sync: null, motifs: null, dirty: false, savedAt: null });
  useMotifUi.getState().reset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("motifs in the project store", () => {
  it("loads saved motifs with the project", async () => {
    const motif = findSimilar(infoMap, { partId: "Fl", startTime: 0, endTime: 6 })!;
    const motifs = { ...emptyMotifMap(), motifs: [motif] };
    api.getProject.mockResolvedValue(dto({ motifs }));
    await useProject.getState().load("p1");
    expect(useProject.getState().motifs).toEqual(motifs);
  });

  it("starts from an empty map and autosaves edits after a debounce", async () => {
    await useProject.getState().load("p1");
    expect(useProject.getState().motifs).toBeNull();

    useProject.getState().updateMotifs((m) => ({ ...m, params: { ...m.params, threshold: 0.9 } }));
    expect(useProject.getState().motifs?.params.threshold).toBe(0.9);
    expect(useProject.getState().dirty).toBe(true);
    expect(api.saveMotifs).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(MOTIFS_SAVE_DEBOUNCE_MS);
    expect(api.saveMotifs).toHaveBeenCalledTimes(1);
    expect(api.saveMotifs.mock.calls[0][1].params.threshold).toBe(0.9);
    expect(useProject.getState().dirty).toBe(false);
    expect(useProject.getState().savedAt).toBe("2026-11-19T10:05:00Z");
  });

  it("does nothing before a score is loaded", () => {
    useProject.getState().updateMotifs((m) => m);
    expect(useProject.getState().motifs).toBeNull();
    expect(useProject.getState().dirty).toBe(false);
  });

  it("keeps local motif edits over the server copy while a save is pending", async () => {
    await useProject.getState().load("p1");
    useProject.getState().updateMotifs((m) => ({ ...m, params: { ...m.params, threshold: 0.7 } }));
    api.getProject.mockResolvedValue(dto({ motifs: emptyMotifMap() }));
    await useProject.getState().refresh();
    expect(useProject.getState().motifs?.params.threshold).toBe(0.7);
  });
});

describe("motif actions", () => {
  it("finds motifs (main thread without Worker), outlines the first and saves", async () => {
    await useProject.getState().load("p1");
    await findMotifs();
    const map = useProject.getState().motifs!;
    expect(map.motifs.length).toBeGreaterThan(0);
    expect(map.motifs.every((m) => m.status === "suggested" && m.name.startsWith("Motif "))).toBe(true);
    expect(useMotifUi.getState().activeId).toBe(map.motifs[0].id);
    expect(useMotifUi.getState().busy).toBe(false);
    await vi.advanceTimersByTimeAsync(MOTIFS_SAVE_DEBOUNCE_MS);
    expect(api.saveMotifs).toHaveBeenCalledTimes(1);
  });

  it("finds passages like a picked bar range and adds them as the user's motif", async () => {
    await useProject.getState().load("p1");
    const motif = findSimilarToSelection({ partId: "Fl", fromBar: 1, toBar: 2 })!;
    expect(motif.source).toBe("user");
    expect(useProject.getState().motifs?.motifs.map((m) => m.id)).toEqual([motif.id]);
    expect(useMotifUi.getState().activeId).toBe(motif.id);
    expect(motif.occurrences.some((o) => o.partId === "Vc")).toBe(true);
  });

  it("explains a selection with too few notes", async () => {
    const sparse = makeInfoMap([{ id: "Tb", notes: [[40, 0, 8]] }]);
    api.fetchInfoMap.mockResolvedValue(sparse);
    await useProject.getState().load("p1");
    expect(findSimilarToSelection({ partId: "Tb", fromBar: 1, toBar: 2 })).toBeNull();
    expect(useMotifUi.getState().error).toMatch(/at least three notes/);
    expect(useProject.getState().motifs).toBeNull();
  });

  it("opens the Motifs tab when bars are picked on a lane", () => {
    useMotifUi.getState().setSelecting(true);
    useMotifUi.getState().setSelection({ partId: "Fl", fromBar: 2, toBar: 3 });
    expect(useMotifUi.getState()).toMatchObject({ tab: "motifs", selecting: false, selection: { partId: "Fl", fromBar: 2, toBar: 3 } });
  });
});
