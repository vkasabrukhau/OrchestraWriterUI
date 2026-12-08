"use client";

import { partColors } from "@/lib/visualizer/scene";
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { Minus, Plus } from "lucide-react";
import type { InfoMap } from "@/shared/info-map";
import type { DisplaySettings } from "@/shared/project-file";
import { buildRollIndex, queryWindow, zoomAt } from "@/lib/sync/roll";
import { useEditor } from "@/lib/store/editor";
import { useCustomizeUi, stackRows, type EffectClip, type TransformClip } from "@/lib/store/customize-ui";
import { useProjectTiming } from "@/lib/store/useProjectTiming";
import { cx } from "@/lib/utils/format";
import { SHOW_LATER_PHASE } from "@/lib/editor/later-phase";
import { ToolButton } from "@/components/editor/parts";
import { barNumber } from "@/components/music/bars";

/** the track-name column, px */
const LABEL = 92;
const ROW = 22;
const MIN_SPAN = 2;
/** shortest transform, score seconds */
const MIN_CLIP = 0.5;

type View = { t0: number; t1: number };

/**
 * The Timeline (ADR 0027): under the Viewer, beside the Editor panel. A bar
 * ruler, the pitch map (the Sync roll's notes on the score's clock, so it
 * works without a recording), then the tracks:
 * - Main: the whole piece; selecting it edits everything (the Editor panel's Global)
 * - Transforms: clips that stretch over a passage; overlapping clips stack into rows
 * - Effects: short effects at a point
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
  const transforms = useCustomizeUi((s) => s.transforms);
  const effects = useCustomizeUi((s) => s.effects);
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

  const rows = useMemo(() => stackRows(transforms), [transforms]);
  const rowCount = Math.max(1, ...[...rows.values()].map((r) => r + 1));
  const mainSelected = !selectedId && context.kind === "global";
  const playhead = () => Math.max(0, Math.min(duration - MIN_CLIP, clock()));

  const selectClip = (kind: "transform" | "effect", id: string) => {
    useEditor.getState().select(null);
    ui().setContext({ kind, id });
  };

  return (
    <section aria-label="Timeline" style={{ "--tl-label": `${LABEL}px` } as React.CSSProperties} className="relative flex min-h-0 flex-1 flex-col bg-paper text-[11px]">
      {/* ruler */}
      <TrackRow
        label={
          <span className="flex items-center gap-0.5">
            <ToolButton label="Zoom out" size="sm" onClick={() => zoom(1.5)} disabled={span >= duration - 1e-6}>
              <Minus size={12} aria-hidden />
            </ToolButton>
            <ToolButton label="Zoom in" size="sm" onClick={() => zoom(1 / 1.5)} disabled={span <= MIN_SPAN + 1e-6}>
              <Plus size={12} aria-hidden />
            </ToolButton>
          </span>
        }
        className="h-6"
      >
        <Ruler infoMap={infoMap} view={view} width={width} onSeek={(t) => seekScoreTime(t)} />
      </TrackRow>

      {/* pitch map */}
      <div className="flex min-h-[40px] flex-1 border-b border-line">
        <div className="flex w-[var(--tl-label)] shrink-0 items-start border-r border-line px-2 py-1 text-ink-3">Pitch</div>
        <div ref={plotRef} className="relative min-w-0 flex-1 overflow-hidden">
          <PitchMap infoMap={infoMap} display={display} view={view} />
        </div>
      </div>

      {/* the clip tracks are later phase (ADR 0029): hidden, kept for when they are built */}
      {SHOW_LATER_PHASE && (
        <>
      {/* Main */}
      <TrackRow label="Main" className="h-7">
        <button
          type="button"
          onClick={() => {
            useEditor.getState().select(null);
            ui().setContext({ kind: "global" });
          }}
          aria-pressed={mainSelected}
          aria-label="Main (whole piece)"
          className={cx(
            "absolute inset-y-1 rounded-[var(--radius-xs)] border px-2 text-left text-[11px] font-medium",
            mainSelected ? "border-ink bg-ink text-paper" : "border-line-strong bg-paper-3 text-ink-2 hover:text-ink",
          )}
          style={{ left: Math.max(0, xOf(0)), right: Math.max(0, width - xOf(duration)) }}
        >
          Main
        </button>
      </TrackRow>

      {/* Transforms */}
      <TrackRow
        label={
          <TrackLabel
            name="Transforms"
            add="Add transform"
            onAdd={() => {
              const at = playhead();
              ui().addTransform(at, Math.min(duration - at, Math.min(duration / 8, Math.max(4, span / 6))));
            }}
          />
        }
        style={{ height: rowCount * ROW + 8 }}
      >
        {transforms.map((c) => (
          <TransformBlock
            key={c.id}
            clip={c}
            top={4 + (rows.get(c.id) ?? 0) * ROW}
            left={xOf(c.start)}
            width={Math.max(6, xOf(c.end) - xOf(c.start))}
            selected={!selectedId && context.kind === "transform" && context.id === c.id}
            dtOf={dtOf}
            duration={duration}
            onSelect={() => selectClip("transform", c.id)}
          />
        ))}
      </TrackRow>

      {/* Effects */}
      <TrackRow label={<TrackLabel name="Effects" add="Add effect" onAdd={() => ui().addEffect(playhead())} />} className="h-7">
        {effects.map((e) => (
          <EffectMark
            key={e.id}
            effect={e}
            left={xOf(e.at)}
            selected={!selectedId && context.kind === "effect" && context.id === e.id}
            dtOf={dtOf}
            duration={duration}
            onSelect={() => selectClip("effect", e.id)}
          />
        ))}
      </TrackRow>

        </>
      )}

      {/* one playhead across every row, over the plot column */}
      <div className="pointer-events-none absolute inset-y-0 right-0 overflow-hidden" style={{ left: LABEL + 1 }} aria-hidden>
        <div ref={headRef} className="absolute inset-y-0 left-0 w-px bg-brass" style={{ opacity: 0 }} />
      </div>
    </section>
  );
}

