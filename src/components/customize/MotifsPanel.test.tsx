import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
import { PartLanes } from "@/components/music/PartLanes";
import { Inspector } from "./Inspector";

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
  useEditor.setState({ selectedId: null, panels: { instruments: true, properties: true, lanes: true } });
  useProject.setState({ projectId: "p1", status: "ready", infoMap, display, sync: null, motifs: null, dirty: false });
});

function openMotifsTab() {
  render(<Inspector infoMap={infoMap} display={display} />);
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Motifs" }));
  fireEvent.click(screen.getByRole("tab", { name: "Motifs" }));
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

describe("part lanes with motifs", () => {
  it("outlines the active motif's passages and picks bars with the select tool", async () => {
    const panel = openMotifsTab();
    fireEvent.click(within(panel).getByRole("button", { name: "Find motifs" }));
    await within(panel).findByRole("button", { name: /Motif A/ });
    const active = useProject.getState().motifs!.motifs.find((m) => m.id === useMotifUi.getState().activeId)!;

    const { container } = render(<PartLanes infoMap={infoMap} display={display} selectedId={null} onSelect={() => {}} />);
    await waitFor(() => expect(container.querySelectorAll('rect[stroke="var(--ink)"]')).toHaveLength(active.occurrences.length));

    fireEvent.click(screen.getByRole("button", { name: "Select bars for Find similar" }));
    expect(useMotifUi.getState().selecting).toBe(true);
    const lanes = container.querySelector('[data-testid="part-lanes"] svg.cursor-crosshair') as SVGSVGElement;
    lanes.getBoundingClientRect = () => ({ left: 0, top: 0, right: 1000, bottom: 60, width: 1000, height: 60, x: 0, y: 0, toJSON: () => ({}) });
    // first lane row (strings first: Cello), from 0 s to just past 4 s → bars 1–2
    const pxPerSec = Number(lanes.getAttribute("width")) / infoMap.duration;
    fireEvent.pointerDown(lanes, { button: 0, clientX: 1, clientY: 5, pointerId: 1 });
    fireEvent.pointerMove(lanes, { clientX: 4.5 * pxPerSec, clientY: 5, pointerId: 1 });
    fireEvent.pointerUp(lanes, { clientX: 4.5 * pxPerSec, clientY: 5, pointerId: 1 });
    expect(useMotifUi.getState()).toMatchObject({ selecting: false, tab: "motifs", selection: { partId: "Vc", fromBar: 1, toBar: 2 } });
    // the browser's click after the drag does not move the playhead
    const seek = vi.spyOn(usePlayback.getState(), "seek");
    usePlayback.setState({ seek });
    fireEvent.click(lanes, { clientX: 4.5 * pxPerSec, clientY: 5 });
    expect(seek).not.toHaveBeenCalled();
    // a later plain click seeks again
    fireEvent.click(lanes, { clientX: 2 * pxPerSec, clientY: 5 });
    expect(seek).toHaveBeenCalledTimes(1);
  });
});
