"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { InfoMap } from "@/shared/info-map";
import type { DisplaySettings } from "@/shared/project-file";
import type { Dynamic } from "@/shared/dynamics";
import { usePlayback } from "@/lib/store/playback";
import type { MotifMap } from "@/shared/motifs";
import {
  EMPTY_EFFECT_LAYERS,
  NO_EFFECTS,
  buildEffectFx,
  buildEffectLayers,
  computeLabels,
  drawEffects,
  EFFECTS_BLEND,
  hexToUnitRgb,
  labelInk,
  drawGuides,
  effectSprites,
  hasEffects,
  isJoiningScript,
  LABEL_METRICS,
  measureAtScoreTime,
  motifKeyAt,
  partColor,
  placeLabels,
  resolveStagePalette,
  retargetLeaders,
  shadeOf,
  trailKeyItems,
  bandKeyItems,
  type MotifKeyItem,
  type StageLabel,
  type StagePalette,
} from "@/lib/visualizer";
import { resolveLabelStyle, visibleSections, type LabelStyle } from "@/lib/visualizer/labels";
import { colorKey, sectionColorsOf } from "@/lib/visualizer/scene";
import { stageTextOn } from "@/shared/display";
import { drawTransformLabels, transformLabelsAt } from "@/lib/visualizer/transform-labels";
import {
  composeFrame,
  displayLayer,
  GlowRendererError,
  GlowTrack,
  NEUTRAL_DRIVE,
  prepareEvents,
  legendNotes,
  seatFor,
  WebGLGlowRenderer,
  type DisplayLayer,
  type PartPull,
  type RenderedPart,
  type TrackSample,
} from "@/lib/visualizer/glow";
import type { GlowSources } from "@/lib/visualizer/glow/useGlowSources";
import { cx } from "@/lib/utils/format";
import { NUDGE_STEP, clampPosition } from "@/lib/editor/commands";
import { Dyn } from "@/components/music/Dyn";
import { Button } from "@/components/ui/Button";
import { EXPORT_LOGICAL } from "@/lib/export/frames";
import { MotifKey } from "./MotifKey";

export type { StageLabel } from "@/lib/visualizer";

export interface StageProps {
  infoMap: InfoMap;
  display: DisplaySettings;
  /** the project title: when given, the stage shows the video's caption and color key too, as display.stageText says (ADR 0051) */
  title?: string;
  /** score-time clock (bar counter, captions); default: the transport time */
  clock?: () => number;
  /**
   * Note events on the transport clock and the recording's features
   * (useGlowSources). Without them the stage plays the score on `clock` with
   * neutral recording intensity (the sign-in demo).
   */
  sources?: GlowSources;
  className?: string;
  /** customize mode: drag glows, click to select */
  interactive?: boolean;
  selectedId?: string | null;
  onSelect?: (id: string | null) => void;
  onMove?: (id: string, pos: { x: number; y: number }) => void;
  /** a drag started / ended (Customize groups the moves into one undo step) */
  onMoveStart?: (id: string, stop: () => void) => void;
  onMoveEnd?: (id: string) => void;
  /** select only; dragging is off (the editor's "Lock layout") */
  locked?: boolean;
  /** accessible name; with `interactive` the stage is focusable so the editor can scope arrow-key nudging to it */
  ariaLabel?: string;
  /** steady arrangement view: every visible part inked at 0.55 at its base position (Customize when paused) */
  previewAll?: boolean;
  /** draw the seating-plan arcs: an editing aid (Customize's "Seating guide"), off by default and never in video (ADR 0049) */
  showSeating?: boolean;
  onMeasure?: (measure: number) => void;
  /** throttled (~10 Hz) per-part frame data for side panels */
  onFrame?: (parts: Array<{ id: string; playing: boolean; dynamic: Dynamic; level: number }>) => void;
  /** force label mode */
  labelMode?: DisplaySettings["labelMode"] | "none";
  /** kept motifs draw progress rings around their parts' glows (ADR 0035) */
  motifs?: MotifMap | null;
  /** draw motif rings and particles, or the effect clips' (ADR 0036, 0039); default true */
  motifEffects?: boolean;
  /** drawn above the canvas in the stage frame (Customize: pitch trail head handles) */
  overlay?: React.ReactNode;
  /** false: labels show names only, no dynamic marking (setup's Arrangement, where only seating matters) */
  showDynamics?: boolean;
  /** canvas resolution as a fraction of the device's (the Viewer's ½ and ¼ for speed); default 1. Pixels only. */
  renderScale?: number;
  /** false: keep the clock, bar counter and part activity running without drawing (a collapsed panel) */
  draw?: boolean;
  /** with every part hidden, the stage says so and offers this as "Show all" (Customize, Preview) */
  onShowAll?: () => void;
}

