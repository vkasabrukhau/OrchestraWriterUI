"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { InfoMap } from "@/shared/info-map";
import { clipSpan, scorePosAt, scoreTimeOf, type EffectClip } from "@/shared/effect-clips";
import { MOTIF_COLORS, MOTIF_COLOR_IDS } from "@/shared/motif-effects";
import { useProject } from "@/lib/store/project";
import { clipSpanFor, createClip, duplicateClip, insertEffect, lastUsedEffect, removeClip, retimeClip, useClipUi } from "@/lib/store/effect-clips";
import { usePreferences } from "@/lib/store/preferences";
import { useProjectTiming } from "@/lib/store/useProjectTiming";
import { DEFAULT_EFFECT, EFFECT_DRAG_MIME, effectDef, isEffectType } from "@/lib/effects/registry";
import { packClipRows, type ClipRows } from "@/lib/effects/rows";
import { matchesShortcut } from "@/lib/editor/commands";
import { cx } from "@/lib/utils/format";

/**
 * The effects track (ADR 0036, 0039): the Timeline's effect clip row
 * (`EffectsRows` places it on the Timeline's time axis). Drag on empty space to draw a clip of the
 * effect used last, drop an effect from the library to add it at that bar
 * (ADR 0037), drag a clip to move it, drag its edges to resize; everything
 * snaps to beats. Clips that overlap in time get their own sub-row, the later
 * (winning) one above; the row grows to fit (`useEffectTrackLayout`).
 * Click a clip to edit it in the Editor panel; Delete removes it and Cmd+D
 * (Ctrl+D off macOS) duplicates it. Clips later in the list are drawn on top, and win where they
 * overlap on the same part.
 */

/** one clip row */
const ROW_H = 22;
const ROW_GAP = 2;
/** above the top row and below the bottom one */
const PAD = 4;
export interface EffectTrackLayout extends ClipRows {
  /** px */
  height: number;
}

/**
 * Sub-rows for the clips on the track and the height they need. The Timeline
 * calls it to size the row, and passes it to `EffectTrack`. Rows
 * follow the saved spans, so a clip keeps its row while it is dragged.
 */
export function useEffectTrackLayout(infoMap: InfoMap): EffectTrackLayout {
  const clips = useProject((s) => s.display?.effectClips);
  return useMemo(() => {
    const rows = packClipRows((clips ?? []).map((c) => ({ id: c.id, ...clipSpan(infoMap, c) })));
    return { ...rows, height: PAD * 2 + rows.count * ROW_H + (rows.count - 1) * ROW_GAP };
  }, [clips, infoMap]);
}
/** px at each end of a clip that resize instead of move */
const HANDLE_PX = 6;
/** a drag shorter than this (px) is a click: on empty space it deselects and moves the playhead there */
const CLICK_PX = 6;

type Drag =
  | { kind: "new"; from: number; to: number; x0: number }
  | { kind: "move" | "start" | "end"; id: string; start: number; end: number; grab: number; x0: number; moved: boolean };

