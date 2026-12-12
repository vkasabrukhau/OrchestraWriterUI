import { render, fireEvent } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DisplaySettings } from "@/shared/project-file";
import { DEFAULT_SECTION_COLORS } from "@/shared/sections";

vi.mock("@/lib/api", () => ({
  api: { saveDisplay: vi.fn(async () => null) },
  onAuthRequired: () => () => {},
  errorMessage: (_e: unknown, f: string) => f,
}));
vi.mock("@/lib/audio", () => ({ peaksFromInfoMap: () => [] }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/projects/p1/customize" }));

import { PlaybackShortcuts } from "@/components/music/Transport";
import { Waveform } from "@/components/music/Waveform";
import { buildCommands, type CommandContext } from "@/lib/editor/commands";
import { useEditor, useEditorRequest } from "@/lib/store/editor";
import { usePlayback } from "@/lib/store/playback";
import { resetHistoryForTests, useProject } from "@/lib/store/project";
import { useEditorShortcuts } from "./useEditorCommands";

const display: DisplaySettings = {
  visibleParts: ["P1"],
  positions: { P1: { x: 0.5, y: 0.5 } },
  colors: {},
  sectionColors: { ...DEFAULT_SECTION_COLORS },
  sections: {},
  showLabels: true,
  labelMode: "sections",
  reducedMotion: false,
  glowScale: 1,
};

const save = vi.fn();
const toggleVisible = vi.fn();
const undo = vi.fn();

const layerAct = { duplicate: vi.fn(), copy: vi.fn(), paste: vi.fn(), split: vi.fn(), forward: vi.fn(), back: vi.fn(), toggle: vi.fn(), remove: vi.fn() };

function Harness({ extra = {} }: { extra?: Partial<CommandContext> }) {
  const act = new Proxy({ save, setVisible: toggleVisible, undo, layer: layerAct }, { get: (t: Record<string, unknown>, k: string) => (t[k] ??= vi.fn()) }) as unknown as CommandContext["act"];
  const commands = buildCommands({
    ready: true,
    dirty: false,
    canUndo: false,
    canRedo: false,
    selectedId: useEditor.getState().selectedId,
    selectedVisible: true,
    selectedHasColor: false,
    soloed: null,
    allVisible: true,
    panels: { editor: true, timeline: true, score: true, playback: true },
    showLabels: true,
    labelMode: "sections",
    showSeating: true,
    showLegend: true,
    locked: false,
    theme: "program",
    reducedMotion: false,
    playing: false,
    loop: false,
    muted: false,
    rate: 1,
    act,
    ...extra,
  });
  useEditorShortcuts(commands);
  return (
    <>
      <PlaybackShortcuts />
      <div data-editor-stage="" tabIndex={0} data-testid="stage" />
      <input data-testid="field" />
      <button type="button" data-testid="other">
        other
      </button>
      <div role="menu">
        <div role="menuitem" tabIndex={-1} data-testid="menuitem">
          Play
        </div>
      </div>
      <div role="slider" tabIndex={0} aria-valuenow={1} data-testid="slider" />
      <div role="listbox" tabIndex={0} aria-label="Effect clips" data-testid="clips">
        <div role="option" aria-selected="true">
          Effect 1
        </div>
      </div>
    </>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  resetHistoryForTests();
  useProject.setState({ projectId: "p1", display, dirty: false, canUndo: false, canRedo: false });
  useEditor.setState({ selectedId: "P1", locked: false });
  usePlayback.setState({ time: 10, duration: 100, playing: false });
});

describe("editor shortcuts", () => {
  it("arrow keys nudge the selected part while the stage has focus, and do not seek", () => {
    const { getByTestId } = render(<Harness />);
    const stage = getByTestId("stage");
    stage.focus();
    fireEvent.keyDown(stage, { key: "ArrowRight" });
    expect(useProject.getState().display!.positions.P1.x).toBeCloseTo(0.51);
    fireEvent.keyDown(stage, { key: "ArrowUp", shiftKey: true });
    expect(useProject.getState().display!.positions.P1.y).toBeCloseTo(0.5 - 0.015 * 5);
    expect(usePlayback.getState().time).toBe(10);
  });

  it("arrow keys seek when the stage is not focused", () => {
    const { getByTestId } = render(<Harness />);
    const other = getByTestId("other");
    other.focus();
    fireEvent.keyDown(other, { key: "ArrowRight" });
    expect(usePlayback.getState().time).toBe(15);
    expect(useProject.getState().display!.positions.P1).toEqual({ x: 0.5, y: 0.5 });
  });

  it("a locked layout does not nudge", () => {
    useEditor.setState({ locked: true });
    const { getByTestId } = render(<Harness />);
    const stage = getByTestId("stage");
    stage.focus();
    fireEvent.keyDown(stage, { key: "ArrowLeft" });
    expect(useProject.getState().display!.positions.P1).toEqual({ x: 0.5, y: 0.5 });
  });

  it("single-letter shortcuts are ignored while typing, modifier shortcuts are not", () => {
    const { getByTestId } = render(<Harness />);
    const field = getByTestId("field");
    field.focus();
    fireEvent.keyDown(field, { key: "h", code: "KeyH" });
    expect(toggleVisible).not.toHaveBeenCalled();
    const mod = navigator.platform.toLowerCase().includes("mac") ? { metaKey: true } : { ctrlKey: true };
    fireEvent.keyDown(field, { key: "s", code: "KeyS", ...mod });
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("H hides the selected part outside fields", () => {
    const { getByTestId } = render(<Harness />);
    const other = getByTestId("other");
    other.focus();
    fireEvent.keyDown(other, { key: "h", code: "KeyH" });
    expect(toggleVisible).toHaveBeenCalledWith("P1", false);
  });
});

describe("undo from the effect clip track", () => {
  // the stress test pressed Meta+Z in a browser that reports Windows (Playwright's "Desktop Chrome"
  // device): undo follows the platform's modifier, so only Ctrl+Z is undo there
  const mac = navigator.platform.toLowerCase().includes("mac");
  const mod = mac ? { metaKey: true } : { ctrlKey: true };
  const other = mac ? { ctrlKey: true } : { metaKey: true };

  it("Cmd/Ctrl+Z undoes while a clip listbox with a selected option has focus", () => {
    const { getByTestId } = render(<Harness extra={{ canUndo: true }} />);
    const clips = getByTestId("clips");
    clips.focus();
    expect(fireEvent.keyDown(clips, { key: "z", code: "KeyZ", ...mod })).toBe(false);
    expect(undo).toHaveBeenCalledTimes(1);
  });

  it("the other platform's modifier is not undo", () => {
    const { getByTestId } = render(<Harness extra={{ canUndo: true }} />);
    const clips = getByTestId("clips");
    clips.focus();
    fireEvent.keyDown(clips, { key: "z", code: "KeyZ", ...other });
    expect(undo).not.toHaveBeenCalled();
  });
});

describe("playback shortcuts leave keys to the focused widget", () => {
  it("Space on a menu item does not also toggle playback", () => {
    const { getByTestId } = render(<Harness />);
    const item = getByTestId("menuitem");
    item.focus();
    fireEvent.keyDown(item, { key: " ", code: "Space" });
    expect(usePlayback.getState().playing).toBe(false);
  });

  it("arrow keys on a slider do not seek", () => {
    const { getByTestId } = render(<Harness />);
    const slider = getByTestId("slider");
    slider.focus();
    fireEvent.keyDown(slider, { key: "ArrowRight" });
    fireEvent.keyDown(slider, { key: "Home" });
    expect(usePlayback.getState().time).toBe(10);
  });

  it("modifier combinations are not playback shortcuts (except Cmd/Ctrl + arrows, which step by bar)", () => {
    const { getByTestId } = render(<Harness />);
    const other = getByTestId("other");
    other.focus();
    fireEvent.keyDown(other, { key: "ArrowRight", altKey: true });
    fireEvent.keyDown(other, { key: " ", code: "Space", metaKey: true });
    fireEvent.keyDown(other, { key: "m", code: "KeyM", ctrlKey: true });
    expect(usePlayback.getState().time).toBe(10);
    expect(usePlayback.getState().playing).toBe(false);
    expect(usePlayback.getState().muted).toBe(false);
  });
});

describe("the playback Position slider (Waveform)", () => {
  function WithWaveform() {
    const time = usePlayback((s) => s.time);
    const duration = usePlayback((s) => s.duration);
    return (
      <>
        <Harness />
        <Waveform peaks={[0.2, 0.5]} progress={time / duration} onSeek={(f) => usePlayback.getState().seek(f * duration)} />
      </>
    );
  }

  it("is a focusable slider with its range and a spoken time", () => {
    const { getByRole } = render(<WithWaveform />);
    const pos = getByRole("slider", { name: "Position" });
    expect(pos.tabIndex).toBe(0);
    expect(pos.getAttribute("aria-valuemin")).toBe("0");
    expect(pos.getAttribute("aria-valuemax")).toBe("100");
    expect(pos.getAttribute("aria-valuetext")).toBe("0:10 of 1:40");
  });

  it("Home and End jump to the ends; arrows step 5 s, Shift + arrows 10 s; nothing else seeks too", () => {
    const { getByRole } = render(<WithWaveform />);
    const pos = getByRole("slider", { name: "Position" });
    pos.focus();
    expect(fireEvent.keyDown(pos, { key: "End" })).toBe(false);
    expect(usePlayback.getState().time).toBe(100);
    fireEvent.keyDown(pos, { key: "Home" });
    expect(usePlayback.getState().time).toBe(0);
    fireEvent.keyDown(pos, { key: "ArrowRight" });
    expect(usePlayback.getState().time).toBeCloseTo(5);
    fireEvent.keyDown(pos, { key: "ArrowRight", shiftKey: true });
    expect(usePlayback.getState().time).toBeCloseTo(15);
    fireEvent.keyDown(pos, { key: "ArrowLeft" });
    expect(usePlayback.getState().time).toBeCloseTo(10);
    fireEvent.keyDown(pos, { key: "ArrowLeft", shiftKey: true });
    fireEvent.keyDown(pos, { key: "ArrowLeft", shiftKey: true });
    expect(usePlayback.getState().time).toBe(0);
  });
});

describe("editor shortcut details", () => {
  it("a disabled shortcut does not swallow its key", () => {
    useEditor.setState({ selectedId: null });
    const { getByTestId } = render(<Harness />);
    const other = getByTestId("other");
    other.focus();
    // fireEvent returns false when the event was default-prevented
    expect(fireEvent.keyDown(other, { key: "Escape", code: "Escape" })).toBe(true);
    expect(fireEvent.keyDown(other, { key: "h", code: "KeyH" })).toBe(true);
    expect(toggleVisible).not.toHaveBeenCalled();
  });

  it("letter shortcuts follow the keyboard layout, not the physical key", () => {
    const { getByTestId } = render(<Harness />);
    const other = getByTestId("other");
    other.focus();
    // AZERTY-style: the key labelled H sits where QWERTY has J
    fireEvent.keyDown(other, { key: "h", code: "KeyJ" });
    expect(toggleVisible).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(other, { key: "j", code: "KeyH" });
    expect(toggleVisible).toHaveBeenCalledTimes(1);
  });

  it("a held arrow key is one undo step; separate presses are separate steps", () => {
    const { getByTestId } = render(<Harness />);
    const stage = getByTestId("stage");
    stage.focus();
    fireEvent.keyDown(stage, { key: "ArrowRight" });
    for (let i = 0; i < 5; i++) fireEvent.keyDown(stage, { key: "ArrowRight", repeat: true });
    fireEvent.keyDown(stage, { key: "ArrowRight" });
    expect(useProject.getState().display!.positions.P1.x).toBeCloseTo(0.57);
    useProject.getState().undo();
    expect(useProject.getState().display!.positions.P1.x).toBeCloseTo(0.56);
    useProject.getState().undo();
    // (earlier tests' steps may still be below these two; the stacks are module-wide)
    expect(useProject.getState().display!.positions.P1.x).toBeCloseTo(0.5);
  });
});

describe("useEditorRequest", () => {
  function Listener({ onFocus }: { onFocus: () => void }) {
    useEditorRequest("fullscreen", onFocus);
    return null;
  }

  it("reacts to requests made while mounted, and does not replay them on remount", () => {
    const first = vi.fn();
    const a = render(<Listener onFocus={first} />);
    useEditor.getState().requestFullscreen();
    expect(first).toHaveBeenCalledTimes(1);
    a.unmount();

    const second = vi.fn();
    render(<Listener onFocus={second} />);
    expect(second).not.toHaveBeenCalled();
    useEditor.getState().requestFullscreen();
    expect(second).toHaveBeenCalledTimes(1);
  });
});

describe("transform layer keys (ADR 0032)", () => {
  const mod = () => (navigator.platform.toLowerCase().includes("mac") ? { metaKey: true } : { ctrlKey: true });
  const selected = { layer: { transform: true, layer: true, enabled: true, top: false, bottom: false, canPaste: true } };

  it("⌘C, ⌘D, ⌘[ stay the browser's when no layer is selected", () => {
    useEditor.setState({ selectedId: null });
    const { getByTestId } = render(<Harness extra={{ layer: { ...selected.layer, transform: false, layer: false, canPaste: false } }} />);
    const other = getByTestId("other");
    other.focus();
    expect(fireEvent.keyDown(other, { key: "c", code: "KeyC", ...mod() })).toBe(true);
    expect(fireEvent.keyDown(other, { key: "d", code: "KeyD", ...mod() })).toBe(true);
    expect(fireEvent.keyDown(other, { key: "[", code: "BracketLeft", ...mod() })).toBe(true);
    expect(fireEvent.keyDown(other, { key: "v", code: "KeyV", ...mod() })).toBe(true);
    expect(layerAct.copy).not.toHaveBeenCalled();
  });

  it("with a layer selected they act on it, but never while typing or with text selected", () => {
    useEditor.setState({ selectedId: null });
    const { getByTestId } = render(<Harness extra={selected} />);
    const other = getByTestId("other");
    other.focus();
    expect(fireEvent.keyDown(other, { key: "c", code: "KeyC", ...mod() })).toBe(false);
    fireEvent.keyDown(other, { key: "]", code: "BracketRight", ...mod() });
    fireEvent.keyDown(other, { key: "k", code: "KeyK", ...mod() });
    expect(layerAct.copy).toHaveBeenCalledTimes(1);
    expect(layerAct.forward).toHaveBeenCalledTimes(1);
    expect(layerAct.split).toHaveBeenCalledTimes(1);

    const field = getByTestId("field") as HTMLInputElement;
    field.focus();
    expect(fireEvent.keyDown(field, { key: "v", code: "KeyV", ...mod() })).toBe(true);
    expect(layerAct.paste).not.toHaveBeenCalled();

    other.focus();
    const sel = vi.spyOn(window, "getSelection").mockReturnValue({ isCollapsed: false, toString: () => "Violin I" } as unknown as Selection);
    expect(fireEvent.keyDown(other, { key: "c", code: "KeyC", ...mod() })).toBe(true);
    expect(layerAct.copy).toHaveBeenCalledTimes(1);
    sel.mockRestore();
  });

  it("⌘[ on the bottom layer is taken (no browser Back) and does nothing; ⌘V waits for no part to be selected", () => {
    useEditor.setState({ selectedId: null });
    const { getByTestId, unmount } = render(<Harness extra={{ layer: { ...selected.layer, bottom: true, top: true } }} />);
    const other = getByTestId("other");
    other.focus();
    expect(fireEvent.keyDown(other, { key: "[", code: "BracketLeft", ...mod() })).toBe(false);
    expect(fireEvent.keyDown(other, { key: "]", code: "BracketRight", ...mod() })).toBe(false);
    unmount();
    useEditor.setState({ selectedId: "P1" });
    const again = render(<Harness extra={{ layer: { transform: false, layer: false, enabled: true, top: false, bottom: false, canPaste: true } }} />);
    const o2 = again.getByTestId("other");
    o2.focus();
    expect(fireEvent.keyDown(o2, { key: "v", code: "KeyV", ...mod() })).toBe(true);
    expect(layerAct.paste).not.toHaveBeenCalled();
  });

  it("Esc cancels a drag in progress and does nothing else", async () => {
    const { beginDrag, dragActive } = await import("@/lib/editor/drag");
    const cancel = vi.fn();
    const { getByTestId } = render(<Harness />);
    const other = getByTestId("other");
    other.focus();
    beginDrag({ cancel });
    expect(fireEvent.keyDown(other, { key: "Escape", code: "Escape" })).toBe(false);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(dragActive()).toBe(false);
    expect(useEditor.getState().selectedId).toBe("P1");
  });

  it("a cancelled gesture drag leaves the display and the undo history as they were", async () => {
    const { startGestureDrag, cancelActiveDrag } = await import("@/lib/editor/drag");
    // the store's history is module-level: earlier tests leave steps in it, and a cancel recomputes
    // `canUndo` from it. Drain it (undo is a no-op once empty), then put the fixture display back.
    for (let i = 0; i < 100; i++) useProject.getState().undo();
    useProject.setState({ display, dirty: false, canUndo: false, canRedo: false });
    const stop = vi.fn();
    const end = startGestureDrag(stop);
    useProject.getState().setPosition("P1", { x: 0.2, y: 0.2 });
    useProject.getState().setPosition("P1", { x: 0.3, y: 0.3 });
    expect(cancelActiveDrag()).toBe(true);
    expect(stop).toHaveBeenCalled();
    expect(useProject.getState().display!.positions.P1).toEqual({ x: 0.5, y: 0.5 });
    expect(useProject.getState().canUndo).toBe(false);
    end(); // pointer up after the cancel: nothing
    expect(useProject.getState().canUndo).toBe(false);
  });
});