const LABEL_HZ = 10;
const MAX_DPR = 2;

export function Stage({
  infoMap,
  display,
  title,
  clock,
  sources,
  className,
  interactive,
  selectedId,
  onSelect,
  onMove,
  onMoveStart,
  onMoveEnd,
  locked,
  ariaLabel,
  previewAll,
  showSeating = false,
  onMeasure,
  onFrame,
  labelMode,
  motifs,
  motifEffects = true,
  overlay,
  showDynamics = true,
  renderScale = 1,
  draw = true,
  onShowAll,
}: StageProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  // effects overlay (ADR 0039): between the glows and the guides, multiplied on like ink (ADR 0048)
  const effectsRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<WebGLGlowRenderer | null>(null);
  const paletteRef = useRef<StagePalette | null>(null);
  const labelStyleRef = useRef<LabelStyle | null>(null);
  const displayRef = useRef(display);
  const [motifKey, setMotifKey] = useState<MotifKeyItem[]>([]);
  // labels with the rendered centers they were computed against (leader lines end at the drawn glow)
  const [labels, setLabels] = useState<{ list: StageLabel[]; rendered: ReadonlyMap<string, RenderedPart> }>({ list: [], rendered: new Map() });
  // legend lines for rules and transforms that change what color or depth means (ADR 0030)
  const [notes, setNotes] = useState<string[]>([]);
  // the bar the caption names, refreshed with the labels
  const [captionBar, setCaptionBar] = useState(1);
  const [size, setSize] = useState({ w: 0, h: 0 });
  // the on-stage legend's corner box, so the left label column starts below it (as in export)
  const legendRef = useRef<HTMLDivElement>(null);
  const [legendBox, setLegendBox] = useState<{ right: number; bottom: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const scaleRef = useRef(renderScale);
  const fitRef = useRef<(() => void) | null>(null);
  const renderedRef = useRef<Map<string, RenderedPart>>(new Map());
  const offsetsRef = useRef<Map<string, { dx: number; dy: number }>>(new Map());
  const heldRef = useRef<Map<string, { dx: number; dy: number }>>(new Map());
  // parts a pull moves this frame: drawn base = a·seat + b (ADR 0030), so a drag can place the seat under the pointer
  const pullsRef = useRef<Map<string, PartPull>>(new Map());
  const mode = labelMode ?? (display.showLabels ? display.labelMode : "none");
  const propsRef = useRef({ clock, interactive, selectedId, previewAll, showSeating, onMeasure, onFrame, mode, title });
  useEffect(() => {
    displayRef.current = display;
    propsRef.current = { clock, interactive, selectedId, previewAll, showSeating, onMeasure, onFrame, mode, title };
  });

  // score-only fallback (no project sources): events on the score clock, neutral recording intensity
  const fallback = useMemo(() => {
    if (sources) return null;
    const events = prepareEvents(infoMap, null);
    return { events, drive: NEUTRAL_DRIVE, track: new GlowTrack(events, NEUTRAL_DRIVE) };
  }, [infoMap, sources]);
  const scene = sources ?? fallback!;
  const sceneRef = useRef(scene);
  const hasSourcesRef = useRef(!!sources);
  useEffect(() => {
    sceneRef.current = scene;
    hasSourcesRef.current = !!sources;
  }, [scene, sources]);

  // rings and particle events for kept motifs or effect clips; rebuilt when they or their look change, not on every display edit
  const motifFx = useMemo(
    () => (motifEffects ? buildEffectFx(infoMap, { motifMode: display.motifMode, effectClips: display.effectClips, motifEffects: display.motifEffects, hiddenEffects: display.hiddenEffects }, motifs) : null),
    [infoMap, motifs, motifEffects, display.motifMode, display.effectClips, display.motifEffects, display.hiddenEffects],
  );
  const motifFxRef = useRef(motifFx);
  useEffect(() => {
    motifFxRef.current = motifFx;
  }, [motifFx]);

  // spotlight, rhythm line and pitch trail clips (ADR 0038), doubling bands (ADR 0041)
  const effectLayers = useMemo(
    () =>
      motifEffects
        ? buildEffectLayers(infoMap, { motifMode: display.motifMode, effectClips: display.effectClips, visibleParts: display.visibleParts, sections: display.sections, hiddenEffects: display.hiddenEffects, positions: display.positions })
        : EMPTY_EFFECT_LAYERS,
    [infoMap, motifEffects, display.motifMode, display.effectClips, display.visibleParts, display.sections, display.hiddenEffects, display.positions],
  );
  const effectLayersRef = useRef(effectLayers);
  useEffect(() => {
    effectLayersRef.current = effectLayers;
  }, [effectLayers]);

  // mount renderer + resize (only while drawing)
  useEffect(() => {
    if (!draw) return;
    const canvas = canvasRef.current;
    const overlay = overlayRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !overlay || !wrap) return;
    const renderer = new WebGLGlowRenderer({ onError: setError, onRestored: () => setError(null) });
    try {
      renderer.mount(canvas);
    } catch (err) {
      const message = err instanceof GlowRendererError ? err.message : `The visualizer could not start: ${String(err)}`;
      renderer.destroy();
      queueMicrotask(() => setError(message));
      return;
    }
    rendererRef.current = renderer;
    paletteRef.current = resolveStagePalette();
    labelStyleRef.current = resolveLabelStyle();
    // the glows are ink on the page's own paper (ADR 0048)
    const paper = hexToUnitRgb(paletteRef.current.paper);
    if (paper) renderer.setPaper(paper);
    let resizeFailed = false;
    const fit = () => {
      const r = wrap.getBoundingClientRect();
      // a reduced editing resolution never applies in full screen, where it would show as blocky
      const full = !!document.fullscreenElement?.contains(wrap);
      const dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1) * (full ? 1 : scaleRef.current);
      try {
        renderer.resize(r.width * dpr, r.height * dpr);
        // the effects overlay matches the glow canvas, so a ½ or ¼ render scale saves its pixels too
        const fxCanvas = effectsRef.current;
        if (fxCanvas) {
          fxCanvas.width = Math.max(1, Math.round(r.width * dpr));
          fxCanvas.height = Math.max(1, Math.round(r.height * dpr));
        }
        // a smaller size can succeed where a larger one could not allocate
        if (resizeFailed) setError(null);
        resizeFailed = false;
      } catch (err) {
        resizeFailed = true;
        setError(err instanceof Error ? err.message : String(err));
      }
      const odpr = Math.min(MAX_DPR, window.devicePixelRatio || 1);
      overlay.width = Math.max(1, Math.round(r.width * odpr));
      overlay.height = Math.max(1, Math.round(r.height * odpr));
      setSize({ w: r.width, h: r.height });
    };
    fitRef.current = fit;
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(wrap);
    // moving to a screen with another pixel ratio changes no element size
    let dprQuery: MediaQueryList | null = null;
    const watchDpr = () => {
      dprQuery?.removeEventListener("change", onDpr);
      dprQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
      dprQuery.addEventListener("change", onDpr);
    };
    const onDpr = () => {
      fit();
      watchDpr();
    };
    watchDpr();
    document.addEventListener("fullscreenchange", fit);
    return () => {
      document.removeEventListener("fullscreenchange", fit);
      dprQuery?.removeEventListener("change", onDpr);
      ro.disconnect();
      renderer.destroy();
      rendererRef.current = null;
      fitRef.current = null;
    };
  }, [draw]);

  useEffect(() => {
    scaleRef.current = renderScale;
    fitRef.current?.();
  }, [renderScale]);

  // frame loop: evaluate on the transport clock, draw, publish activity
  useEffect(() => {
    let raf = 0;
    let labelAt = 0;
    let lastMeasure = -1;
    let layer: DisplayLayer | null = null;
    let layerFor: DisplaySettings | null = null;
    let scratch: TrackSample | undefined;
    let scratchFor: GlowTrack | null = null;
    // the effects canvas has something on it to clear
    let fxDrawn = true;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const p = propsRef.current;
      const d = displayRef.current;
      const sc = sceneRef.current;
      // actual transport time; the score clock is separate (bars, captions)
      const transport = hasSourcesRef.current ? usePlayback.getState().time : p.clock ? p.clock() : usePlayback.getState().time;
      const scoreTime = p.clock ? p.clock() : transport;
      const measure = measureAtScoreTime(infoMap, scoreTime);
      if (p.onMeasure && measure !== lastMeasure) {
        lastMeasure = measure;
        p.onMeasure(measure);
      }
      if (layerFor !== d) {
        layer = displayLayer(infoMap, d);
        layerFor = d;
      }
      if (scratchFor !== sc.track) {
        scratch = undefined;
        scratchFor = sc.track;
      }
      const composed = composeFrame(sc.events, sc.drive, sc.track, layer!, { time: transport, scoreTime, reducedMotion: d.reducedMotion, previewAll: p.previewAll, held: heldRef.current }, scratch);
      scratch = composed.sample;
      renderedRef.current = new Map(composed.rendered.map((r) => [r.id, r]));
      offsetsRef.current = composed.offsets;
      pullsRef.current = composed.pulls;

      // effects at score time, placed where the glows are drawn (ADR 0039)
      const src = { fx: motifFxRef.current, layers: effectLayersRef.current };
      const sprites = draw && hasEffects(src) ? effectSprites(infoMap, d, src, composed, { time: scoreTime, reducedMotion: d.reducedMotion }) : NO_EFFECTS;
      composed.frame.shade = shadeOf(sprites.spotlights);

      const renderer = rendererRef.current;
      if (draw && renderer?.ready) {
        renderer.render(composed.frame);
        const fxCanvas = effectsRef.current;
        const fctx = fxCanvas?.getContext("2d");
        if (fxCanvas && fctx) {
          const w = fxCanvas.clientWidth || 1;
          const h = fxCanvas.clientHeight || 1;
          fctx.setTransform(fxCanvas.width / w, 0, 0, fxCanvas.height / h, 0, 0);
          if (fxDrawn || sprites.rings.length > 0 || sprites.particles.length > 0) fctx.clearRect(0, 0, w, h);
          drawEffects(fctx, sprites, { w, h });
          fxDrawn = sprites.rings.length > 0 || sprites.particles.length > 0;
        }
        const overlay = overlayRef.current;
        const ctx = overlay?.getContext("2d");
        if (overlay && ctx && paletteRef.current) {
          const w = overlay.clientWidth || 1;
          const h = overlay.clientHeight || 1;
          ctx.setTransform(overlay.width / w, 0, 0, overlay.height / h, 0, 0);
          ctx.clearRect(0, 0, w, h);
          const sel = p.selectedId ? renderedRef.current.get(p.selectedId) : undefined;
          drawGuides(ctx, {
            width: w,
            height: h,
            palette: paletteRef.current,
            seating: !!p.showSeating,
            selection: sel ? [{ x: sel.x, y: sel.y, r: Math.max(0.018, sel.r * 1.35) }] : [],
          });
          // the transforms' own labels (ADR 0050), drawn as the video draws them
          drawTransformLabels(ctx, transformLabelsAt(d, scoreTime, d.reducedMotion), { width: w, height: h, style: labelStyleRef.current ?? undefined });
        }
      }
      if (now - labelAt > 1000 / LABEL_HZ) {
        labelAt = now;
        if (p.mode !== "none") setLabels({ list: computeLabels(infoMap, d, composed.activity, p.mode, p.previewAll, composed.remapped, composed.colors), rendered: renderedRef.current });
        if (p.title !== undefined) setCaptionBar(Math.max(1, Math.round(measure)));
        const lines = stageTextOn(d, "notes") ? legendNotes(infoMap, d, scoreTime) : [];
        setNotes((prev) => (prev.length === lines.length && prev.every((l, i) => l === lines[i]) ? prev : lines));
        const fx = motifFxRef.current;
        const shown = d.showMotifs !== false && stageTextOn(d, "effectsKey") && hasEffects(src);
        const key = shown ? [...(fx ? motifKeyAt(fx.index, scoreTime) : []), ...trailKeyItems(effectLayersRef.current, scoreTime, (id) => partColor(infoMap, d, id)), ...bandKeyItems(effectLayersRef.current.bands, scoreTime)] : [];
        setMotifKey((prev) => (sameKey(prev, key) ? prev : key));
        p.onFrame?.(composed.activity);
        // compute the next block ahead of the playhead while the browser is idle
        const ahead = transport + 2;
        const idle = (window as Window & { requestIdleCallback?: (cb: () => void) => number }).requestIdleCallback;
        if (idle) idle(() => sc.track.prefetch(ahead));
        else setTimeout(() => sc.track.prefetch(ahead), 0); // Safari has no requestIdleCallback
      }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [infoMap, draw]);

  // dragging: hits use the rendered centers; the grabbed part's animation offset is held until release.
  // A press only becomes a drag after DRAG_SLOP px, so a click never moves a part (or adds an undo step).
  const dragRef = useRef<{ id: string; ox: number; oy: number; sx: number; sy: number; started: boolean; wasSelected: boolean; hits: string[] } | null>(null);
  /** parts within HIT_RADIUS of the point, nearest first (x weighted 1.6 for 16:9) */
  const hits = useCallback((nx: number, ny: number) => {
    const found: Array<{ id: string; d: number }> = [];
    for (const r of renderedRef.current.values()) {
      const d = Math.hypot((r.x - nx) * 1.6, r.y - ny);
      if (d < HIT_RADIUS) found.push({ id: r.id, d });
    }
    return found.sort((a, b) => a.d - b.d).map((f) => f.id);
  }, []);

  const toNorm = (e: React.PointerEvent) => {
    const r = wrapRef.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };

  // the video's color key and caption (ADR 0051), on stages that stand for the video
  const keyEntries = useMemo(() => {
    if (title === undefined || display.showLabels || !stageTextOn(display, "colorKey")) return [];
    if (display.groups) return colorKey(infoMap, display);
    const colors = sectionColorsOf(display);
    return visibleSections(infoMap, display).map((s) => ({ name: s as string, color: colors[s] }));
  }, [title, infoMap, display]);
  const captionTitle = title === undefined || !stageTextOn(display, "caption") ? null : (display.stageText?.captionTitle ?? title).trim();
  const captionDetail = title !== undefined && stageTextOn(display, "caption") && stageTextOn(display, "barNumber") ? `bar ${captionBar} of ${infoMap.measures.length}` : "";
  const captionShown = draw && captionTitle !== null && (captionTitle !== "" || captionDetail !== "");
  const legendShown = draw && (notes.length > 0 || motifKey.length > 0 || keyEntries.length > 0);
  // the legend covers the same share of the stage as in the video, which lays it out on a 1280-px stage
  const legendScale = size.w > 0 ? Math.max(0.4, size.w / EXPORT_LOGICAL.width) : 1;
  useEffect(() => {
    const el = legendRef.current;
    if (!legendShown || !el) {
      setLegendBox(null);
      return;
    }
    // offset sizes ignore the transform: scale them (the corner inset is scaled too)
    const measure = () =>
      setLegendBox((prev) => {
        const next = { right: (LEGEND_INSET + el.offsetWidth) * legendScale, bottom: (LEGEND_INSET + el.offsetHeight) * legendScale };
        return prev && Math.abs(prev.right - next.right) < 0.5 && Math.abs(prev.bottom - next.bottom) < 0.5 ? prev : next;
      });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [legendShown, legendScale]);

  const layout = useMemo(() => {
    const placed = placeLabels(labels.list, size.w, size.h, { avoidTopLeft: legendBox ?? undefined, bottomInset: captionShown ? 22 : 0 });
    return retargetLeaders(placed, labels.rendered, size.w, size.h);
  }, [labels, size, legendBox, captionShown]);

  const endDrag = () => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (drag?.started) {
      heldRef.current.delete(drag.id);
      onMoveEnd?.(drag.id);
    }
  };

  /**
   * Keyboard on the focused stage: Tab-free part picking with [ and ] (seating
   * order, left to right), and arrow-key nudging of the selected part. The
   * editor's own shortcut handler nudges first (with undo merging); this covers
   * places without it, such as setup's Arrangement.
   */
  const onStageKey = (e: React.KeyboardEvent) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey) return;
    // by key position too, for layouts that type brackets with AltGr
    const bracket = e.key === "[" || e.code === "BracketLeft" ? "[" : e.key === "]" || e.code === "BracketRight" ? "]" : null;
    if (bracket) {
      const order = [...renderedRef.current.values()].sort((a, b) => a.x - b.x || a.y - b.y).map((r) => r.id);
      if (order.length === 0) return;
      const i = selectedId ? order.indexOf(selectedId) : -1;
      const next = i < 0 ? (bracket === "]" ? 0 : order.length - 1) : (i + (bracket === "]" ? 1 : order.length - 1)) % order.length;
      onSelect?.(order[next]);
      e.preventDefault();
      return;
    }
    if (e.altKey) return;
    // a hidden part isn't drawn: don't move it unseen
    if (e.key.startsWith("Arrow") && selectedId && !locked && onMove && displayRef.current.visibleParts.includes(selectedId)) {
      const p = displayRef.current.positions[selectedId] ?? { x: 0.5, y: 0.5 };
      const f = e.shiftKey ? NUDGE_STEP.bigFactor : 1;
      const dx = e.key === "ArrowLeft" ? -NUDGE_STEP.x : e.key === "ArrowRight" ? NUDGE_STEP.x : 0;
      const dy = e.key === "ArrowUp" ? -NUDGE_STEP.y : e.key === "ArrowDown" ? NUDGE_STEP.y : 0;
      onMove(selectedId, clampPosition({ x: p.x + dx * f, y: p.y + dy * f }));
      e.preventDefault();
      e.stopPropagation();
    }
  };
  const selectedName = selectedId ? infoMap.instruments.find((i) => i.id === selectedId)?.name : undefined;

  return (
    <div
      ref={wrapRef}
      className={cx("stage-frame aspect-video w-full", interactive && (locked ? "cursor-default" : "cursor-grab touch-none"), className)}
      tabIndex={interactive ? 0 : undefined}
      role={interactive ? "group" : undefined}
      aria-label={interactive ? ariaLabel : undefined}
      data-editor-stage={interactive ? "" : undefined}
      data-glow-audio={sources?.audio ?? "neutral"}
      onPointerDown={
        interactive
          ? (e) => {
              if (e.button !== 0) return;
              const { x, y } = toNorm(e);
              const under = hits(x, y);
              // a press on the part that is already selected keeps it (it may be dragged);
              // a click without dragging then moves on to the next part under the pointer
              const id = under.includes(selectedId ?? "") ? selectedId! : (under[0] ?? null);
              if (id !== selectedId) onSelect?.(id);
              if (id) {
                const seat = displayRef.current.positions[id] ?? { x: 0.5, y: 0.5 };
                const pull = pullsRef.current.get(id);
                // grab the drawn (pulled) base, not the seat, so the glow stays under the pointer
                const pos = pull ? { x: pull.a * seat.x + pull.bx, y: pull.a * seat.y + pull.by } : seat;
                dragRef.current = { id, ox: pos.x - x, oy: pos.y - y, sx: e.clientX, sy: e.clientY, started: false, wasSelected: id === selectedId, hits: under };
                (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
              }
            }
          : undefined
      }
      onPointerMove={
        interactive
          ? (e) => {
              const drag = dragRef.current;
              if (!drag || locked) return;
              if (!drag.started) {
                if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < DRAG_SLOP) return;
                drag.started = true;
                heldRef.current.set(drag.id, offsetsRef.current.get(drag.id) ?? { dx: 0, dy: 0 });
                const live = drag;
                // the editor can cancel the drag (Esc, ⌘Z): later moves are ignored
                onMoveStart?.(drag.id, () => {
                  if (dragRef.current === live) dragRef.current = null;
                  heldRef.current.delete(live.id);
                });
              }
              const { x, y } = toNorm(e);
              const want = { x: x + drag.ox, y: y + drag.oy };
              const pull = pullsRef.current.get(drag.id);
              const seat = pull ? seatFor(want, pull.a, pull.bx, pull.by) : want;
              onMove?.(drag.id, clampPosition(seat));
            }
          : undefined
      }
      onPointerUp={
        interactive
          ? () => {
              const drag = dragRef.current;
              // clicking again on a selected part that overlaps others steps to the next one
              if (drag && !drag.started && drag.wasSelected && drag.hits.length > 1) {
                const i = drag.hits.indexOf(drag.id);
                onSelect?.(drag.hits[(i + 1) % drag.hits.length]);
              }
              endDrag();
            }
          : undefined
      }
      onPointerCancel={interactive ? endDrag : undefined}
      onKeyDown={interactive ? onStageKey : undefined}
    >
      {draw && (
        <>
          <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" style={{ width: "100%", height: "100%" }} aria-hidden />
          <canvas ref={effectsRef} className="pointer-events-none absolute inset-0 h-full w-full" style={{ width: "100%", height: "100%", mixBlendMode: EFFECTS_BLEND }} aria-hidden />
          <canvas ref={overlayRef} className="pointer-events-none absolute inset-0 h-full w-full" style={{ width: "100%", height: "100%" }} aria-hidden />
        </>
      )}

      {error && (
        <div role="alert" className="absolute inset-0 grid place-items-center p-6 text-center text-[12px] text-stage-text-2">
          {error}
        </div>
      )}

      {/* leader lines */}
      {draw && mode !== "none" && size.w > 0 && (
        <svg className="pointer-events-none absolute inset-0 h-full w-full" width={size.w} height={size.h} aria-hidden>
          {layout.map((l) => (
            <polyline
              key={l.key}
              points={l.line.map((p) => `${p[0]},${p[1]}`).join(" ")}
              fill="none"
              stroke={labelInk(l.color)}
              strokeOpacity={0.25 + l.level * 0.5}
              strokeWidth="1"
            />
          ))}
        </svg>
      )}

      {/* labels (same layout as the export's drawLabels: two lines, or one when the column is crowded) */}
      {draw &&
        mode !== "none" &&
        layout.map((l) => {
          const joining = isJoiningScript(l.text);
          const name = (
            <span
              dir="auto"
              className={cx("block truncate text-[10px] font-semibold text-stage-text-2", !joining && "uppercase tracking-[0.18em]")}
              style={{ maxWidth: l.maxWidth }}
            >
              {l.text}
            </span>
          );
          const glyph = !showDynamics ? null : l.compact ? (
            // a fixed slot after the name, so the name doesn't move as the dynamic changes
            <span aria-hidden={!l.dynamic} className="inline-block shrink-0 text-left" style={{ width: LABEL_METRICS.compactDynSlot, marginLeft: LABEL_METRICS.compactDynGap }}>
              {l.dynamic && <Dyn value={l.dynamic} size="sm" style={{ color: labelInk(l.color) }} />}
            </span>
          ) : l.dynamic ? (
            <Dyn value={l.dynamic} size="md" className="mt-1" style={{ color: labelInk(l.color) }} />
          ) : (
            // nothing in the group is playing: no glyph, same block height so the name doesn't jump
            <span aria-hidden className="mt-1 h-[19px]" />
          );
          return (
            <div
              key={l.key}
              data-label-compact={l.compact ? "" : undefined}
              className={cx(
                "pointer-events-none absolute flex leading-none",
                l.compact ? "flex-row items-baseline" : "flex-col",
                !display.reducedMotion && "transition-opacity duration-300",
                l.compact ? (l.side === "right" ? "justify-end text-right" : "") : l.side === "right" ? "items-end text-right" : l.side === "top" ? "items-center text-center" : "items-start",
              )}
              style={{
                left: l.side === "top" ? l.lx : l.side === "left" ? l.lx : undefined,
                right: l.side === "right" ? size.w - l.lx : undefined,
                top: l.ly,
                transform: l.side === "top" ? "translate(-50%, 0)" : "translateY(-50%)",
                opacity: 0.4 + l.level * 0.6,
              }}
            >
              {name}
              {glyph}
            </div>
          );
        })}

      {interactive && (
        <span className="sr-only" aria-live="polite">
          {selectedName ? `${selectedName} selected${display.visibleParts.includes(selectedId!) ? "" : " (hidden)"}` : ""}
        </span>
      )}

      {legendShown && (
        <div
          ref={legendRef}
          className="pointer-events-none absolute left-0 top-0 origin-top-left"
          style={{ transform: `scale(${legendScale}) translate(${LEGEND_INSET}px, ${LEGEND_INSET}px)` }}
        >
          {keyEntries.length > 0 && (
            <ul aria-label="Color key" className="stage-glass w-fit space-y-0.5 rounded-xl px-3 py-2">
              {keyEntries.map((e) => (
                <li key={e.name} className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-stage-text-2">
                  <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: e.color }} aria-hidden />
                  {e.name}
                </li>
              ))}
            </ul>
          )}
          {notes.length > 0 && (
            <ul aria-label="What color and brightness show here" className="stage-glass mt-2 max-w-[22rem] space-y-0.5 rounded-[10px] px-2.5 py-1.5 text-[11.5px] leading-snug">
              {notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          )}
          {motifKey.length > 0 && <MotifKey items={motifKey} title={display.stageText?.effectsKeyTitle} reducedMotion={display.reducedMotion} className={notes.length > 0 ? "mt-2" : undefined} />}
        </div>
      )}
      {captionShown && (
        <p aria-label="Caption" className="pointer-events-none absolute bottom-[2.5%] left-[4.5%] text-[13px] text-stage-text">
          {captionTitle && <span className="font-serif font-semibold">{captionTitle}</span>}
          {captionDetail && <span className="text-[12px] text-stage-text-2">{captionTitle ? `  ·  ${captionDetail}` : captionDetail}</span>}
        </p>
      )}

      {onShowAll && display.visibleParts.length === 0 && (
        <div className="absolute inset-0 z-10 grid place-items-center p-4" onPointerDown={(e) => e.stopPropagation()}>
          <div role="status" className="stage-glass flex flex-col items-center gap-2.5 rounded-[var(--radius)] px-5 py-4 text-center">
            <p className="text-[13px] text-stage-text">All parts are hidden</p>
            {/* not `primary`: each view has one, and it moves the project forward (ADR 0048) */}
            <Button variant="secondary" size="sm" onClick={onShowAll}>
              Show all
            </Button>
          </div>
        </div>
      )}

      {overlay}
    </div>
  );
}

function sameKey(a: MotifKeyItem[], b: MotifKeyItem[]) {
  return a.length === b.length && a.every((x, i) => x.motifId === b[i].motifId && x.trailAngle === b[i].trailAngle && x.bandKind === b[i].bandKind && x.active === b[i].active && x.count === b[i].count && x.name === b[i].name && x.color === b[i].color && x.preset === b[i].preset);
}

/** the legend's corner inset in the video's layout px (LEGEND_METRICS.x / y, left-4 top-4) */
const LEGEND_INSET = 16;

/** hit radius in the stage's height units (see `hits`) */
const HIT_RADIUS = 0.09;
/** px a press must travel before it drags */
const DRAG_SLOP = 4;
