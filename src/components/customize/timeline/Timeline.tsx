"use client";

import { partColors } from "@/lib/visualizer/scene";
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { Crosshair, Minus, Plus, X } from "lucide-react";
import type { InfoMap } from "@/shared/info-map";
import type { DisplaySettings } from "@/shared/project-file";
import { buildRollIndex, queryWindow, zoomAt } from "@/lib/sync/roll";
import { useEditor, useEditorRequest } from "@/lib/store/editor";
import { useCustomizeUi, stackRows, type EffectClip } from "@/lib/store/customize-ui";
import { useProject } from "@/lib/store/project";
import { startGestureDrag } from "@/lib/editor/drag";
import { displayRules } from "@/lib/visualizer/glow/display-rules";
import type { Transform } from "@/shared/display";
import { useProjectTiming } from "@/lib/store/useProjectTiming";
import { cx } from "@/lib/utils/format";
import { SHOW_LATER_PHASE } from "@/lib/editor/later-phase";
import { ToolButton } from "@/components/editor/parts";
import { barNumber } from "@/components/music/bars";

/** the track-name column, px */
const LABEL = 92;
const ROW = 22;
const MIN_SPAN = 2;
/** px of pointer travel before a press on the ruler becomes a range */
const RANGE_SLOP = 4;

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
  const range = useCustomizeUi((s) => s.range);
  const effects = useCustomizeUi((s) => s.effects);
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

  const rows = useMemo(() => stackRows(transforms), [transforms]);
  const rowCount = Math.max(1, ...[...rows.values()].map((r) => r + 1));

  // with a part selected, its transforms stand out and the rest step back
  const masks = useMemo(() => new Map(displayRules(infoMap, display).transforms.map(({ t, mask }) => [t.id, mask])), [infoMap, display]);
  const selIndex = selectedId ? infoMap.instruments.findIndex((i) => i.id === selectedId) : -1;

  const selectClip = (id: string) => {
    useEditor.getState().select(null);
    ui().setContext({ kind: "transform", id });
    // show the clip's effect at once: the playhead moves into it if it is elsewhere
    const clip = transforms.find((t) => t.id === id);
    const now = clock();
    if (clip && (now < clip.start || now >= clip.end)) seekScoreTime(Math.min(clip.end - 0.01, clip.start + clip.fadeIn + 0.01));
  };

  const addClip = (start: number, end: number) => {
    const id = useProject.getState().addTransform(start, end);
    ui().setRange(null);
    if (id) selectClip(id);
  };
  const addAtPlayhead = () => {
    // at the very end there is no bar after the playhead: use the last bar
    const i = Math.min(bars.length - 2, barIndex(clock()));
    if (i < 0) return;
    addClip(bars[i], bars[Math.min(bars.length - 1, i + 4)]);
  };
  // T, from the editor's shortcuts
  useEditorRequest("addTransform", () => (range ? addClip(range.start, range.end) : addAtPlayhead()));

  // drag across the ruler or the pitch map: after a few px it marks a bar range; a click on the ruler still seeks
  const rangeDrag = (e: ReactPointerEvent, seekOnClick: boolean) => {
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
      ui().setRange({ start: a, end: b });
    };
    const up = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      target.removeEventListener("pointercancel", up);
      if (!dragging && seekOnClick) {
        ui().setRange(null);
        seekScoreTime(t0);
      }
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
    target.addEventListener("pointercancel", up);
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
        <Ruler infoMap={infoMap} view={view} width={width} onPointerDown={(e) => rangeDrag(e, true)} />
      </TrackRow>

      {/* pitch map */}
      <div className="flex min-h-[40px] flex-1 border-b border-line">
        <div className="flex w-[var(--tl-label)] shrink-0 items-start border-r border-line px-2 py-1 text-ink-3">Pitch</div>
        <div ref={plotRef} className="relative min-w-0 flex-1 cursor-crosshair overflow-hidden" onPointerDown={(e) => rangeDrag(e, false)} title="Drag across bars to mark a passage for a transform">
          <PitchMap infoMap={infoMap} display={display} view={view} />
        </div>
      </div>

      {/* Transforms: what changes over a passage (ADR 0030) */}
      <TrackRow label={<TrackLabel name="Transforms" add="Add transform (T)" onAdd={addAtPlayhead} />} style={{ height: rowCount * ROW + 8 }}>
        {transforms.length === 0 && !range && (
          <p className="pointer-events-none absolute inset-0 flex items-center px-2 text-[11.5px] text-ink-2">Drag across bars on the ruler to change a passage, or press T.</p>
        )}
        {transforms.map((c) => {
          const mask = masks.get(c.id);
          const dim = selIndex >= 0 && !mask?.[selIndex];
          return (
            <TransformBlock
              key={c.id}
              clip={c}
              top={4 + (rows.get(c.id) ?? 0) * ROW}
              left={xOf(c.start)}
              width={Math.max(6, xOf(c.end) - xOf(c.start))}
              pxPerSec={width / span}
              selected={!selectedId && context.kind === "transform" && context.id === c.id}
              dim={dim}
              dtOf={dtOf}
              snap={snap}
              bars={bars}
              barIndex={barIndex}
              onSelect={() => selectClip(c.id)}
            />
          );
        })}
        {range && (
          <span className="absolute top-1 flex items-center gap-1" style={{ left: Math.min(width - 150, Math.max(0, xOf(range.end) + 4)) }}>
            <button
              type="button"
              onClick={() => addClip(range.start, range.end)}
              className="flex h-[18px] items-center gap-1 rounded-full bg-ink px-2 text-[11px] font-medium text-paper shadow-xs"
            >
              <Plus size={11} aria-hidden />
              Add transform
            </button>
            <button type="button" onClick={() => ui().setRange(null)} aria-label="Clear the marked passage" className="grid h-[18px] w-[18px] place-items-center rounded-full text-ink-2 hover:bg-paper-3">
              <X size={11} aria-hidden />
            </button>
          </span>
        )}
      </TrackRow>

      {/* Effects: later phase and undefined (ADR 0030), hidden */}
      {SHOW_LATER_PHASE && (
        <TrackRow label={<TrackLabel name="Effects" add="Add effect" onAdd={() => ui().addEffect(clock())} />} className="h-7">
          {effects.map((e) => (
            <EffectMark
              key={e.id}
              effect={e}
              left={xOf(e.at)}
              selected={!selectedId && context.kind === "effect" && context.id === e.id}
              dtOf={dtOf}
              duration={duration}
              onSelect={() => {
                useEditor.getState().select(null);
                ui().setContext({ kind: "effect", id: e.id });
              }}
            />
          ))}
        </TrackRow>
      )}

      {/* the marked passage and the playhead, across every row, over the plot column */}
      <div className="pointer-events-none absolute inset-y-0 right-0 overflow-hidden" style={{ left: LABEL + 1 }} aria-hidden>
        {range && <div className="absolute inset-y-0 border-x border-brass/70 bg-brass-soft" style={{ left: xOf(range.start), width: Math.max(2, xOf(range.end) - xOf(range.start)) }} />}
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

