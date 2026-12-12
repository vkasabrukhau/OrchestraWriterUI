"use client";

import { useCallback, useId, useMemo, useRef } from "react";
import { cx, formatTime } from "@/lib/utils/format";
import { usePlayback } from "@/lib/store/playback";

/** Keyboard steps on the Position slider, in seconds: arrows, then Shift + arrows or Page Up/Down. */
export const WAVEFORM_STEP_SEC = 5;
export const WAVEFORM_BIG_STEP_SEC = 10;

export function Waveform({
  peaks,
  progress,
  onSeek,
  height = 36,
  className,
  onStage,
  markers,
  bands,
  interactive = true,
  duration: durationProp,
}: {
  peaks: number[];
  /** 0–1 */
  progress: number;
  onSeek?: (fraction: number) => void;
  height?: number;
  className?: string;
  onStage?: boolean;
  /** vertical marker lines at fractions, e.g. manual sync markers */
  markers?: Array<{ at: number; color?: string; strong?: boolean }>;
  /** colored ranges, e.g. confidence bands */
  bands?: Array<{ from: number; to: number; color: string }>;
  interactive?: boolean;
  /** seconds the slider spans, for its keyboard steps and spoken value; defaults to the playback's */
  duration?: number;
}) {
  const playbackDuration = usePlayback((s) => s.duration);
  const duration = durationProp ?? playbackDuration;
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  const n = peaks.length;
  // The bars only change with the peaks. Built once as elements, React skips
  // them on the per-frame re-render while playing; only the clip width moves.
  const bars = useMemo(
    () =>
      peaks.map((p, i) => {
        const h = Math.max(6, p * 100);
        return <rect key={i} x={(i / n) * 100} y={(100 - h) / 2} width={(100 / n) * 0.62} height={h} rx="0.3" />;
      }),
    [peaks, n],
  );

  const seek = useCallback(
    (e: React.PointerEvent) => {
      if (!onSeek || !ref.current || !interactive) return;
      const r = ref.current.getBoundingClientRect();
      onSeek(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)));
    },
    [onSeek, interactive],
  );

  // A slider's keys (WAI-ARIA): Home/End jump to the ends, arrows step 5 s,
  // Shift + arrows and Page Up/Down 10 s. The global playback shortcuts leave
  // keys on a focused slider to it.
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!onSeek || !interactive || e.altKey || e.metaKey || e.ctrlKey) return;
    const step = (sec: number) => (duration > 0 ? Math.max(0, Math.min(1, progress + sec / duration)) : null);
    const big = e.shiftKey ? WAVEFORM_BIG_STEP_SEC : WAVEFORM_STEP_SEC;
    let to: number | null;
    if (e.key === "Home") to = 0;
    else if (e.key === "End") to = 1;
    else if (e.key === "ArrowLeft" || e.key === "ArrowDown") to = step(-big);
    else if (e.key === "ArrowRight" || e.key === "ArrowUp") to = step(big);
    else if (e.key === "PageDown") to = step(-WAVEFORM_BIG_STEP_SEC);
    else if (e.key === "PageUp") to = step(WAVEFORM_BIG_STEP_SEC);
    else return;
    e.preventDefault();
    if (to !== null) onSeek(to);
  };

  return (
    <div
      ref={ref}
      className={cx("relative w-full select-none touch-none outline-none", interactive && "focus-round cursor-pointer", className)}
      style={{ height }}
      onPointerDown={(e) => {
        seek(e);
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      }}
      // a click seeks without taking focus, so Space still plays and pauses
      onMouseDown={(e) => interactive && e.preventDefault()}
      onPointerMove={(e) => e.buttons === 1 && seek(e)}
      onKeyDown={interactive ? onKeyDown : undefined}
      role={interactive ? "slider" : undefined}
      tabIndex={interactive ? 0 : undefined}
      aria-valuemin={interactive ? 0 : undefined}
      aria-valuemax={interactive ? 100 : undefined}
      aria-valuenow={Math.round(progress * 100)}
      aria-valuetext={interactive && duration > 0 ? `${formatTime(progress * duration)} of ${formatTime(duration)}` : undefined}
      aria-label="Position"
    >
      <svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
        <defs>
          <clipPath id={`${id}-played`}>
            <rect x="0" y="0" width={progress * 100} height="100" />
          </clipPath>
        </defs>
        {bands?.map((b, i) => (
          <rect key={i} x={b.from * 100} y="0" width={(b.to - b.from) * 100} height="100" fill={b.color} opacity="0.18" />
        ))}
        <g fill={onStage ? "var(--stage-text)" : "var(--ink)"} fillOpacity={onStage ? 0.22 : 0.16}>
          {bars}
        </g>
        <g fill="var(--accent)" clipPath={`url(#${id}-played)`}>
          {bars}
        </g>
        {markers?.map((m, i) => (
          <rect key={i} x={m.at * 100 - 0.12} y="0" width={m.strong ? 0.35 : 0.22} height="100" fill={m.color ?? "var(--ink)"} opacity={m.strong ? 1 : 0.7} />
        ))}
      </svg>
      <div
        className="pointer-events-none absolute top-0 bottom-0 w-px bg-accent-2 shadow-[0_0_6px_var(--accent-glow)]"
        style={{ left: `${progress * 100}%` }}
      />
    </div>
  );
}
