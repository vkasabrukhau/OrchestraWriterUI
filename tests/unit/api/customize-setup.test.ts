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

const infoMap: InfoMap = {
  instruments: [
    { id: "P1", name: "Violin I", shortName: "Vln. I", section: "Strings", notes: [] },
    { id: "P2", name: "Flute I", shortName: "Fl. I", section: "Woodwinds", notes: [] },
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
    parts: 2,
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
  api.saveDisplay.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
});

const s = () => useProject.getState();

/** What Arrangement does (ADR 0027): one gesture for its whole visit. */
describe("Customize setup history", () => {
  it("a new project starts with setup not confirmed", () => {
    expect(s().display!.layout).toMatchObject({ style: "standard", confirmed: false });
  });

  it("Confirm records one undo step for every preset click and drag", () => {
    const before = s().display!.positions;
    s().beginGesture();
    s().applyArrangement("chamber-group", before);
    s().setPosition("P1", { x: 0.2, y: 0.4 });
    s().applyArrangement("small-ensemble", before);
    s().setPosition("P2", { x: 0.7, y: 0.4 });
    s().endGesture();
    s().finishSetup({ preset: "small-ensemble" });
    expect(s().display!.layout).toEqual({ style: "standard", preset: "small-ensemble", confirmed: true });
    s().undo();
    expect(s().display!.positions).toEqual(before);
    expect(s().canUndo).toBe(false);
  });

  it("undo after Confirm never reopens setup", () => {
    s().beginGesture();
    s().applyArrangement("chamber-group", s().display!.positions);
    s().endGesture();
    s().finishSetup();
    s().undo();
    expect(s().display!.layout?.confirmed).toBe(true);
    s().redo();
    expect(s().display!.layout?.confirmed).toBe(true);
  });

  it("Back (cancelGesture) restores the positions and leaves no undo step", () => {
    s().setGlowScale(1.2);
    const before = s().display!;
    s().beginGesture();
    s().applyArrangement("chamber-group", before.positions);
    s().setPosition("P1", { x: 0.2, y: 0.4 });
    s().cancelGesture();
    expect(s().display).toBe(before);
    expect(s().canUndo).toBe(true);
    s().undo();
    expect(s().display!.glowScale).toBe(1);
    expect(s().canUndo).toBe(false);
  });

  it("Back keeps the redo stack it found", () => {
    s().setGlowScale(1.2);
    s().undo();
    expect(s().canRedo).toBe(true);
    s().beginGesture();
    s().applyArrangement("chamber-group", s().display!.positions);
    expect(s().canRedo).toBe(false);
    s().cancelGesture();
    expect(s().canRedo).toBe(true);
    s().redo();
    expect(s().display!.glowScale).toBe(1.2);
  });

  it("cancelling with no edits changes nothing", () => {
    const before = s().display;
    s().beginGesture();
    s().cancelGesture();
    expect(s().display).toBe(before);
    expect(s().canUndo).toBe(false);
  });

  it("original restores the positions Arrangement opened with", () => {
    const opened = s().display!.positions;
    s().applyArrangement("chamber-group", opened);
    expect(s().display!.positions).not.toEqual(opened);
    s().applyArrangement("original", opened);
    expect(s().display!.positions).toEqual(opened);
  });
});
