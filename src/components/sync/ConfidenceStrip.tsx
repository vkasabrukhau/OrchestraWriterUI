"use client";

import { useMemo, useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import type { MeasureAlignment } from "@/shared/sync";
import { CONFIDENCE_BANDS, confidenceBand } from "@/shared/sync";
import { cx } from "@/lib/utils/format";
import { Tooltip } from "@/components/ui/Tooltip";

/**
 * Whole-piece confidence overview: one thin column per bar, colored by band,
 * with the page's one confidence legend underneath. Click or drag to pick a
 * bar; arrow keys move the selection. The strip takes the height its parent
 * leaves; the legend names the three bands, and each entry's range or meaning
 * is its tooltip (ADR 0048).
 */
export function ConfidenceStrip({
  aligned,
  manual,
  current,
  selected,
  onPick,
  labelOf = String,
  pending,
  className,
  trailing,
}: {
  aligned: MeasureAlignment[];
  manual: Set<number>;
  /** bars holding a marker change that a recompute has not applied (hatched) */
  pending?: Set<number>;
  /** at the right end of the legend row (the average confidence) */
  trailing?: ReactNode;
  current: number;
  selected: number | null;
  onPick: (measure: number) => void;
  /** "41 (33)" for bars whose printed number differs */
  labelOf?: (measure: number) => string;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const n = aligned.length;
  const cols = useMemo(() => aligned.map((a) => ({ n: a.n, token: confidenceBand(a.confidence).token, c: a.confidence })), [aligned]);
  const focus = selected ?? current;
  const pick = (e: PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const i = Math.floor(((e.clientX - r.left) / r.width) * n);
    onPick(Math.max(1, Math.min(n, i + 1)));
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 10 : 1;
    let next: number | null = null;
    if (e.key === "ArrowLeft") next = focus - step;
    else if (e.key === "ArrowRight") next = focus + step;
    else if (e.key === "Home") next = 1;
    else if (e.key === "End") next = n;
    if (next === null) return;
    // keep the transport's arrow-key seeking from firing too
    e.preventDefault();
    e.stopPropagation();
    onPick(Math.max(1, Math.min(n, next)));
  };
  const focusConf = aligned[focus - 1]?.confidence;

  return (
    <div className={cx("flex flex-col", className)}>
      <div
        ref={ref}
        className="relative min-h-4 w-full flex-1 cursor-crosshair overflow-hidden rounded-[var(--radius-xs)] bg-paper-3"
        onPointerDown={pick}
        onPointerMove={(e) => e.buttons === 1 && pick(e)}
        onKeyDown={onKeyDown}
        tabIndex={0}
        role="slider"
        aria-label="Confidence by bar"
        aria-valuemin={1}
        aria-valuemax={n}
        aria-valuenow={focus}
        aria-valuetext={focusConf !== undefined ? `Bar ${labelOf(focus)}, ${focusConf}%` : undefined}
      >
        <svg className="absolute inset-0 h-full w-full" viewBox={`0 0 ${Math.max(1, n)} 10`} preserveAspectRatio="none" aria-hidden>
          {cols.map((c, i) => (
            <rect key={c.n} x={i} y={10 - Math.max(2, (c.c / 100) * 10)} width={1} height={Math.max(2, (c.c / 100) * 10)} fill={c.token} opacity={manual.has(c.n) ? 1 : 0.75} />
          ))}
          {/* a bar with a marker: the markers' own blue, so it is not read as the position line (ink) */}
          {[...manual].map((m) => (
            <rect key={m} x={m - 1} y={0} width={1} height={10} fill="var(--score-marker)" opacity={0.85} />
          ))}
        </svg>
        {pending &&
          n > 0 &&
          [...pending].map((b) => (
            <div key={`p${b}`} className="pending-hatch pointer-events-none absolute top-0 bottom-0" style={{ left: `${((b - 1) / n) * 100}%`, width: `max(3px, ${100 / n}%)` }} data-pending-bar={b} />
          ))}
        {selected && n > 0 && (
          <div
            className="pointer-events-none absolute top-0 bottom-0 border-x border-ink/60 bg-ink/5"
            style={{ left: `${((selected - 1) / n) * 100}%`, width: `${Math.max(0.4, 100 / n)}%` }}
          />
        )}
        {n > 0 && <div className="pointer-events-none absolute top-0 bottom-0 w-[1.5px] -translate-x-1/2 bg-ink" style={{ left: `${((current - 0.5) / n) * 100}%` }} />}
      </div>
      <div className="mt-1.5 flex shrink-0 flex-wrap items-center justify-between gap-x-5 gap-y-0.5 text-[11px] leading-4 text-ink-3">
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-0.5" aria-label="Confidence legend">
          {CONFIDENCE_BANDS.map((b) => (
            <Tooltip key={b.id} label={`${b.label}: ${b.description}`}>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-[2px]" style={{ background: b.token }} aria-hidden />
                {b.label}
                <span className="sr-only"> {b.description}</span>
              </span>
            </Tooltip>
          ))}
          <Tooltip label="A bar that has a marker">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-[2px] bg-mark" aria-hidden /> Marker
            </span>
          </Tooltip>
          {pending && (
            <Tooltip label="Pending marker: recompute to apply">
              <span className="inline-flex items-center gap-1.5">
                <span className="pending-hatch h-2.5 w-3 rounded-[2px]" aria-hidden /> Pending
                <span className="sr-only"> marker: recompute to apply</span>
              </span>
            </Tooltip>
          )}
        </div>
        {trailing && <div className="tnum flex flex-wrap items-center gap-x-1.5">{trailing}</div>}
      </div>
    </div>
  );
}
