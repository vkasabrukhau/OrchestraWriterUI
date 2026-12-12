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
import { arrangementPositions } from "@/lib/visualizer/arrangements";
import { defaultPositions } from "@/lib/visualizer/seating";
import { partsListModel } from "@/lib/editor/parts-list";

/**
 * The Customize Editor panel's actions (ADR 0029): the parts list model,
 * Solo that gives back the earlier set, and Reset that returns to the chosen
 * arrangement.
 */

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
const visible = () => [...s().display!.visibleParts].sort();

describe("partsListModel", () => {
  it("groups parts by color group, one per section to start, in seating order with shown counts", () => {
    s().setVisible("P2", false);
    const groups = partsListModel(infoMap, s().display!);
    expect(groups.map((g) => g.name)).toEqual(["Strings", "Woodwinds", "Other"]);
    expect(groups[0]).toMatchObject({ section: "Strings", shown: 1, total: 2 });
    expect(groups[0].parts).toEqual([
      { id: "P1", name: "Violin I", visible: true },
      { id: "P2", name: "Viola", visible: false },
    ]);
  });

  it("follows a part moved to another section", () => {
    s().setPartSection("P4", "Strings");
    const groups = partsListModel(infoMap, s().display!);
    expect(groups.map((g) => g.name)).toEqual(["Strings", "Woodwinds"]);
    expect(groups[0].parts.map((p) => p.id)).toEqual(["P1", "P2", "P4"]);
  });

  it("lists a new group with its parts, and the part leaves its section's group", () => {
    const id = s().createGroup("Melody", ["P1", "P3"])!;
    const groups = partsListModel(infoMap, s().display!);
    // Woodwinds' only part moved out, so its emptied section group drops out of the list
    expect(groups.map((g) => g.name)).toEqual(["Strings", "Other", "Melody"]);
    expect(groups[0].parts.map((p) => p.id)).toEqual(["P2"]);
    const melody = groups.find((g) => g.id === id)!;
    expect(melody.section).toBeUndefined();
    expect(melody.parts.map((p) => p.id)).toEqual(["P1", "P3"]);
    // taking Flûte back out of Melody brings Woodwinds back
    s().ungroupParts(["P3"]);
    expect(partsListModel(infoMap, s().display!).map((g) => g.name)).toEqual(["Strings", "Woodwinds", "Other", "Melody"]);
  });

  it("keeps an empty custom group listed so parts can be moved into it, but not while searching", () => {
    const id = s().createGroup("Empty", [])!;
    expect(partsListModel(infoMap, s().display!).find((g) => g.id === id)).toMatchObject({ total: 0, parts: [] });
    expect(partsListModel(infoMap, s().display!, "viol").some((g) => g.id === id)).toBe(false);
  });

  it("searches names without case or accents, or a whole group by its name, and keeps the group's counts", () => {
    s().setVisible("P2", false);
    const byName = partsListModel(infoMap, s().display!, "  FLUTE ");
    expect(byName.map((g) => g.name)).toEqual(["Woodwinds"]);
    expect(byName[0].parts.map((p) => p.id)).toEqual(["P3"]);
    const byGroup = partsListModel(infoMap, s().display!, "string");
    expect(byGroup[0].parts.map((p) => p.id)).toEqual(["P1", "P2"]);
    const one = partsListModel(infoMap, s().display!, "viol");
    expect(one[0]).toMatchObject({ shown: 1, total: 2 });
    expect(partsListModel(infoMap, s().display!, "tuba")).toEqual([]);
  });
});

describe("setPartsVisible", () => {
  it("shows or hides a set of parts in one undo step", () => {
    s().setPartsVisible(["P1", "P2"], false);
    expect(visible()).toEqual(["P3", "P4"]);
    s().undo();
    expect(visible()).toEqual(["P1", "P2", "P3", "P4"]);
  });
});

describe("solo", () => {
  it("ending a solo brings back the parts shown before it, not every part", () => {
    s().setVisible("P4", false);
    s().soloPart("P1");
    expect(visible()).toEqual(["P1"]);
    s().soloPart("P1");
    expect(visible()).toEqual(["P1", "P2", "P3"]);
  });

  it("shows every part when there is nothing to give back", () => {
    s().setVisible("P2", false);
    s().setVisible("P3", false);
    s().setVisible("P4", false);
    // only P1 is shown already: "solo" of it is an un-solo with no earlier set
    s().soloPart("P1");
    expect(visible()).toEqual(["P1", "P2", "P3", "P4"]);
  });

  it("soloing another part from a solo still ends on the set from before the first", () => {
    s().setVisible("P4", false);
    s().soloPart("P1");
    s().soloPart("P3");
    expect(visible()).toEqual(["P3"]);
    s().soloPart("P3");
    expect(visible()).toEqual(["P1", "P2", "P3"]);
  });

  it("after undoing back into a solo, ending it again gives the same set back", () => {
    s().setVisible("P4", false);
    s().soloPart("P1");
    s().soloPart("P1");
    s().undo();
    expect(visible()).toEqual(["P1"]);
    s().soloPart("P1");
    expect(visible()).toEqual(["P1", "P2", "P3"]);
  });

  it("is one undo step each way", () => {
    s().setVisible("P4", false);
    s().soloPart("P3");
    s().undo();
    expect(visible()).toEqual(["P1", "P2", "P3"]);
  });
});

describe("reset", () => {
  it("returns positions to the chosen arrangement, not the default seating", () => {
    const d = s().display!;
    s().applyArrangement("string-orchestra", d.positions);
    s().finishSetup({ style: "standard", preset: "string-orchestra" });
    const chosen = s().display!.positions;
    s().setPosition("P1", { x: 0.9, y: 0.2 });
    s().setPosition("P3", { x: 0.1, y: 0.8 });
    s().resetPositions();
    const base = defaultPositions(infoMap.instruments, s().display!.sections);
    // the preset really differs from the default seating, or this test proves nothing
    expect(chosen.P1).not.toEqual(base.P1);
    expect(s().display!.positions).toEqual(arrangementPositions("string-orchestra", infoMap.instruments, s().display!.sections, base));
    expect(s().display!.positions.P1).toEqual(chosen.P1);
  });

  it("still resets to the chosen arrangement after setup is confirmed again on Original seating", () => {
    s().applyArrangement("string-orchestra", s().display!.positions);
    s().finishSetup({ style: "standard", preset: "string-orchestra" });
    const chosen = s().display!.positions;
    // what ArrangementSetup's Confirm sends when it was reopened and left on "Original seating"
    s().finishSetup({});
    expect(s().display!.layout?.preset).toBe("string-orchestra");
    s().setPosition("P1", { x: 0.9, y: 0.2 });
    s().resetPositions();
    expect(s().display!.positions.P1).toEqual(chosen.P1);
  });

  it("resets one part to its seat in the chosen arrangement", () => {
    s().applyArrangement("string-orchestra", s().display!.positions);
    s().finishSetup({ style: "standard", preset: "string-orchestra" });
    const seat = s().display!.positions.P2;
    s().setPosition("P2", { x: 0.5, y: 0.5 });
    s().resetPart("P2");
    expect(s().display!.positions.P2).toEqual(seat);
  });
});
