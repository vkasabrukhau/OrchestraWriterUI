"use client";

import { partColors } from "@/lib/visualizer/scene";
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { Crosshair, Eye, EyeOff, GripVertical, Layers, Minus, Plus, X } from "lucide-react";
import type { InfoMap } from "@/shared/info-map";
import type { DisplaySettings } from "@/shared/project-file";
import { buildRollIndex, queryWindow, zoomAt } from "@/lib/sync/roll";
import { useEditor, useEditorRequest } from "@/lib/store/editor";
import { useCustomizeUi } from "@/lib/store/customize-ui";
import { useProject } from "@/lib/store/project";
import { abandonDrag, beginDrag, endDrag, startGestureDrag } from "@/lib/editor/drag";
import { layerMask } from "@/lib/visualizer/glow/display-rules";
import { groupsOf } from "@/lib/visualizer/scene";
import { layerActive, layerFree, layerOf, layerStack, type Transform, type TransformLayer } from "@/shared/display";
import { toast } from "@/components/ui/toast";
import { useProjectTiming } from "@/lib/store/useProjectTiming";
import { cx } from "@/lib/utils/format";
import { ToolButton } from "@/components/editor/parts";
import { barNumber } from "@/components/music/bars";
import { EffectsRows } from "./EffectsRows";

/** px a transform needs to show how it combines ("Replace", "Add") after its name */
const MODE_ROOM = 96;
/** the track-name column, px */
const LABEL = 132;
/** one transform layer's row, px */
const ROW = 24;
const MIN_SPAN = 2;
/** px of pointer travel before a press on the ruler becomes a range */
const RANGE_SLOP = 4;
/** px a bar number needs on the ruler; one that would run into the number before it is left out */
const RULER_LABEL = 30;
/** px between the pitch map's bar lines; closer ones would merge into a grey band */
const BAR_LINE_GAP = 8;
/** what is selected on the Timeline (the whole piece or a layer) marks its row's name with an ink edge */
const SELECTED_ROW = "shadow-[inset_2px_0_0_var(--accent)]";

type View = { t0: number; t1: number };

/**
 * The Timeline (ADR 0027): under the Viewer, beside the Editor panel. A bar
 * ruler, the pitch map (the Sync roll's notes on the score's clock, so it
 * works without a recording), then the tracks:
 * - Main: the whole piece; selecting it edits everything (the Editor panel's Global)
 * - Transforms: one row per layer (ADR 0032), the top layer first, as in an
 *   image editor: a higher layer applies on top of the ones below
 * - Effects (ADR 0039): above the layers, effect clips and the open motif's
 *   passages (EffectsRows)
 * Times are score seconds, so re-aligning the recording never moves a clip.
 * Ctrl/⌘ + wheel zooms, wheel scrolls.
 */
