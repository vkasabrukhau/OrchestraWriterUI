import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DisplaySettings } from "@/shared/project-file";
import { DEFAULT_SECTION_COLORS } from "@/shared/sections";
import { MOTIF, filler, makeInfoMap, place } from "../../../tests/unit/motifs/helpers";

const { api } = vi.hoisted(() => ({ api: { saveDisplay: vi.fn(async () => null), saveMotifs: vi.fn(async () => null) } }));
vi.mock("@/lib/api", () => ({
  api,
  API_MOCK: false,
  onAuthRequired: () => () => {},
  errorMessage: (_e: unknown, f: string) => f,
}));
vi.mock("@/lib/audio", () => ({ peaksFromInfoMap: () => [] }));

import { useProject } from "@/lib/store/project";
import { useMotifUi } from "@/lib/store/motifs";
import { useEditor } from "@/lib/store/editor";
import { usePlayback } from "@/lib/store/playback";
import { useCustomizeUi } from "@/lib/store/customize-ui";
import { EffectsRows } from "./timeline/EffectsRows";
import { MotifsPanel } from "./MotifsPanel";

const infoMap = makeInfoMap([
  { id: "Fl", name: "Flute", section: "Woodwinds", notes: [...place(MOTIF, 72, 0), ...filler(61, 72, 7, 10), ...place(MOTIF, 74, 20), ...place(MOTIF, 70, 30)] },
  { id: "Vc", name: "Cello", notes: [...filler(62, 48, 0, 20), ...place(MOTIF, 48, 40)] },
]);

const display: DisplaySettings = {
  visibleParts: ["Fl", "Vc"],
  positions: { Fl: { x: 0.4, y: 0.4 }, Vc: { x: 0.6, y: 0.6 } },
  colors: {},
  sectionColors: { ...DEFAULT_SECTION_COLORS },
  sections: {},
  showLabels: true,
  labelMode: "sections",
  reducedMotion: false,
  glowScale: 1,
};

beforeEach(() => {
  vi.clearAllMocks();
  useMotifUi.getState().reset();
  useEditor.setState({ selectedId: null });
  useCustomizeUi.setState({ range: null });
  useProject.setState({ projectId: "p1", status: "ready", infoMap, display, sync: null, motifs: null, dirty: false });
});

function openMotifsTab() {
  render(<MotifsPanel infoMap={infoMap} />);
  return screen.getByRole("group", { name: "Motifs" });
}

describe("Motifs tab", () => {
  it("finds motifs, keeps one, deletes it and restores it", async () => {
    const panel = openMotifsTab();
    expect(within(panel).getByText(/No motifs yet/)).toBeInTheDocument();

    fireEvent.click(within(panel).getByRole("button", { name: "Find motifs" }));
    const item = await within(panel).findByRole("button", { name: /Motif A/ });
    // the first suggestion is opened (and outlined on the lanes)
    expect(item).toHaveAttribute("aria-expanded", "true");
    expect(within(item).getByText("Suggested")).toBeInTheDocument();

    fireEvent.click(within(panel).getByRole("button", { name: "Keep" }));
    expect(within(item).getByText("Kept")).toBeInTheDocument();
    expect(useProject.getState().motifs?.motifs[0].status).toBe("accepted");

    fireEvent.click(within(panel).getByRole("button", { name: "Delete" }));
    expect(within(panel).queryByRole("button", { name: /Motif A/ })).toBeNull();
    fireEvent.click(within(panel).getByRole("button", { name: "Deleted (1)" }));
    fireEvent.click(within(panel).getByRole("button", { name: "Restore" }));
    expect(within(panel).getByRole("button", { name: /Motif A/ })).toBeInTheDocument();
    expect(useProject.getState().motifs?.motifs[0].status).toBe("suggested");
  });

  it("renames a motif and rejects one of its passages", async () => {
    const panel = openMotifsTab();
    fireEvent.click(within(panel).getByRole("button", { name: "Find motifs" }));
    await within(panel).findByRole("button", { name: /Motif A/ });

    const name = within(panel).getByLabelText("Name");
    fireEvent.change(name, { target: { value: "Horn call" } });
    fireEvent.keyDown(name, { key: "Enter" });
    expect(within(panel).getByRole("button", { name: /Horn call/ })).toBeInTheDocument();

    const passages = within(panel).getByRole("list", { name: "Where Horn call plays" });
    const first = within(passages).getAllByRole("button", { name: /Not this one/ })[0];
    fireEvent.click(first);
    expect(useProject.getState().motifs?.motifs[0].occurrences.some((o) => o.status === "rejected")).toBe(true);
    expect(within(passages).getAllByRole("button", { name: /Put back/ })).toHaveLength(1);
  });

  it("finds passages like the picked bars", () => {
    const panel = openMotifsTab();
    fireEvent.change(within(panel).getByLabelText("Part"), { target: { value: "Fl" } });
    const to = within(panel).getByLabelText("To bar");
    fireEvent.change(to, { target: { value: "2" } });
    fireEvent.blur(to);
    fireEvent.click(within(panel).getByRole("button", { name: "Find similar" }));
    const item = within(panel).getByRole("button", { name: /Motif A/ });
    expect(within(item).getByText("Kept")).toBeInTheDocument();
    expect(within(item).getByText(/Flute, Cello/)).toBeInTheDocument();
  });
});

describe("motifs on the Timeline (ADR 0039)", () => {
  it("outlines the open motif's passages, plays from one, and finds similar from the marked bars", async () => {
    const panel = openMotifsTab();
    fireEvent.click(within(panel).getByRole("button", { name: "Find motifs" }));
    await within(panel).findByRole("button", { name: /Motif A/ });
    const active = useProject.getState().motifs!.motifs.find((m) => m.id === useMotifUi.getState().activeId)!;

    render(<EffectsRows infoMap={infoMap} view={{ t0: 0, t1: infoMap.duration }} width={1000} />);
    const row = await screen.findByRole("list", { name: `Passages of ${active.name}` });
    const shown = active.occurrences.filter((o) => o.status !== "rejected");
    expect(within(row).getAllByRole("listitem")).toHaveLength(shown.length);

    // clicking a passage plays from it
    const seek = vi.spyOn(usePlayback.getState(), "seek");
    usePlayback.setState({ seek });
    fireEvent.click(within(row).getAllByRole("listitem")[0]);
    expect(seek).toHaveBeenCalledTimes(1);

    // bars 1–2 marked on the Timeline (a range ends on a bar line)
    const m = infoMap.measures;
    useCustomizeUi.setState({ range: { start: m[0].startTime, end: m[2].startTime } });
    fireEvent.click(await within(panel).findByRole("button", { name: "Use marked bars" }));
    expect(useMotifUi.getState().selection).toMatchObject({ fromBar: 1, toBar: 2 });
  });
});
