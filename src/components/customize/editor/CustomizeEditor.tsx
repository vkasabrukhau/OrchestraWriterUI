"use client";

import { Tour, HelpButton } from "@/components/tour/Tour";
import { CUSTOMIZE_TOUR } from "@/components/tour/steps";
import { useCustomizeUi, type EditorSectionId } from "@/lib/store/customize-ui";
import { useEffect, useMemo } from "react";
import type { DisplaySettings } from "@/shared/project-file";
import type { InfoMap } from "@/shared/info-map";
import { useEditor } from "@/lib/store/editor";
import { watchLayerSession } from "@/lib/editor/layer-actions";
import { useEditorLayout } from "@/lib/store/editor-layout";
import type { DockId } from "@/lib/editor/dock";
import { Dock } from "@/components/editor/Dock";
import { PlaybackClock, PlaybackShortcuts } from "@/components/music/Transport";
import { PlaybackPanel, Viewer } from "./Viewer";
import { EditorPanel } from "./EditorPanel";
import { ScorePanel } from "./ScorePanel";
import { Timeline } from "../timeline/Timeline";

/**
 * The Customize editor (ADR 0027, 0031): five panels in a dock (Stage,
 * Playback, Score, Timeline, Editor) that the user can resize, minimize,
 * maximize, hide and move. Playback's clock and keys live here, so they keep
 * working whatever happens to the Playback panel.
 */
let savedSections: EditorSectionId[] | null = null;
const saveSections = () => {
  savedSections = useCustomizeUi.getState().openSections;
};
const restoreSections = () => {
  if (savedSections) useCustomizeUi.setState({ openSections: savedSections });
  savedSections = null;
};

export function CustomizeEditor({ infoMap, display, hasRecording }: { infoMap: InfoMap; display: DisplaySettings; hasRecording: boolean }) {
  const selectedId = useEditor((s) => s.selectedId);
  const select = useEditor((s) => s.select);
  const dock = useEditorLayout((s) => s.dock);
  const { setDock, resetLayout } = useEditorLayout.getState();

  useEffect(() => useEditorLayout.getState().load(), []);

  // a new transform layer is one undo step until the selection leaves it (ADR 0032)
  useEffect(() => watchLayerSession(), []);

  // the selection must point at a part that exists (the score can be replaced)
  useEffect(() => {
    if (selectedId && !infoMap.instruments.some((i) => i.id === selectedId)) select(null);
  }, [infoMap, selectedId, select]);

  // stacked (narrow) layout: bring a new selection's settings into view
  useEffect(() => {
    if (!selectedId || window.matchMedia("(min-width: 1024px)").matches) return;
    // not while the stage has focus: a drag or [ ] there would have the stage scroll away under it
    if (document.activeElement?.hasAttribute("data-editor-stage")) return;
    document.getElementById("panel-editor")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [selectedId]);

  // elements made here, so a live resize in the dock re-renders the dock only
  const bodies = useMemo<Record<DockId, React.ReactNode>>(
    () => ({
      stage: <Viewer infoMap={infoMap} display={display} />,
      playback: <PlaybackPanel infoMap={infoMap} hasRecording={hasRecording} />,
      score: <ScorePanel infoMap={infoMap} display={display} />,
      // keyed on the score, so a replaced score opens with the whole piece in view
      timeline: <Timeline key={infoMap.duration} infoMap={infoMap} display={display} />,
      editor: <EditorPanel infoMap={infoMap} display={display} />,
    }),
    [infoMap, display, hasRecording],
  );

  return (
    // enters with opacity only (`fade-in`, not `fade-up`): the dock's panels are measured as soon as they mount
    <div className="fade-in flex min-h-0 flex-1 flex-col">
      <h1 className="sr-only">Customize the display</h1>
      <PlaybackClock />
      <PlaybackShortcuts />
      <Dock dock={dock} bodies={bodies} onChange={setDock} onReset={resetLayout} />
      {/* the spotlight walkthrough (ADR 0054): it opens sections as it goes and puts the user's back after */}
      <Tour page="customize" steps={CUSTOMIZE_TOUR} onStart={saveSections} onEnd={restoreSections} />
      <HelpButton page="customize" />
    </div>
  );
}