export function EffectTrack({ infoMap, pxPerSec, width, layout }: { infoMap: InfoMap; pxPerSec: number; width: number; layout: EffectTrackLayout }) {
  const clips = useProject((s) => s.display?.effectClips);
  const mode = useProject((s) => s.display?.motifMode ?? "auto");
  // clips of a hidden effect type (ADR 0040) stay editable but read as off
  const hiddenTypes = useProject((s) => s.display?.hiddenEffects);
  const selectedId = useClipUi((s) => s.selectedId);
  const [drag, setDrag] = useState<Drag | null>(null);
  /** where a dragged effect would land */
  const [drop, setDrop] = useState<{ start: number; end: number } | null>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const { seekScoreTime } = useProjectTiming();
  const list = useMemo(() => clips ?? [], [clips]);

  /** score seconds under a pointer, snapped to the nearest beat */
  const snapAt = (clientX: number) => {
    const r = trackRef.current!.getBoundingClientRect();
    const t = Math.max(0, Math.min(infoMap.duration, (clientX - r.left) / pxPerSec));
    return Math.min(infoMap.duration, scoreTimeOf(infoMap, scorePosAt(infoMap, t)));
  };
  const rawAt = (clientX: number) => {
    const r = trackRef.current!.getBoundingClientRect();
    return Math.max(0, Math.min(infoMap.duration, (clientX - r.left) / pxPerSec));
  };
  const snapTime = (t: number) => Math.min(infoMap.duration, scoreTimeOf(infoMap, scorePosAt(infoMap, Math.max(0, Math.min(infoMap.duration, t)))));

  // Delete and Cmd/Ctrl+D act on the selected clip while the track has focus
  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const onKey = (e: KeyboardEvent) => {
      const id = useClipUi.getState().selectedId;
      if (!id) return;
      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        removeClip(id);
      } else if (matchesShortcut(e, { key: "d", mod: true })) {
        // the platform's modifier only, like ⌘Z (Cmd on macOS, Ctrl elsewhere)
        e.preventDefault();
        duplicateClip(id);
      }
    };
    el.addEventListener("keydown", onKey);
    return () => el.removeEventListener("keydown", onKey);
  }, []);

  const spanOf = (c: EffectClip) => {
    if (drag && drag.kind !== "new" && drag.id === c.id) return { start: drag.start, end: drag.end };
    return clipSpan(infoMap, c);
  };

  const onTrackDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || e.target !== e.currentTarget) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const t = snapAt(e.clientX);
    setDrag({ kind: "new", from: t, to: t, x0: e.clientX });
  };

  const onClipDown = (e: React.PointerEvent<HTMLDivElement>, c: EffectClip) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    trackRef.current?.setPointerCapture(e.pointerId);
    trackRef.current?.focus({ preventScroll: true });
    const span = clipSpan(infoMap, c);
    const r = e.currentTarget.getBoundingClientRect();
    const kind = e.clientX - r.left < HANDLE_PX ? "start" : r.right - e.clientX < HANDLE_PX ? "end" : "move";
    setDrag({ kind, id: c.id, start: span.start, end: span.end, grab: rawAt(e.clientX) - span.start, x0: e.clientX, moved: false });
    useClipUi.getState().select(c.id);
  };

  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag) return;
    if (drag.kind === "new") {
      setDrag({ ...drag, to: snapAt(e.clientX) });
      return;
    }
    const moved = drag.moved || Math.abs(e.clientX - drag.x0) >= CLICK_PX;
    if (!moved) return;
    const c = list.find((x) => x.id === drag.id);
    if (!c) return;
    const orig = clipSpan(infoMap, c);
    const t = rawAt(e.clientX);
    if (drag.kind === "move") {
      const length = orig.end - orig.start;
      const start = snapTime(Math.max(0, Math.min(infoMap.duration - length, t - drag.grab)));
      setDrag({ ...drag, start, end: start + length, moved });
    } else if (drag.kind === "start") {
      const start = Math.min(snapTime(t), orig.end - 0.05);
      setDrag({ ...drag, start, end: orig.end, moved });
    } else {
      const end = Math.max(snapTime(t), orig.start + 0.05);
      setDrag({ ...drag, start: orig.start, end, moved });
    }
  };

  const onUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag) return;
    setDrag(null);
    if (drag.kind === "new") {
      // a drag shorter than a bar becomes a one-bar clip (clipSpanFor)
      if (Math.abs(e.clientX - drag.x0) >= CLICK_PX) createClip(drag.from, drag.to);
      else {
        // a click on empty space deselects and moves the playhead there
        useClipUi.getState().select(null);
        seekScoreTime(rawAt(e.clientX));
      }
      return;
    }
    if (drag.moved) retimeClip(drag.id, drag.start, drag.end);
  };

  const carriesEffect = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes(EFFECT_DRAG_MIME);

  const onDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!carriesEffect(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    // the payload is unreadable until the drop; the library says what is being dragged
    const type = useClipUi.getState().dragging ?? lastUsedEffect();
    const span = clipSpanFor(infoMap, { at: rawAt(e.clientX) }, effectDef(type).defaultBars);
    if (span.start !== drop?.start || span.end !== drop?.end) setDrop(span);
  };

  const onDrop = (e: React.DragEvent<HTMLDivElement>) => {
    if (!carriesEffect(e)) return;
    e.preventDefault();
    setDrop(null);
    const type = e.dataTransfer.getData(EFFECT_DRAG_MIME);
    if (!isEffectType(type)) return;
    insertEffect(type, { at: rawAt(e.clientX) });
    trackRef.current?.focus({ preventScroll: true });
  };

  const onDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrop(null);
  };

  const preview =
    drag?.kind === "new" && drag.to !== drag.from ? { start: Math.min(drag.from, drag.to), end: Math.max(drag.from, drag.to) } : drop;

  return (
    <div
      ref={trackRef}
      tabIndex={0}
      role="listbox"
      aria-label="Effect clips. Drag on empty space to add a clip of the effect used last, or press E to choose an effect; select a clip and press Delete to remove it or Command-D to duplicate it."
      className={cx("relative shrink-0 cursor-crosshair touch-none bg-paper-2 outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-accent", mode !== "clips" && "opacity-60")}
      style={{ width, height: layout.height }}
      onPointerDown={onTrackDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={() => setDrag(null)}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {list.map((c, i) => {
        const span = spanOf(c);
        const x = span.start * pxPerSec;
        const w = Math.max(6, (span.end - span.start) * pxPerSec);
        const sel = c.id === selectedId;
        const hue = MOTIF_COLORS[c.effect === "note-rings" ? (c.look.color ?? MOTIF_COLOR_IDS[i % MOTIF_COLOR_IDS.length]) : (effectDef(c.effect).trackColor ?? "silver")];
        const row = layout.rowOf.get(c.id) ?? 0;
        const top = PAD + (layout.count - 1 - row) * (ROW_H + ROW_GAP);
        const fadeIn = Math.min(w, c.fadeIn * pxPerSec);
        const fadeOut = Math.min(w, c.fadeOut * pxPerSec);
        const typeHidden = (hiddenTypes ?? []).includes(c.effect);
        return (
          <div
            key={c.id}
            role="option"
            aria-selected={sel}
            aria-label={`${c.name}${c.enabled ? "" : " (muted)"}${typeHidden ? " (hidden)" : ""}, ${effectDef(c.effect).name}, ${effectDef(c.effect).target === "stage" ? "whole stage" : `${c.parts.length} ${c.parts.length === 1 ? "part" : "parts"}`}`}
            title={`${c.name} · bar ${c.start.bar} beat ${c.start.beat} to bar ${c.end.bar} beat ${c.end.beat}`}
            onPointerDown={(e) => onClipDown(e, c)}
            className={cx(
              "absolute flex cursor-grab items-center overflow-hidden rounded-[4px] border bg-stage text-[10.5px] font-semibold text-stage-text active:cursor-grabbing",
              sel ? "border-accent ring-1 ring-accent" : "border-stage-line",
              (!c.enabled || typeHidden) && "opacity-45",
            )}
            style={{
              left: x,
              top,
              width: w,
              height: ROW_H,
              zIndex: i + 1,
              // a muted clip is hatched, in the stage's ink so it shows on paper
              backgroundImage: c.enabled ? undefined : "repeating-linear-gradient(135deg, transparent 0 4px, var(--stage-text-3) 4px 5px)",
            }}
          >
            <span className="absolute inset-y-0 left-0 w-[3px]" style={{ background: hue }} aria-hidden />
            {fadeIn > 0 && (
              <svg className="pointer-events-none absolute inset-y-0 left-0" width={fadeIn} height="100%" preserveAspectRatio="none" viewBox="0 0 10 10" aria-hidden>
                <path d="M0 10 L10 0" stroke={hue} strokeWidth="0.8" vectorEffect="non-scaling-stroke" />
              </svg>
            )}
            {fadeOut > 0 && (
              <svg className="pointer-events-none absolute inset-y-0 right-0" width={fadeOut} height="100%" preserveAspectRatio="none" viewBox="0 0 10 10" aria-hidden>
                <path d="M0 0 L10 10" stroke={hue} strokeWidth="0.8" vectorEffect="non-scaling-stroke" />
              </svg>
            )}
            <span className="pointer-events-none truncate pl-2 pr-1.5">{c.name}</span>
            {/* resize handles */}
            <span className="absolute inset-y-0 left-0 cursor-ew-resize" style={{ width: HANDLE_PX }} aria-hidden />
            <span className="absolute inset-y-0 right-0 cursor-ew-resize" style={{ width: HANDLE_PX }} aria-hidden />
          </div>
        );
      })}
      {preview && (
        <div
          className="pointer-events-none absolute rounded-[4px] border border-dashed border-accent bg-accent-soft/60"
          style={{ left: preview.start * pxPerSec, top: PAD, width: Math.max(2, (preview.end - preview.start) * pxPerSec), height: layout.height - PAD * 2, zIndex: 999 }}
          aria-hidden
        />
      )}
      {list.length === 0 && !preview && (
        <span className="pointer-events-none sticky left-2 top-0 inline-block pl-2 text-[10.5px] leading-[30px] text-ink-3">Drag here to draw a clip, or press E to choose an effect</span>
      )}
    </div>
  );
}

/** The effects row's name, with the effect that drawing on the track makes. */
export function EffectsRowLabel() {
  const recent = usePreferences((s) => s.recentEffects[0]);
  const name = effectDef(isEffectType(recent) ? recent : DEFAULT_EFFECT).name;
  return (
    <span className="min-w-0 flex-1 leading-tight" title={`Drawing on the track adds ${name}`}>
      <span className="block text-[11px] font-semibold text-ink-2">Effects</span>
      <span className="block truncate text-[9.5px] text-ink-3">draws {name}</span>
    </span>
  );
}