export function Timeline({ infoMap, display }: { infoMap: InfoMap; display: DisplaySettings }) {
  const duration = Math.max(MIN_SPAN, infoMap.duration);
  const [view, setView] = useState<View>({ t0: 0, t1: duration });
  const plotRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const { clock, seekScoreTime } = useProjectTiming();
  const selectedId = useEditor((s) => s.selectedId);
  const context = useCustomizeUi((s) => s.context);
  const range = useCustomizeUi((s) => s.range);
  const transforms = useMemo(() => display.transforms ?? [], [display.transforms]);
  const ui = useCustomizeUi.getState;
  const headRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = plotRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(Math.max(10, el.clientWidth)));
    ro.observe(el);
    setWidth(Math.max(10, el.clientWidth));
    return () => ro.disconnect();
  }, []);

  const span = Math.max(1e-6, view.t1 - view.t0);
  const xOf = (t: number) => ((t - view.t0) / span) * width;
  const dtOf = (px: number) => (px / width) * span;
  const tOf = (clientX: number) => {
    const r = plotRef.current?.getBoundingClientRect();
    return r ? view.t0 + ((clientX - r.left) / r.width) * span : view.t0;
  };

  // bar lines to snap to
  const bars = useMemo(() => [...infoMap.measures.map((m) => m.startTime), infoMap.duration], [infoMap]);
  const snap = (t: number) => {
    let best = bars[0];
    for (const b of bars) if (Math.abs(b - t) < Math.abs(best - t)) best = b;
    return best;
  };
  const barIndex = (t: number) => {
    let i = 0;
    for (let k = 0; k < bars.length; k++) if (bars[k] <= t + 1e-6) i = k;
    return i;
  };

  // playhead, by ref (no re-render per frame)
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      const t = clock();
      const head = headRef.current;
      if (head) {
        const inView = t >= view.t0 && t <= view.t1;
        head.style.opacity = inView ? "1" : "0";
        if (inView) head.style.transform = `translateX(${((t - view.t0) / span) * width}px)`;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [clock, view, span, width]);

  // wheel: Ctrl/⌘ zooms around the pointer, otherwise scrolls
  useEffect(() => {
    const el = plotRef.current?.parentElement;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const rect = plotRef.current!.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const anchor = view.t0 + ((e.clientX - rect.left) / rect.width) * span;
        setView((v) => clampView(zoomAt(v, anchor, Math.exp(e.deltaY * 0.01), { min: MIN_SPAN, max: duration }), duration));
      } else if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey) {
        e.preventDefault();
        const d = ((e.shiftKey ? e.deltaY : e.deltaX) / rect.width) * span;
        setView((v) => clampView({ t0: v.t0 + d, t1: v.t1 + d }, duration));
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [view, span, duration]);

  const zoom = (factor: number) => setView((v) => clampView(zoomAt(v, (v.t0 + v.t1) / 2, factor, { min: MIN_SPAN, max: duration }), duration));

  // the stack, top layer first (saved bottom to top)
  const stack = useMemo(() => layerStack(display), [display]);
  const rows = useMemo(() => [...stack].reverse(), [stack]);
  const rowOf = useMemo(() => new Map(rows.flatMap(({ transforms: ts }, r) => ts.map((t) => [t.id, r] as const))), [rows]);
  const layerRow = (id: string) => rows.findIndex((x) => x.layer.id === id);
  // a layer being dragged to a new place in the stack: `to` is its new index, bottom = 0
  const [reorder, setReorder] = useState<{ id: string; to: number } | null>(null);

  // with a part selected, the transforms that touch it stand out and the rest step back
  const { groupOf } = useMemo(() => groupsOf(infoMap, display), [infoMap, display]);
  const masks = useMemo(() => new Map(transforms.map((t) => [t.id, layerMask(infoMap, display, groupOf, t)])), [infoMap, display, groupOf, transforms]);
  const selIndex = selectedId ? infoMap.instruments.findIndex((i) => i.id === selectedId) : -1;

  // what's selected on the Timeline: the whole piece, a layer, or a transform (and so its layer)
  const selTransform = !selectedId && context.kind === "transform" ? context.id : null;
  const selLayer = selectedId ? null : context.kind === "layer" ? context.id : selTransform ? (stack.find((x) => x.transforms.some((t) => t.id === selTransform))?.layer.id ?? null) : null;
  const wholePiece = !selectedId && context.kind === "global";

  const selectClip = (id: string) => {
    useEditor.getState().select(null);
    ui().setContext({ kind: "transform", id });
    // show the clip's effect at once: the playhead moves into it if it is elsewhere
    const clip = transforms.find((t) => t.id === id);
    const now = clock();
    if (clip && (now < clip.start || now >= clip.end)) seekScoreTime(Math.min(clip.end - 0.01, clip.start + clip.fadeIn + 0.01));
  };
  const selectLayer = (id: string) => {
    useEditor.getState().select(null);
    ui().setContext({ kind: "layer", id });
  };
  const selectWhole = () => {
    useEditor.getState().select(null);
    ui().setContext({ kind: "global" });
  };

  const addClip = (start: number, end: number, layer?: string) => {
    const id = useProject.getState().addTransform(start, end, layer ?? selLayer ?? undefined);
    ui().setRange(null);
    if (id) selectClip(id);
    else toast.info("There can be at most 64 transforms on 16 layers.");
  };
  const addAtPlayhead = (layer?: string) => {
    // at the very end there is no bar after the playhead: use the last bar
    const i = Math.min(bars.length - 2, barIndex(clock()));
    if (i < 0) return;
    addClip(bars[i], bars[Math.min(bars.length - 1, i + 4)], layer);
  };
  const addLayer = () => {
    const id = useProject.getState().addLayer(selLayer ?? undefined);
    if (id) selectLayer(id);
    else toast.info("There can be at most 16 layers.");
  };
  // T, from the editor's shortcuts
  useEditorRequest("addTransform", () => (range ? addClip(range.start, range.end, range.layer) : addAtPlayhead()));

  // drag across a track, the ruler or the pitch map: after a few px it marks a bar range;
  // a click moves the playhead to the clicked time, then does the row's `onClick` (select it)
  const rangeDrag = (e: ReactPointerEvent, onClick?: () => void, layer?: string) => {
    if (e.button !== 0) return;
    const sx = e.clientX;
    const t0 = tOf(sx);
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    let dragging = false;
    const move = (ev: PointerEvent) => {
      if (!dragging && Math.abs(ev.clientX - sx) < RANGE_SLOP) return;
      dragging = true;
      const t1 = tOf(ev.clientX);
      const a = snap(Math.min(t0, t1));
      let b = snap(Math.max(t0, t1));
      if (b <= a) b = bars[Math.min(bars.length - 1, barIndex(a) + 1)];
      ui().setRange({ start: a, end: b, ...(layer ? { layer } : {}) });
    };
    const up = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      target.removeEventListener("pointercancel", up);
      if (!dragging) {
        ui().setRange(null);
        seekScoreTime(Math.max(0, Math.min(infoMap.duration, t0)));
        onClick?.();
      }
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
    target.addEventListener("pointercancel", up);
  };

  const rangeRow = range ? (range.layer ? layerRow(range.layer) : -1) : -1;

  return (
    <section aria-label="Timeline" style={{ "--tl-label": `${LABEL}px` } as React.CSSProperties} className="relative flex min-h-0 flex-1 select-none flex-col bg-paper text-[11px]">
      {/* ruler */}
      <TrackRow
        label={
          <span className="flex w-full items-center gap-0.5">
            <ToolButton label="Zoom out" size="sm" onClick={() => zoom(1.5)} disabled={span >= duration - 1e-6}>
              <Minus size={12} aria-hidden />
            </ToolButton>
            <ToolButton label="Zoom in" size="sm" onClick={() => zoom(1 / 1.5)} disabled={span <= MIN_SPAN + 1e-6}>
              <Plus size={12} aria-hidden />
            </ToolButton>
            <span className="ml-auto" />
            <ToolButton label="New layer" size="sm" onClick={addLayer}>
              <Layers size={12} aria-hidden />
            </ToolButton>
          </span>
        }
        className="h-6"
        tour="tl-ruler"
      >
        <Ruler infoMap={infoMap} view={view} width={width} onPointerDown={(e) => rangeDrag(e)} />
      </TrackRow>

      {/* effects, above the layers (ADR 0033, 0039) */}
      <div data-tour="tl-effects" className="shrink-0">
        <EffectsRows infoMap={infoMap} view={view} width={width} />
      </div>

      {/* layers, top first: each holds transforms that don't overlap (ADR 0033) */}
      {rows.length > 0 && (
        <div className="relative max-h-[50%] min-h-[26px] shrink-0 overflow-y-auto overflow-x-hidden" data-tour="tl-layers">
          <div role="list" aria-label="Layers, top first" className="relative">
            {rows.map(({ layer, transforms: ts }, row) => {
              const index = stack.length - 1 - row;
              const selected = selLayer === layer.id;
              const dropRow = reorder ? stack.length - 1 - reorder.to : -1;
              const off = !layerActive(layer);
              return (
                <div
                  key={layer.id}
                  role="listitem"
                  aria-label={`${layer.name}${off ? " (off)" : ""}, ${ts.length} transform${ts.length === 1 ? "" : "s"}`}
                  className={cx("relative flex border-b border-line", selected && "bg-paper-3", reorder?.id === layer.id && "opacity-60")}
                  style={{ height: ROW }}
                >
                  {reorder && reorder.id !== layer.id && dropRow === row && (
                    <span aria-hidden className={cx("pointer-events-none absolute inset-x-0 z-20 h-0.5 bg-mark", reorder.to > stack.findIndex((x) => x.layer.id === reorder.id) ? "top-0" : "bottom-0")} />
                  )}
                  <LayerHeader layer={layer} index={index} count={stack.length} selected={selected} onSelect={() => selectLayer(layer.id)} onReorder={setReorder} />
                  <div
                    className={cx("relative min-w-0 flex-1 cursor-crosshair", off && "bg-[repeating-linear-gradient(135deg,transparent_0_6px,var(--line)_6px_7px)]")}
                    onPointerDown={(e) => rangeDrag(e, () => selectLayer(layer.id), layer.id)}
                    title="Click to go there and select the layer; drag across bars to mark a passage on it"
                  />
                </div>
              );
            })}
            {/* every transform in one place, so a drag to another layer moves it without remounting it */}
            <div className="pointer-events-none absolute inset-y-0 right-0 overflow-hidden" style={{ left: LABEL + 1 }}>
              {rangeRow >= 0 && range && (
                <span className="pointer-events-auto absolute flex items-center gap-1" style={{ top: rangeRow * ROW + 3, left: Math.min(width - 150, Math.max(0, xOf(range.end) + 4)) }}>
                  <AddRangeButtons onAdd={() => addClip(range.start, range.end, range.layer)} onClear={() => ui().setRange(null)} />
                </span>
              )}
              {transforms.map((c) => {
                const row = rowOf.get(c.id) ?? 0;
                const mask = masks.get(c.id);
                const layer = rows[row]?.layer;
                return (
                  <TransformBlock
                    key={c.id}
                    clip={c}
                    top={row * ROW + 3}
                    left={xOf(c.start)}
                    width={Math.max(6, xOf(c.end) - xOf(c.start))}
                    pxPerSec={width / span}
                    selected={selTransform === c.id}
                    dim={selIndex >= 0 && !mask?.[selIndex]}
                    off={layer ? !layerActive(layer) : false}
                    dtOf={dtOf}
                    snap={snap}
                    bars={bars}
                    barIndex={barIndex}
                    row={row}
                    rows={rows.map((x) => x.layer.id)}
                    onSelect={() => selectClip(c.id)}
                  />
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* the whole piece: selecting it edits everything (Display) */}
      <TrackRow label={<span className={cx("truncate text-[12px]", wholePiece ? "font-medium text-ink" : "text-ink-2")}>Whole piece</span>} selected={wholePiece} className="h-7" tour="tl-whole">
        <div className="absolute inset-0 cursor-crosshair" onPointerDown={(e) => rangeDrag(e, selectWhole)} title="Click to go there and edit the whole piece; drag across bars to mark a passage">
          {/* the track's name is in its row; the bar says only how to start, while there is nothing on the Timeline yet */}
          <span
            className={cx(
              "pointer-events-none absolute inset-x-0.5 inset-y-1 flex items-center rounded-[var(--radius-xs)] border px-2 text-[11px] transition-colors",
              wholePiece ? "border-ink-3 bg-paper-2 text-ink-2" : "border-transparent bg-paper-3 text-ink-3",
            )}
          >
            {transforms.length === 0 && !range && <span className="min-w-0 truncate">Drag across bars, or press T, to change a passage</span>}
          </span>
        </div>
        {range && rangeRow < 0 && (
          <span className="absolute top-1 flex items-center gap-1" style={{ left: Math.min(width - 150, Math.max(0, xOf(range.end) + 4)) }}>
            <AddRangeButtons onAdd={() => addClip(range.start, range.end)} onClear={() => ui().setRange(null)} />
          </span>
        )}
      </TrackRow>

      {/* pitch map */}
      <div className="flex min-h-[40px] flex-1 border-b border-line">
        <div className="flex w-[var(--tl-label)] shrink-0 items-start border-r border-line px-2 py-1.5 text-[12px] text-ink-3">Pitch</div>
        <div ref={plotRef} className="relative min-w-0 flex-1 cursor-crosshair overflow-hidden" onPointerDown={(e) => rangeDrag(e)} title="Click to go there; drag across bars to mark a passage for a transform">
          <PitchMap infoMap={infoMap} display={display} view={view} />
        </div>
      </div>

      {/* the marked passage and the playhead, across every row, over the plot column */}
      <div className="pointer-events-none absolute inset-y-0 right-0 overflow-hidden" style={{ left: LABEL + 1 }} aria-hidden>
        {/* a marked passage is the one functional blue (ADR 0048), like a range on the Sync score */}
        {range && <div className="absolute inset-y-0 border-x border-mark/60 bg-mark-soft" style={{ left: xOf(range.start), width: Math.max(2, xOf(range.end) - xOf(range.start)) }} />}
        <div
          ref={headRef}
          className="absolute inset-y-0 left-0 w-px bg-accent before:absolute before:-left-[3px] before:top-0 before:h-1.5 before:w-[7px] before:rounded-b-[2px] before:bg-accent"
          style={{ opacity: 0 }}
        />
      </div>
    </section>
  );
}

function AddRangeButtons({ onAdd, onClear }: { onAdd: () => void; onClear: () => void }) {
  return (
    <>
      <button type="button" onClick={onAdd} className="press flex h-[18px] items-center gap-1 rounded-full bg-accent px-2 text-[11px] font-medium text-paper hover:bg-accent-2">
        <Plus size={11} aria-hidden />
        Add transform
      </button>
      <button
        type="button"
        onClick={onClear}
        aria-label="Clear the marked passage"
        title="Clear the marked passage"
        className="press grid h-[18px] w-[18px] place-items-center rounded-full bg-paper-2 text-ink-2 shadow-xs hover:text-ink"
      >
        <X size={11} aria-hidden />
      </button>
    </>
  );
}

function clampView(v: View, duration: number): View {
  const span = Math.min(duration, v.t1 - v.t0);
  const t0 = Math.max(0, Math.min(duration - span, v.t0));
  return { t0, t1: t0 + span };
}

function TrackRow({
  label,
  children,
  selected,
  className,
  style,
  tour,
}: {
  label: ReactNode;
  children: ReactNode;
  selected?: boolean;
  className?: string;
  style?: React.CSSProperties;
  tour?: string;
}) {
  return (
    <div className={cx("flex shrink-0 border-b border-line", selected && "bg-paper-3", className)} style={style} data-tour={tour}>
      <div className={cx("flex w-[var(--tl-label)] shrink-0 items-center border-r border-line px-2 text-ink-3", selected && SELECTED_ROW)}>{label}</div>
      <div className="relative min-w-0 flex-1 overflow-hidden">{children}</div>
    </div>
  );
}

function Ruler({ infoMap, view, width, onPointerDown }: { infoMap: InfoMap; view: View; width: number; onPointerDown: (e: ReactPointerEvent) => void }) {
  const span = view.t1 - view.t0;
  const pxPerBar = (width / span) * (infoMap.duration / Math.max(1, infoMap.measures.length));
  // a round step (1, 2, 5, 10, 20, …) that leaves room for the numbers
  const need = Math.max(1, Math.ceil(32 / Math.max(1, pxPerBar)));
  const every = [1, 2, 5, 10, 20, 50, 100, 200, 500].find((s) => s >= need) ?? need;
  // the step fits the average bar; where the tempo makes bars shorter, a number that has no room is left out
  const ticks: Array<{ measure: InfoMap["measures"][number]; x: number }> = [];
  for (let i = 0; i < infoMap.measures.length; i += every) {
    const measure = infoMap.measures[i];
    if (measure.startTime < view.t0 || measure.startTime > view.t1) continue;
    const x = ((measure.startTime - view.t0) / span) * width;
    const last = ticks[ticks.length - 1];
    if (!last || x - last.x >= RULER_LABEL) ticks.push({ measure, x });
  }
  return (
    <div
      className="absolute inset-0 cursor-pointer"
      onPointerDown={onPointerDown}
      title="Click to go there; drag across bars to mark a passage"
      role="presentation"
    >
      {ticks.map(({ measure: m, x }) => (
        <span key={m.number} title={`Bar ${barNumber(infoMap, m.number)}`} className="tnum absolute top-0 h-full border-l border-line-strong pl-1 leading-6 text-ink-3" style={{ left: x }}>
          {m.label ?? m.number}
        </span>
      ))}
    </div>
  );
}

function PitchMap({ infoMap, display, view }: { infoMap: InfoMap; display: DisplaySettings; view: View }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  // only what the roll reads, so dragging a part on the Viewer doesn't rebuild or redraw it
  const { sections, visibleParts, sectionColors, colors: partOverrides, groups, groupOf } = display;
  // each note in its part's color (its color group's base, or its own pick)
  const colorById = useMemo(
    () => partColors(infoMap, { ...display, sections, sectionColors, colors: partOverrides, groups, groupOf } as DisplaySettings),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the color inputs, not positions
    [infoMap, sections, sectionColors, partOverrides, groups, groupOf],
  );
  const index = useMemo(() => buildRollIndex(infoMap, [], { sections } as DisplaySettings), [infoMap, sections]);

  useEffect(() => {
    const el = canvasRef.current?.parentElement;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || size.w === 0 || size.h === 0) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(size.w * dpr);
    canvas.height = Math.round(size.h * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const css = getComputedStyle(canvas);
    const line = css.getPropertyValue("--line").trim() || "#ddd";
    const ink3 = css.getPropertyValue("--ink-3").trim() || "#777";
    ctx.clearRect(0, 0, size.w, size.h);
    const span = Math.max(1e-6, view.t1 - view.t0);
    const xOf = (t: number) => ((t - view.t0) / span) * size.w;
    const lo = index.minPitch - 1;
    const hi = index.maxPitch + 1;
    const yOf = (p: number) => ((hi - p) / Math.max(1, hi - lo)) * size.h;
    ctx.strokeStyle = line;
    let lastLine = -Infinity;
    for (const m of infoMap.measures) {
      if (m.startTime < view.t0 || m.startTime > view.t1) continue;
      const x = Math.round(xOf(m.startTime)) + 0.5;
      if (x - lastLine < BAR_LINE_GAP) continue;
      lastLine = x;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, size.h);
      ctx.stroke();
    }
    const visible = new Set(visibleParts);
    const h = Math.max(1.5, Math.min(6, size.h / Math.max(1, hi - lo) - 0.5));
    const notes = queryWindow(index, view.t0, view.t1);
    ctx.globalAlpha = notes.length > size.w * 4 ? 0.55 : 0.85;
    for (const n of notes) {
      if (!visible.has(index.parts[n.part])) continue;
      const x0 = xOf(n.start);
      ctx.fillStyle = colorById[index.parts[n.part]] ?? ink3;
      ctx.fillRect(x0, yOf(n.pitch) - h / 2, Math.max(1, xOf(n.end) - x0 - 0.5), h);
    }
    ctx.globalAlpha = 1;
  }, [size, view, index, infoMap, visibleParts, colorById]);

  return <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" aria-label="Pitch map: the score's notes by pitch over time, colored by section" role="img" />;
}

/** Drag helper: calls `onMove(dx)` with the pointer's travel since the press. */
function dragHandler(onMove: (dx: number, dy: number) => void, onEnd?: () => void) {
  return (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    const startX = e.clientX;
    const startY = e.clientY;
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => onMove(ev.clientX - startX, ev.clientY - startY);
    const up = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      target.removeEventListener("pointercancel", up);
      onEnd?.();
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
    target.addEventListener("pointercancel", up);
  };
}

/**
 * A layer's row header (ADR 0032): on/off, the name (double-click to rename),
 * the opacity when it isn't 100 %, and a grip to drag it up or down the stack
 * (or arrow keys on the grip).
 */
function LayerHeader({
  layer: clip,
  index,
  count,
  selected,
  onSelect,
  onReorder,
}: {
  layer: TransformLayer;
  index: number;
  count: number;
  selected: boolean;
  onSelect: () => void;
  onReorder: (r: { id: string; to: number } | null) => void;
}) {
  const p = useProject.getState;
  const [draft, setDraft] = useState<string | null>(null);
  const on = clip.enabled !== false;
  const gripToken = useRef(0);
  // the row went away mid-drag: stop tracking the drag (nothing was changed yet)
  useEffect(() => () => abandonDrag(gripToken.current), []);
  const opacity = clip.opacity ?? 1;

  const grip = (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    onSelect();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const sy = e.clientY;
    let to = index;
    let cancelled = false;
    const token = beginDrag({
      cancel: () => {
        cancelled = true;
        onReorder(null);
      },
    });
    gripToken.current = token;
    const move = (ev: PointerEvent) => {
      if (cancelled) return;
      // rows run top layer first: moving down the list is down the stack
      to = Math.max(0, Math.min(count - 1, index - Math.round((ev.clientY - sy) / ROW)));
      onReorder({ id: clip.id, to });
    };
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      endDrag(token);
      if (cancelled) return;
      onReorder(null);
      if (to !== index) p().moveLayer(clip.id, to);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };

  return (
    <div className={cx("flex w-[var(--tl-label)] shrink-0 items-center gap-0.5 border-r border-line pl-0.5 pr-1 text-ink-2", selected && SELECTED_ROW)}>
      <button
        type="button"
        onPointerDown={grip}
        onKeyDown={(e) => {
          if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
          e.preventDefault();
          e.stopPropagation();
          p().moveLayer(clip.id, index + (e.key === "ArrowUp" ? 1 : -1));
        }}
        aria-label={`Move ${clip.name} up or down the stack (layer ${count - index} of ${count} from the top). Drag, or use the up and down arrow keys.`}
        title="Drag to change the order: higher layers apply on top"
        className="grid h-5 w-3.5 shrink-0 cursor-grab place-items-center rounded-[var(--radius-xs)] text-ink-4 transition-colors hover:text-ink active:cursor-grabbing"
      >
        <GripVertical size={12} aria-hidden />
      </button>
      <button
        type="button"
        onClick={() => p().updateLayer(clip.id, { enabled: on ? false : undefined })}
        aria-pressed={on}
        aria-label={on ? `Turn ${clip.name} off` : `Turn ${clip.name} on`}
        title={on ? "On: click to turn this layer off" : "Off: click to turn it on"}
        className="press grid h-5 w-5 shrink-0 place-items-center rounded-[var(--radius-xs)] hover:bg-paper-4"
      >
        {on ? <Eye size={12} aria-hidden /> : <EyeOff size={12} aria-hidden className="text-ink-3" />}
      </button>
      {draft === null ? (
        <button
          type="button"
          onClick={onSelect}
          onDoubleClick={() => setDraft(clip.name)}
          title="Double-click to rename"
          className={cx("min-w-0 flex-1 truncate text-left text-[12px] transition-colors hover:text-ink", selected && "font-medium text-ink", !on && "text-ink-3 line-through decoration-ink-3/60")}
        >
          {clip.name}
        </button>
      ) : (
        <input
          autoFocus
          value={draft}
          maxLength={80}
          aria-label="Layer name"
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            if (draft.trim()) p().updateLayer(clip.id, { name: draft.trim() });
            setDraft(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            if (e.key === "Escape") {
              e.preventDefault();
              setDraft(null);
            }
          }}
          className="min-w-0 flex-1 rounded-[var(--radius-xs)] border border-line-strong bg-paper-2 px-1 text-[12px] text-ink"
        />
      )}
      {opacity < 1 && <span className="tnum shrink-0 text-[10.5px] text-ink-3" title="Layer opacity">{Math.round(opacity * 100)}%</span>}
    </div>
  );
}

function TransformBlock({
  clip,
  top,
  left,
  width,
  pxPerSec,
  selected,
  dim,
  dtOf,
  snap,
  bars,
  barIndex,
  off,
  row,
  rows,
  onSelect,
}: {
  clip: Transform;
  top: number;
  left: number;
  width: number;
  pxPerSec: number;
  selected: boolean;
  dim: boolean;
  dtOf: (px: number) => number;
  snap: (t: number) => number;
  bars: number[];
  barIndex: (t: number) => number;
  /** its layer is off or at 0 % */
  off: boolean;
  /** its layer's row (top first), and every layer's id by row */
  row: number;
  rows: string[];
  onSelect: () => void;
}) {
  const p = useProject.getState;
  const update = (patch: Partial<Omit<Transform, "id">>) => p().updateTransform(clip.id, patch);
  // the clip's row went away mid-drag (Timeline hidden, layer deleted): close the drag's undo step
  const [liveEnd] = useState(() => ({ current: null as (() => void) | null }));
  useEffect(() => () => liveEnd.current?.(), [liveEnd]);
  // each drag is one undo step; nothing is recorded until the pointer actually moves
  // Esc or ⌘Z mid-drag cancels it: the clip goes back and later moves do nothing
  const gestureDrag = (apply: (dt: number, dy: number) => void) => {
    let end: (() => void) | null = null;
    let cancelled = false;
    return (e: ReactPointerEvent) => {
      cancelled = false;
      end = null;
      dragHandler(
        (dx, dy) => {
          if (cancelled) return;
          if (!end) {
            if (Math.abs(dx) < 3 && Math.abs(dy) < ROW / 2) return;
            end = startGestureDrag(() => {
              cancelled = true;
              liveEnd.current = null;
            });
            liveEnd.current = end;
          }
          apply(dtOf(dx), dy);
        },
        () => {
          end?.();
          end = null;
          liveEnd.current = null;
        },
      )(e);
    };
  };
  const len = clip.end - clip.start;
  const last = bars[bars.length - 1];
  // moving: along the bars, and up or down to another layer; it stops against its neighbors
  const place = (s0: number, layer: string): { start: number; end: number } | null => {
    const d = p().display;
    if (!d) return null;
    // the whole clip stays inside the piece: it stops at the last bar line
    let s = Math.max(0, snap(Math.min(s0, last - len)));
    if (s >= last) s = bars[Math.max(0, bars.length - 2)];
    let e = Math.min(last, snap(s + len));
    if (e <= s) e = bars[Math.min(bars.length - 1, barIndex(s) + 1)];
    if (layerFree(d, layer, s, e, clip.id)) return { start: s, end: e };
    // against the neighbor it runs into: the nearest free place of the same length
    const others = (d.transforms ?? []).filter((t) => t.id !== clip.id && layerOf(d, t) === layer);
    const tries = others.flatMap((t) => [t.end, t.start - (e - s)]).filter((x) => x >= 0 && x + (e - s) <= last + 1e-6);
    tries.sort((a, b) => Math.abs(a - s) - Math.abs(b - s));
    for (const x of tries) if (layerFree(d, layer, x, x + (e - s), clip.id)) return { start: x, end: x + (e - s) };
    return null;
  };
  const body = gestureDrag((dt, dy) => {
    const want = Math.max(0, Math.min(rows.length - 1, row + Math.round(dy / ROW)));
    const layer = rows[want] ?? rows[row];
    // onto the layer under the pointer when there's room there, else along its own
    const there = place(clip.start + dt, layer);
    if (there) return update({ ...there, layer });
    const here = layer !== rows[row] ? place(clip.start + dt, rows[row]) : null;
    if (here) update(here);
  });
  const toRow = (n: number) => {
    const layer = rows[row + n];
    const d = p().display;
    if (!layer || !d) return;
    if (layerFree(d, layer, clip.start, clip.end, clip.id)) update({ layer });
  };
  const edgeL = gestureDrag((dt) => {
    const s = snap(clip.start + dt);
    if (s < clip.end) update({ start: Math.max(0, s) });
  });
  const edgeR = gestureDrag((dt) => {
    const e = Math.min(last, snap(clip.end + dt));
    if (e > clip.start) update({ end: e });
  });
  const shiftBars = (n: number, stretch: boolean) => {
    const last = bars.length - 1;
    const i1 = Math.max(0, Math.min(last, barIndex(clip.end - 1e-6) + 1 + n));
    if (stretch) {
      if (bars[i1] > clip.start) update({ end: bars[i1] });
      return;
    }
    const i0 = Math.max(0, Math.min(last - 1, barIndex(clip.start) + n));
    const span = barIndex(clip.end - 1e-6) + 1 - barIndex(clip.start);
    update({ start: bars[i0], end: bars[Math.min(last, i0 + span)] });
  };
  const changesColor = Boolean(clip.rule && Object.keys(clip.rule).length) || Boolean(clip.shift);
  const pulls = Boolean(clip.movement?.pull);
  const swatch = clip.rule?.hue?.base;
  const fadeIn = Math.min(width / 2, clip.fadeIn * pxPerSec);
  const fadeOut = Math.min(width / 2, clip.fadeOut * pxPerSec);
  // fade handles: drag along the clip to set how long it takes to come in or go out
  // (at most half the clip each, like the panel's fields)
  const mode = `${clip.invert ? "Inverted · " : ""}${clip.combine === "add" ? "Add" : "Replace"}`;
  const fadeInDrag = gestureDrag((dt) => update({ fadeIn: Math.max(0, Math.min(len / 2, clip.fadeIn + dt)) }));
  const fadeOutDrag = gestureDrag((dt) => update({ fadeOut: Math.max(0, Math.min(len / 2, clip.fadeOut - dt)) }));

  return (
    <div className={cx("group/clip pointer-events-auto absolute h-[18px]", (dim || off) && "opacity-40")} style={{ top, left, width }}>
      <button
        type="button"
        onPointerDown={(e) => {
          onSelect();
          body(e);
        }}
        onKeyDown={(e) => {
          if (e.key === "Delete" || e.key === "Backspace") {
            e.preventDefault();
            p().removeTransform(clip.id);
          }
          if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
            e.preventDefault();
            e.stopPropagation();
            shiftBars(e.key === "ArrowLeft" ? -1 : 1, e.shiftKey);
          }
          // Alt+↑ / ↓: to the layer above or below, when it's free there
          if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
            e.preventDefault();
            e.stopPropagation();
            toRow(e.key === "ArrowUp" ? -1 : 1);
          }
        }}
        aria-pressed={selected}
        aria-label={`${clip.name}${off ? " (off)" : ""}${clip.invert ? ", inverted" : ""}, ${clip.combine === "add" ? "adds to" : "replaces"} what's below. Arrow keys move it by a bar; Shift+arrows change its length; Alt+up or down moves it to another layer; Delete removes it.`}
        title={`${clip.name} · ${mode}`}
        // a clip is a slip of paper on its layer; the selected one is ink, so it can't be missed
        className={cx(
          "absolute inset-0 flex cursor-grab items-center gap-1 overflow-hidden rounded-[var(--radius-xs)] border px-1.5 text-[11px] font-medium transition-colors active:cursor-grabbing",
          off && "border-dashed",
          selected ? "border-accent bg-accent text-paper" : "border-line-strong bg-paper-2 text-ink-2 shadow-xs hover:border-ink-3 hover:text-ink",
        )}
      >
        {/* fades as ramps at the ends */}
        {fadeIn > 1 && <span aria-hidden className={cx("pointer-events-none absolute inset-y-0 left-0 bg-gradient-to-r to-transparent", selected ? "from-paper/70" : "from-paper-4")} style={{ width: fadeIn }} />}
        {fadeOut > 1 && <span aria-hidden className={cx("pointer-events-none absolute inset-y-0 right-0 bg-gradient-to-l to-transparent", selected ? "from-paper/70" : "from-paper-4")} style={{ width: fadeOut }} />}
        {swatch && <span aria-hidden className={cx("relative h-2 w-2 shrink-0 rounded-full border", selected ? "border-paper/60" : "border-line-strong")} style={{ background: swatch }} />}
        {!swatch && changesColor && <span aria-hidden className="relative h-2 w-2 shrink-0 rounded-full bg-gradient-to-r from-sec-brass to-sec-woodwinds" />}
        {pulls && <Crosshair size={10} aria-hidden className="relative shrink-0" />}
        <span className="relative truncate">{clip.name}</span>
        {/* how it combines, where there is room; the tooltip and the accessible name always say it */}
        {width >= MODE_ROOM && <span className="relative ml-auto shrink-0 pl-1 text-[10px] font-normal opacity-70">{mode}</span>}
      </button>
      {/* fade handles, shown on hover or when selected */}
      {width > 24 && (
        <>
          <span
            onPointerDown={(e) => {
              e.stopPropagation();
              onSelect();
              fadeInDrag(e);
            }}
            title="Drag to fade in"
            aria-hidden
            className={cx("absolute -top-px z-10 h-2 w-2 -translate-x-1/2 cursor-ew-resize rounded-full border border-accent bg-paper-2 transition-transform hover:scale-125", selected ? "" : "hidden group-hover/clip:block")}
            style={{ left: Math.max(4, fadeIn) }}
          />
          <span
            onPointerDown={(e) => {
              e.stopPropagation();
              onSelect();
              fadeOutDrag(e);
            }}
            title="Drag to fade out"
            aria-hidden
            className={cx("absolute -top-px z-10 h-2 w-2 translate-x-1/2 cursor-ew-resize rounded-full border border-accent bg-paper-2 transition-transform hover:scale-125", selected ? "" : "hidden group-hover/clip:block")}
            style={{ right: Math.max(4, fadeOut) }}
          />
        </>
      )}
      <span onPointerDown={edgeL} className="absolute inset-y-0 left-0 w-1.5 cursor-ew-resize" aria-hidden />
      <span onPointerDown={edgeR} className="absolute inset-y-0 right-0 w-1.5 cursor-ew-resize" aria-hidden />
    </div>
  );
}
