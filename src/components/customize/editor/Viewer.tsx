"use client";

import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
import { Crosshair, Lock, Maximize2 } from "lucide-react";
import { DEFAULT_MOVEMENT, type Pull } from "@/shared/display";
import type { InfoMap } from "@/shared/info-map";
import type { DisplaySettings } from "@/shared/project-file";
import { useProject } from "@/lib/store/project";
import { showAllParts } from "@/lib/editor/show-all";
import { startGestureDrag } from "@/lib/editor/drag";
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
import { TrailHeadHandles } from "../TrailHeadHandles";

const SCALE_LABEL: Record<RenderScale, string> = { 1: "Full", 0.5: "½", 0.25: "¼" };

/**
 * The Viewer (ADR 0027), like Premiere's program monitor: the visualization
 * at 16:9 in whatever box its panel has, click a part to select it and drag
 * to move it, and a render scale for speed while editing. The transport is
 * its own panel (`PlaybackPanel`).
 */
export function Viewer({ infoMap, display }: { infoMap: InfoMap; display: DisplaySettings }) {
  const onFrame = usePartActivity((s) => s.set);
  const { setPosition } = useProject.getState();
  const endStageDrag = useRef<(() => void) | null>(null);
  const endMarkerDrag = useRef<(() => void) | null>(null);
  // the Viewer went away mid-drag: keep what the drag did and close its undo step
  useEffect(
    () => () => {
      endStageDrag.current?.();
      endMarkerDrag.current?.();
    },
    [],
  );
  const playing = usePlayback((s) => s.playing);
  const motifs = useProject((s) => s.motifs);
  const { clock } = useProjectTiming();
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
  const picking = useCustomizeUi((s) => s.picking);
  const context = useCustomizeUi((s) => s.context);
  const stageBoxRef = useRef<HTMLDivElement>(null);

  // the pull being edited, if any: a transform's (its view is open) or the whole piece's (Display open)
  const clip = context.kind === "transform" ? display.transforms?.find((t) => t.id === context.id) : undefined;
  const pull: Pull | null = clip ? (clip.movement?.pull ?? null) : context.kind === "global" && !selectedId ? (display.movement?.pull ?? null) : null;
  const setPull = (next: Pull, merge?: string) => {
    const p = useProject.getState();
    const opts = merge ? { merge } : undefined;
    if (clip) p.updateTransform(clip.id, { movement: { ...(clip.movement ?? {}), pull: next } }, opts);
    else p.setMovement({ pull: next }, opts);
  };
  const pointAt = (e: { clientX: number; clientY: number }) => {
    const r = stageBoxRef.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };

  // Esc leaves pick mode first (the editor's one Esc handler, useEditorCommands)

  const pick = (e: ReactPointerEvent) => {
    const pt = pointAt(e);
    const target = useCustomizeUi.getState().picking;
    const p = useProject.getState();
    if (target?.kind === "transform") {
      const t = display.transforms?.find((x) => x.id === target.id);
      if (t) p.updateTransform(t.id, { movement: { ...(t.movement ?? {}), pull: { ...(t.movement?.pull ?? { strength: 0.5 }), ...pt } as Pull } });
    } else if (target?.kind === "movement") {
      const m = { ...DEFAULT_MOVEMENT, ...(display.movement ?? {}) };
      p.setMovement({ pull: { ...(m.pull ?? { strength: 0.5 }), ...pt } as Pull });
    }
    useCustomizeUi.getState().setPicking(null);
  };

  const dragMarker = (e: ReactPointerEvent) => {
    if (e.button !== 0 || !pull) return;
    e.stopPropagation();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    let cancelled = false;
    const end = startGestureDrag(() => {
      cancelled = true;
      endMarkerDrag.current = null;
    });
    endMarkerDrag.current = end;
    const move = (ev: PointerEvent) => !cancelled && setPull({ ...pull, ...pointAt(ev) });
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      end();
      endMarkerDrag.current = null;
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };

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
      <div ref={frameRef} className="group/viewer relative flex min-h-0 flex-1 flex-col bg-paper-3 [&:fullscreen]:bg-stage">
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
              <button type="button" onClick={() => useProject.getState().soloPart(soloId!)} className="font-medium text-accent-3 hover:underline">
                Show the others
              </button>
            </span>
          )}
        </div>
        {/* resolution and full screen: shown while the pointer is over the viewer or keyboard focus is in it, so they don't cover the right label column (always shown without hover, e.g. touch) */}
        <div
          className={cx(
            "absolute right-2 top-2 z-10 flex items-center gap-1 rounded-[var(--radius-sm)] bg-paper-2/90 p-0.5 shadow-xs",
            "opacity-0 group-has-[:focus-visible]/viewer:opacity-100 group-hover/viewer:opacity-100 [@media(hover:none)]:opacity-100",
            !display.reducedMotion && "transition-opacity duration-150",
          )}
        >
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
        <div className="grid min-h-0 flex-1 place-items-center p-2 [container-type:size]">
          <div ref={stageBoxRef} className="relative w-[min(100cqw,calc(100cqh*16/9))]">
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
              onMoveStart={(_, stop) => {
                endStageDrag.current = startGestureDrag(() => {
                  stop();
                  endStageDrag.current = null;
                });
              }}
              onMoveEnd={() => {
                endStageDrag.current?.();
                endStageDrag.current = null;
              }}
              previewAll={!playing}
              motifs={motifs}
              motifEffects={playing}
              overlay={<TrailHeadHandles infoMap={infoMap} display={display} />}
              showLegend={showLegend}
              showSeating={showSeating}
              onFrame={onFrame}
              renderScale={renderScale}
              onShowAll={showAllParts}
              ariaLabel="Orchestra stage. Click a glow to select it and drag to move it. With the stage focused, [ and ] pick the previous or next part and the arrow keys move it."
              className="shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            />
            {/* the pull's point (ADR 0030): drag it to move the point */}
            {pull && !picking && (
              <button
                type="button"
                onPointerDown={dragMarker}
                onKeyDown={(e) => {
                  const step = e.shiftKey ? 0.05 : 0.01;
                  const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
                  if (!d) return;
                  e.preventDefault();
                  e.stopPropagation();
                  setPull({ ...pull, x: Math.min(1, Math.max(0, pull.x + d[0])), y: Math.min(1, Math.max(0, pull.y + d[1])) }, "pull-point");
                }}
                aria-label={`Pull point at ${Math.round(pull.x * 100)}% from left, ${Math.round(pull.y * 100)}% from back. Drag or use the arrow keys to move it.`}
                title="Pull point: drag to move"
                className="absolute z-10 grid h-7 w-7 -translate-x-1/2 -translate-y-1/2 cursor-move place-items-center rounded-full border border-white/70 bg-black/40 text-white shadow-md"
                style={{ left: `${pull.x * 100}%`, top: `${pull.y * 100}%` }}
              >
                <Crosshair size={15} aria-hidden />
              </button>
            )}
            {picking && (
              <div
                role="button"
                tabIndex={-1}
                aria-label="Click to set the pull point"
                onPointerDown={pick}
                className="absolute inset-0 z-20 cursor-crosshair rounded-[inherit] ring-2 ring-accent ring-inset"
              >
                <span className="absolute left-1/2 top-2 -translate-x-1/2 rounded-[var(--radius-sm)] bg-paper-2/95 px-2 py-1 text-[12px] text-ink shadow-xs">Click where the parts should be pulled toward · Esc to cancel</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

/**
 * The Playback panel (ADR 0031): the transport on its own, so it can be
 * moved, minimized or hidden. The page mounts the playback clock and keys,
 * so playback keeps going whatever happens to this panel.
 */
export function PlaybackPanel({ infoMap, hasRecording }: { infoMap: InfoMap; hasRecording: boolean }) {
  const storePeaks = useProject((s) => s.peaks);
  const { measureAt } = useProjectTiming();
  // re-render on bar changes only, not every frame
  const bar = usePlayback((s) => measureAt(s.time));
  const peaks = useWaveform({ peaks: storePeaks, infoMap });
  return (
    // safe centering: when the wrapped transport is taller than the panel it starts at the top (play first) and scrolls, never clipped above
    <div className="flex min-h-0 flex-1 flex-col justify-center-safe overflow-y-auto">
      <EditorTransport
        peaks={peaks}
        standalone={false}
        measureLabel={`Bar ${barNumber(infoMap, bar)} / ${infoMap.measures.length}`}
        sourceLabel={hasRecording ? "Uploaded recording" : "Generated from score"}
      />
    </div>
  );
}