function clampView(v: View, duration: number): View {
  const span = Math.min(duration, v.t1 - v.t0);
  const t0 = Math.max(0, Math.min(duration - span, v.t0));
  return { t0, t1: t0 + span };
}

function TrackRow({ label, children, className, style }: { label: ReactNode; children: ReactNode; className?: string; style?: React.CSSProperties }) {
  return (
    <div className={cx("flex shrink-0 border-b border-line", className)} style={style}>
      <div className="flex w-[var(--tl-label)] shrink-0 items-center border-r border-line px-2 text-ink-3">{label}</div>
      <div className="relative min-w-0 flex-1 overflow-hidden">{children}</div>
    </div>
  );
}

function TrackLabel({ name, add, onAdd }: { name: string; add: string; onAdd: () => void }) {
  return (
    <span className="flex w-full items-center justify-between">
      {name}
      <ToolButton label={add} size="sm" onClick={onAdd}>
        <Plus size={12} aria-hidden />
      </ToolButton>
    </span>
  );
}

function Ruler({ infoMap, view, width, onSeek }: { infoMap: InfoMap; view: View; width: number; onSeek: (t: number) => void }) {
  const span = view.t1 - view.t0;
  const pxPerBar = (width / span) * (infoMap.duration / Math.max(1, infoMap.measures.length));
  // a round step (1, 2, 5, 10, 20, …) that leaves room for the numbers
  const need = Math.max(1, Math.ceil(32 / Math.max(1, pxPerBar)));
  const every = [1, 2, 5, 10, 20, 50, 100, 200, 500].find((s) => s >= need) ?? need;
  return (
    <div
      className="absolute inset-0 cursor-pointer"
      onPointerDown={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        onSeek(view.t0 + ((e.clientX - r.left) / r.width) * span);
      }}
      role="presentation"
    >
      {infoMap.measures.map((m, i) => {
        if (m.startTime < view.t0 || m.startTime > view.t1 || i % every !== 0) return null;
        const x = ((m.startTime - view.t0) / span) * width;
        return (
          <span key={m.number} title={`Bar ${barNumber(infoMap, m.number)}`} className="tnum absolute top-0 h-full border-l border-line pl-1 leading-6 text-ink-3" style={{ left: x }}>
            {m.label ?? m.number}
          </span>
        );
      })}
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
    for (const m of infoMap.measures) {
      if (m.startTime < view.t0 || m.startTime > view.t1) continue;
      const x = Math.round(xOf(m.startTime)) + 0.5;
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
function useDrag(onMove: (dx: number) => void, onEnd?: () => void) {
  return (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    const startX = e.clientX;
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => onMove(ev.clientX - startX);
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

function TransformBlock({
  clip,
  top,
  left,
  width,
  selected,
  dtOf,
  duration,
  onSelect,
}: {
  clip: TransformClip;
  top: number;
  left: number;
  width: number;
  selected: boolean;
  dtOf: (px: number) => number;
  duration: number;
  onSelect: () => void;
}) {
  const update = useCustomizeUi((s) => s.updateTransform);
  const remove = useCustomizeUi((s) => s.removeTransform);
  const start = useDrag((dx) => {
    const len = clip.end - clip.start;
    const s = Math.max(0, Math.min(duration - len, clip.start + dtOf(dx)));
    update(clip.id, { start: s, end: s + len });
  });
  const edgeL = useDrag((dx) => update(clip.id, { start: Math.max(0, Math.min(clip.end - MIN_CLIP, clip.start + dtOf(dx))) }));
  const edgeR = useDrag((dx) => update(clip.id, { end: Math.min(duration, Math.max(clip.start + MIN_CLIP, clip.end + dtOf(dx))) }));

  return (
    <div className="absolute h-[18px]" style={{ top, left, width }}>
      <button
        type="button"
        onPointerDown={(e) => {
          onSelect();
          start(e);
        }}
        onKeyDown={(e) => {
          if (e.key === "Delete" || e.key === "Backspace") remove(clip.id);
          if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
            e.preventDefault();
            const d = (e.key === "ArrowLeft" ? -1 : 1) * (e.shiftKey ? 5 : 0.5);
            const len = clip.end - clip.start;
            const s = Math.max(0, Math.min(duration - len, clip.start + d));
            update(clip.id, { start: s, end: s + len });
          }
        }}
        aria-pressed={selected}
        aria-label={`${clip.name} (${clip.mode})`}
        className={cx(
          "absolute inset-0 flex cursor-grab items-center gap-1 overflow-hidden rounded-[var(--radius-xs)] border px-1.5 text-[10.5px] font-medium active:cursor-grabbing",
          selected ? "border-brass-3 bg-brass text-[#1d1a16]" : "border-brass/60 bg-brass-soft text-ink hover:border-brass",
        )}
      >
        <span className="truncate">{clip.name}</span>
        <span className="ml-auto shrink-0 text-[9.5px] uppercase opacity-70">{clip.mode === "stack" ? "Stack" : "Over"}</span>
      </button>
      <span onPointerDown={edgeL} className="absolute inset-y-0 left-0 w-1.5 cursor-ew-resize" aria-hidden />
      <span onPointerDown={edgeR} className="absolute inset-y-0 right-0 w-1.5 cursor-ew-resize" aria-hidden />
    </div>
  );
}

function EffectMark({
  effect,
  left,
  selected,
  dtOf,
  duration,
  onSelect,
}: {
  effect: EffectClip;
  left: number;
  selected: boolean;
  dtOf: (px: number) => number;
  duration: number;
  onSelect: () => void;
}) {
  const update = useCustomizeUi((s) => s.updateEffect);
  const remove = useCustomizeUi((s) => s.removeEffect);
  const at0 = effect.at;
  const drag = useDrag((dx) => update(effect.id, { at: Math.max(0, Math.min(duration, at0 + dtOf(dx))) }));
  return (
    <button
      type="button"
      onPointerDown={(e) => {
        onSelect();
        drag(e);
      }}
      onKeyDown={(e) => {
        if (e.key === "Delete" || e.key === "Backspace") remove(effect.id);
      }}
      aria-pressed={selected}
      aria-label={effect.name}
      className="absolute top-1/2 grid h-5 w-5 -translate-x-1/2 -translate-y-1/2 cursor-grab place-items-center"
      style={{ left }}
    >
      <span className={cx("h-2.5 w-2.5 rotate-45 rounded-[2px] border", selected ? "border-brass-3 bg-brass" : "border-brass bg-brass-soft")} />
    </button>
  );
}
