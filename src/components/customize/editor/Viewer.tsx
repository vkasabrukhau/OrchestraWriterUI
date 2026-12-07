"use client";

import { useRef } from "react";
import { Lock, Maximize2 } from "lucide-react";
import type { InfoMap } from "@/shared/info-map";
import type { DisplaySettings } from "@/shared/project-file";
import { useProject } from "@/lib/store/project";
import { usePlayback } from "@/lib/store/playback";
import { useEditor, useEditorRequest, usePartActivity } from "@/lib/store/editor";
import { RENDER_SCALES, useEditorLayout, type RenderScale } from "@/lib/store/editor-layout";
import { useCustomizeUi } from "@/lib/store/customize-ui";
import { useProjectTiming } from "@/lib/store/useProjectTiming";
import { formatShortcut } from "@/lib/editor/commands";
import { cx } from "@/lib/utils/format";
import { Stage } from "@/components/visualizer/Stage";
import { useWaveform } from "@/components/visualizer/useWaveform";
import { useGlowSources } from "@/lib/visualizer/glow/useGlowSources";
import { EditorTransport } from "@/components/music/Transport";
import { barNumber } from "@/components/music/bars";
import { ToolButton } from "@/components/editor/parts";

const SCALE_LABEL: Record<RenderScale, string> = { 1: "Full", 0.5: "½", 0.25: "¼" };

/**
 * The Viewer (ADR 0027), like Premiere's program monitor: the visualization
 * at 16:9, click a part to select it and drag to move it, a render scale for
 * speed while editing, and the transport underneath.
 */
export function Viewer({ infoMap, display, hasRecording }: { infoMap: InfoMap; display: DisplaySettings; hasRecording: boolean }) {
  const onFrame = usePartActivity((s) => s.set);
  const { setPosition, beginGesture, endGesture } = useProject.getState();
  const storePeaks = useProject((s) => s.peaks);
  const playing = usePlayback((s) => s.playing);
  const { clock, measureAt } = useProjectTiming();
  // re-render on bar changes only, not every frame
  const bar = usePlayback((s) => measureAt(s.time));
  const peaks = useWaveform({ peaks: storePeaks, infoMap });
  const sources = useGlowSources(infoMap);
  const selectedId = useEditor((s) => s.selectedId);
  const locked = useEditor((s) => s.locked);
  const showSeating = useEditor((s) => s.showSeating);
  const showLegend = useEditor((s) => s.showLegend);
  const requestFullscreen = useEditor((s) => s.requestFullscreen);
  const renderScale = useEditorLayout((s) => s.renderScale);
  const setRenderScale = useEditorLayout((s) => s.setRenderScale);
  const frameRef = useRef<HTMLDivElement>(null);
  const soloId = display.visibleParts.length === 1 && infoMap.instruments.length > 1 ? display.visibleParts[0] : null;
  const soloName = soloId ? infoMap.instruments.find((i) => i.id === soloId)?.name : undefined;

  useEditorRequest("fullscreen", () => {
    const el = frameRef.current;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else void el.requestFullscreen?.().catch(() => {});
  });

  const select = (id: string | null) => {
    useEditor.getState().select(id);
    // a part takes the Editor panel (and drops a selected clip); clearing it returns to Main
    if (id) useCustomizeUi.getState().setContext({ kind: "global" });
  };

  return (
    <section className="flex min-h-0 flex-1 flex-col" aria-label="Viewer">
      <div ref={frameRef} className="relative flex min-h-0 flex-1 flex-col bg-paper-3 [&:fullscreen]:bg-stage">
        {/* states that change what the stage does, always in sight (top right: the stage's legend is top left) */}
        <div className="absolute right-2 top-11 z-10 flex flex-col items-end gap-1.5">
          {locked && (
            <button
              type="button"
              onClick={() => useEditor.getState().setLocked(false)}
              title="Positions are locked: click a glow to select it; dragging is off. Click to unlock (L)."
              className="flex h-7 items-center gap-1.5 rounded-[var(--radius-sm)] bg-paper-2/90 px-2 text-[12px] text-ink shadow-xs hover:bg-paper-3"
            >
              <Lock size={12} aria-hidden />
              Locked · Unlock
            </button>
          )}
          {soloName && (
            <span className="flex h-7 items-center gap-1.5 rounded-[var(--radius-sm)] bg-paper-2/90 px-2 text-[12px] text-ink shadow-xs">
              Only {soloName} is shown
              <button type="button" onClick={() => useProject.getState().soloPart(soloId!)} className="font-medium text-brass-3 hover:underline">
                Show the others
              </button>
            </span>
          )}
        </div>
        <div className="absolute right-2 top-2 z-10 flex items-center gap-1 rounded-[var(--radius-sm)] bg-paper-2/90 p-0.5 shadow-xs">
          <div role="radiogroup" aria-label="Editing resolution" title="Lower the editing resolution if playback stutters. Preview and the video always use full resolution." className="flex">
            {RENDER_SCALES.map((s) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={renderScale === s}
                aria-label={s === 1 ? "Full resolution" : `${SCALE_LABEL[s]} resolution`}
                onClick={() => setRenderScale(s)}
                className={cx(
                  "tnum h-6 min-w-7 rounded-[var(--radius-xs)] px-1.5 text-[11px]",
                  renderScale === s ? "bg-ink text-paper" : "text-ink-2 hover:bg-paper-3 hover:text-ink",
                )}
              >
                {SCALE_LABEL[s]}
              </button>
            ))}
          </div>
          <ToolButton label="Full screen" shortcut={formatShortcut({ key: "f" })} onClick={requestFullscreen} size="sm">
            <Maximize2 size={13} aria-hidden />
          </ToolButton>
        </div>
        {/* side by side and in full screen the 16:9 stage fits the space left over */}
        <div className="grid min-h-0 flex-1 place-items-center p-3 lg:[container-type:size] [:fullscreen>&]:[container-type:size]">
          <div className="relative w-full lg:w-[min(100cqw,calc(100cqh*16/9))] [:fullscreen_&]:w-[min(100cqw,calc(100cqh*16/9))]">
            <Stage
              infoMap={infoMap}
              display={display}
              clock={clock}
              sources={sources}
              interactive
              locked={locked}
              selectedId={selectedId}
              onSelect={select}
              onMove={setPosition}
              onMoveStart={beginGesture}
              onMoveEnd={endGesture}
              previewAll={!playing}
              showLegend={showLegend}
              showSeating={showSeating}
              onFrame={onFrame}
              renderScale={renderScale}
              ariaLabel="Orchestra stage. Click a glow to select it and drag to move it. With the stage focused, [ and ] pick the previous or next part and the arrow keys move it."
              className="shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass"
            />
          </div>
        </div>
      </div>
      <EditorTransport
        peaks={peaks}
        className="shrink-0 border-t border-line"
        measureLabel={`Bar ${barNumber(infoMap, bar)} / ${infoMap.measures.length}`}
        sourceLabel={hasRecording ? "Uploaded recording" : "Generated from score"}
      />
    </section>
  );
}
