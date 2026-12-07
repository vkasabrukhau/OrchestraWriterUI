"use client";

import { useEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import type { DisplaySettings } from "@/shared/project-file";
import type { InfoMap } from "@/shared/info-map";
import { useEditor, type EditorPanel as PanelId } from "@/lib/store/editor";
import { PANEL_LIMITS, fitPanels, useEditorLayout } from "@/lib/store/editor-layout";
import { cx } from "@/lib/utils/format";
import { Splitter } from "@/components/ui/Splitter";
import { Viewer } from "./Viewer";
import { EditorPanel } from "./EditorPanel";
import { Timeline } from "../timeline/Timeline";

/**
 * The Customize editor (ADR 0027): the Viewer with the Timeline under it on
 * the left, the Editor panel on the right at full height. Side by side (lg
 * and up) the Editor panel's left border and the Timeline's top border drag
 * to resize them; stacked, they follow the Viewer.
 */
export function CustomizeEditor({ infoMap, display, hasRecording }: { infoMap: InfoMap; display: DisplaySettings; hasRecording: boolean }) {
  const panels = useEditor((s) => s.panels);
  const selectedId = useEditor((s) => s.selectedId);
  const select = useEditor((s) => s.select);
  const stored = useEditorLayout((s) => s.sizes);
  const { resize, reset } = useEditorLayout.getState();
  const rootRef = useRef<HTMLDivElement>(null);
  const box = useSize(rootRef);
  const { size, max } = fitPanels(stored, box);

  useEffect(() => useEditorLayout.getState().load(), []);

  // the selection must point at a part that exists (the score can be replaced)
  useEffect(() => {
    if (selectedId && !infoMap.instruments.some((i) => i.id === selectedId)) select(null);
  }, [infoMap, selectedId, select]);

  // stacked (narrow) layout: the panel is below the Viewer and Timeline, so bring a new selection's settings into view
  useEffect(() => {
    if (!selectedId || window.matchMedia("(min-width: 1024px)").matches) return;
    // not while the stage has focus: a drag or [ ] there would have the stage scroll away under it
    if (document.activeElement?.hasAttribute("data-editor-stage")) return;
    document.getElementById("panel-editor")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [selectedId]);

  const style = {
    gridTemplateColumns: panels.editor ? "minmax(0,1fr) var(--panel-editor)" : "minmax(0,1fr)",
    "--panel-editor": `${size.editor}px`,
    "--panel-timeline": `${size.timeline}px`,
  } as CSSProperties;

  /** a border for `panel`: while dragging only the CSS variable changes, so nothing re-renders */
  const splitter = (panel: PanelId, label: string, className: string, orientation: "vertical" | "horizontal") => (
    <Splitter
      orientation={orientation}
      value={size[panel]}
      min={PANEL_LIMITS[panel][0]}
      max={max[panel]}
      onLive={(px) => rootRef.current?.style.setProperty(`--panel-${panel}`, `${px}px`)}
      onCommit={(px) => {
        rootRef.current?.style.setProperty(`--panel-${panel}`, `${px}px`);
        resize(panel, px);
      }}
      onReset={() => reset(panel)}
      label={label}
      controls={`panel-${panel}`}
      invert
      className={cx("max-lg:hidden", className)}
    />
  );

  return (
    <div ref={rootRef} className="flex min-h-0 flex-1 flex-col divide-y divide-line lg:grid lg:grid-rows-[minmax(0,1fr)] lg:divide-x lg:divide-y-0" style={style}>
      <h1 className="sr-only">Customize the display</h1>
      <div className="flex min-h-0 min-w-0 flex-col">
        <Viewer infoMap={infoMap} display={display} hasRecording={hasRecording} />
        {panels.timeline && (
          <div id="panel-timeline" className="relative flex h-[260px] shrink-0 flex-col border-t border-line lg:h-[var(--panel-timeline)]">
            {splitter("timeline", "Resize timeline", "top-0 -translate-y-1/2", "horizontal")}
            {/* keyed on the score, so a replaced score opens with the whole piece in view */}
            <Timeline key={infoMap.duration} infoMap={infoMap} display={display} />
          </div>
        )}
      </div>
      {panels.editor && (
        <div id="panel-editor" className="relative flex min-h-[320px] flex-col lg:min-h-0">
          {splitter("editor", "Resize editor panel", "left-0 -translate-x-1/2", "vertical")}
          <EditorPanel infoMap={infoMap} display={display} />
        </div>
      )}
    </div>
  );
}

/** The element's size, kept current with a ResizeObserver (0 × 0 before the first measure). */
function useSize(ref: RefObject<HTMLElement | null>) {
  const [box, setBox] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setBox((b) => (b.width === el.clientWidth && b.height === el.clientHeight ? b : { width: el.clientWidth, height: el.clientHeight }));
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => ro.disconnect();
  }, [ref]);
  return box;
}
