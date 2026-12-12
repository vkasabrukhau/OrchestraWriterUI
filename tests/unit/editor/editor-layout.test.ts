// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { readLayout, useEditorLayout } from "@/lib/store/editor-layout";
import { DEFAULT_DOCK, moveBy } from "@/lib/editor/dock";

/** The Customize layout in storage (ADR 0031): per browser, written on user changes only. */

const KEY = "ov:editor-layout:v3";

describe("editor layout in storage", () => {
  beforeEach(() => {
    window.localStorage.clear();
    useEditorLayout.setState({ dock: DEFAULT_DOCK, renderScale: 1, loaded: false });
  });

  it("starts from the default when nothing is stored, and doesn't write on load", () => {
    expect(readLayout()).toEqual({ dock: DEFAULT_DOCK, renderScale: 1 });
    useEditorLayout.getState().load();
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });

  it("keeps the render scale from the old two-panel layout, not its sizes", () => {
    window.localStorage.setItem("ov:editor-layout:v2", JSON.stringify({ editor: 400, timeline: 300, renderScale: 0.5 }));
    expect(readLayout()).toEqual({ dock: DEFAULT_DOCK, renderScale: 0.5 });
  });

  it("remembers a moved panel and reads it back", () => {
    const moved = moveBy(DEFAULT_DOCK, "timeline", "newRight");
    useEditorLayout.getState().setDock(moved);
    expect(readLayout().dock).toEqual(moved);
  });

  it("repairs a damaged layout rather than failing", () => {
    window.localStorage.setItem(KEY, JSON.stringify({ dock: { columns: [{ size: 1, panels: ["stage", "stage"] }] }, renderScale: 3 }));
    const { dock, renderScale } = readLayout();
    expect(dock.columns.flatMap((c) => c.panels).sort()).toEqual(["editor", "playback", "score", "stage", "timeline"]);
    expect(renderScale).toBe(1);
    window.localStorage.setItem(KEY, "{not json");
    expect(readLayout().dock).toEqual(DEFAULT_DOCK);
  });

  it("View toggles hide and show a panel; Reset layout goes back to the default", () => {
    const s = useEditorLayout.getState();
    s.togglePanel("timeline");
    expect(useEditorLayout.getState().dock.hidden).toEqual(["timeline"]);
    s.togglePanel("timeline");
    expect(useEditorLayout.getState().dock.hidden).toEqual([]);
    s.togglePanel("stage");
    expect(useEditorLayout.getState().dock.hidden).toEqual([]);
    s.setDock(moveBy(DEFAULT_DOCK, "editor", "left"));
    s.resetLayout();
    expect(useEditorLayout.getState().dock).toEqual(DEFAULT_DOCK);
  });
});
