// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_PANEL_SIZES, PANEL_LIMITS, VIEWER_MIN_HEIGHT, VIEWER_MIN_WIDTH, fitPanels, readLayout, useEditorLayout } from "@/lib/store/editor-layout";

describe("fitPanels", () => {
  it("draws the stored sizes when they fit", () => {
    const { size } = fitPanels({ editor: 340, timeline: 280 }, { width: 1400, height: 800 });
    expect(size).toEqual({ editor: 340, timeline: 280 });
  });

  it("keeps the Viewer its minimum width and height, never going below a panel's minimum", () => {
    const narrow = fitPanels({ editor: 460, timeline: 500 }, { width: VIEWER_MIN_WIDTH + 300, height: VIEWER_MIN_HEIGHT + 200 });
    expect(narrow.size).toEqual({ editor: 300, timeline: 200 });
    const tiny = fitPanels({ editor: 460, timeline: 500 }, { width: 500, height: 300 });
    expect(tiny.size).toEqual({ editor: PANEL_LIMITS.editor[0], timeline: PANEL_LIMITS.timeline[0] });
  });

  it("drag limits leave the Viewer its minimum size", () => {
    const { max } = fitPanels(DEFAULT_PANEL_SIZES, { width: 1000, height: 700 });
    expect(max.editor).toBe(PANEL_LIMITS.editor[1]);
    expect(max.timeline).toBe(700 - VIEWER_MIN_HEIGHT);
  });

  it("uses the full limits before the editor is measured", () => {
    const { size, max } = fitPanels(DEFAULT_PANEL_SIZES, { width: 0, height: 0 });
    expect(size).toEqual(DEFAULT_PANEL_SIZES);
    expect(max).toEqual({ editor: PANEL_LIMITS.editor[1], timeline: PANEL_LIMITS.timeline[1] });
  });
});

describe("editor layout in storage", () => {
  beforeEach(() => {
    window.localStorage.clear();
    useEditorLayout.setState({ sizes: DEFAULT_PANEL_SIZES, renderScale: 1, loaded: false });
  });

  it("falls back to the defaults for missing or unreadable values and clamps the rest", () => {
    expect(readLayout()).toEqual({ sizes: DEFAULT_PANEL_SIZES, renderScale: 1 });
    window.localStorage.setItem("ov:editor-layout:v2", "{not json");
    expect(readLayout().sizes).toEqual(DEFAULT_PANEL_SIZES);
    window.localStorage.setItem("ov:editor-layout:v2", JSON.stringify({ editor: 9999, timeline: "tall", renderScale: 0.3 }));
    expect(readLayout()).toEqual({ sizes: { editor: PANEL_LIMITS.editor[1], timeline: DEFAULT_PANEL_SIZES.timeline }, renderScale: 1 });
  });

  it("ignores the v1 sizes of the retired panels", () => {
    window.localStorage.setItem("ov:editor-layout:v1", JSON.stringify({ instruments: 300, properties: 300, lanes: 300 }));
    expect(readLayout().sizes).toEqual(DEFAULT_PANEL_SIZES);
  });

  it("remembers a resize, a reset and the render scale", () => {
    useEditorLayout.getState().resize("editor", 320);
    expect(readLayout().sizes.editor).toBe(320);
    useEditorLayout.getState().reset("editor");
    expect(readLayout().sizes.editor).toBe(DEFAULT_PANEL_SIZES.editor);
    useEditorLayout.getState().setRenderScale(0.5);
    expect(readLayout().renderScale).toBe(0.5);
  });
});