function Ruler({ infoMap, view, width, onPointerDown }: { infoMap: InfoMap; view: View; width: number; onPointerDown: (e: ReactPointerEvent) => void }) {
  const span = view.t1 - view.t0;
  const pxPerBar = (width / span) * (infoMap.duration / Math.max(1, infoMap.measures.length));
  // a round step (1, 2, 5, 10, 20, …) that leaves room for the numbers
  const need = Math.max(1, Math.ceil(32 / Math.max(1, pxPerBar)));
  const every = [1, 2, 5, 10, 20, 50, 100, 200, 500].find((s) => s >= need) ?? need;
  return (
    <div
      className="absolute inset-0 cursor-pointer"
      onPointerDown={onPointerDown}
      title="Click to go there; drag across bars to mark a passage"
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
function dragHandler(onMove: (dx: number) => void, onEnd?: () => void) {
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
  pxPerSec,
  selected,
  dim,
  dtOf,
  snap,
  bars,
  barIndex,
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
  onSelect: () => void;
}) {
  const p = useProject.getState;
  const update = (patch: Partial<Omit<Transform, "id">>) => p().updateTransform(clip.id, patch);
  // each drag is one undo step; nothing is recorded until the pointer actually moves
  // Esc or ⌘Z mid-drag cancels it: the clip goes back and later moves do nothing
  const gestureDrag = (apply: (dt: number) => void) => {
    let end: (() => void) | null = null;
    let cancelled = false;
    return (e: ReactPointerEvent) => {
      cancelled = false;
      end = null;
      dragHandler(
        (dx) => {
          if (cancelled) return;
          if (!end) {
            if (Math.abs(dx) < 3) return;
            end = startGestureDrag(() => {
              cancelled = true;
            });
          }
          apply(dtOf(dx));
        },
        () => {
          end?.();
          end = null;
        },
      )(e);
    };
  };
  const len = clip.end - clip.start;
  const last = bars[bars.length - 1];
  const body = gestureDrag((dt) => {
    // the whole clip stays inside the piece: it stops at the last bar line
    let s = Math.max(0, snap(Math.min(clip.start + dt, last - len)));
    if (s >= last) s = bars[Math.max(0, bars.length - 2)];
    let e = Math.min(last, snap(s + len));
    if (e <= s) e = bars[Math.min(bars.length - 1, barIndex(s) + 1)];
    update({ start: s, end: e });
  });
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

  return (
    <div className={cx("absolute h-[18px]", dim && "opacity-40")} style={{ top, left, width }}>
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
        }}
        aria-pressed={selected}
        aria-label={`${clip.name}, ${clip.combine === "add" ? "adds to" : "replaces"} what's below. Arrow keys move it by a bar; Shift+arrows change its length; Delete removes it.`}
        className={cx(
          "absolute inset-0 flex cursor-grab items-center gap-1 overflow-hidden rounded-[var(--radius-xs)] border px-1.5 text-[10.5px] font-medium active:cursor-grabbing",
          selected ? "border-brass-3 bg-brass text-[#1d1a16]" : "border-brass/60 bg-brass-soft text-ink hover:border-brass",
        )}
      >
        {/* fades as ramps at the ends */}
        {fadeIn > 1 && <span aria-hidden className="pointer-events-none absolute inset-y-0 left-0 bg-gradient-to-r from-paper/70 to-transparent" style={{ width: fadeIn }} />}
        {fadeOut > 1 && <span aria-hidden className="pointer-events-none absolute inset-y-0 right-0 bg-gradient-to-l from-paper/70 to-transparent" style={{ width: fadeOut }} />}
        {swatch && <span aria-hidden className="relative h-2 w-2 shrink-0 rounded-full border border-black/20" style={{ background: swatch }} />}
        {!swatch && changesColor && <span aria-hidden className="relative h-2 w-2 shrink-0 rounded-full bg-gradient-to-r from-[#e8705e] to-[#5cba9a]" />}
        {pulls && <Crosshair size={10} aria-hidden className="relative shrink-0" />}
        <span className="relative truncate">{clip.name}</span>
        <span className="relative ml-auto shrink-0 text-[9.5px] uppercase opacity-70">{clip.combine === "add" ? "Add" : "Repl"}</span>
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
  const drag = dragHandler((dx) => update(effect.id, { at: Math.max(0, Math.min(duration, at0 + dtOf(dx))) }));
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
