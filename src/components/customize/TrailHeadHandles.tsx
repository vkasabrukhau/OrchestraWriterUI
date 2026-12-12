"use client";

import { useRef } from "react";
import type { InfoMap } from "@/shared/info-map";
import type { DisplaySettings } from "@/shared/project-file";
import { HEAD_OFFSET_LIMIT, isPitchTrail } from "@/shared/effect-clips";
import { updateClip, useClipUi } from "@/lib/store/effect-clips";
import { labelInk, partColor, trailHead } from "@/lib/visualizer";

const STAGE_ASPECT = 16 / 9;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/**
 * Drag handles for the selected pitch trail clip's heads (ADR 0038), drawn
 * over the Customize stage. A head is stored relative to its part's glow, so
 * it moves with the part. Arrow keys nudge a focused handle (Shift: more).
 */
export function TrailHeadHandles({ infoMap, display }: { infoMap: InfoMap; display: DisplaySettings }) {
  const selectedId = useClipUi((s) => s.selectedId);
  const boxRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ partId: string; pointerId: number } | null>(null);
  const clip = display.effectClips?.find((c) => c.id === selectedId);
  if (!clip || !isPitchTrail(clip)) return null;
  const visible = new Set(display.visibleParts);
  const names = new Map(infoMap.instruments.map((i) => [i.id, i.name]));
  const handles = clip.parts
    .filter((p) => visible.has(p) && display.positions[p])
    .map((partId) => {
      const seat = display.positions[partId];
      const head = trailHead({ head: clip.head, offset: clip.heads[partId] }, seat, STAGE_ASPECT);
      return { partId, seat, head, color: partColor(infoMap, display, partId), dragged: !!clip.heads[partId] };
    });

  const place = (partId: string, x: number, y: number) => {
    const seat = display.positions[partId];
    if (!seat) return;
    const nx = clamp(x, 0, 1);
    const ny = clamp(y, 0, 1);
    const dx = clamp(nx - seat.x, -HEAD_OFFSET_LIMIT, HEAD_OFFSET_LIMIT);
    const dy = clamp(ny - seat.y, -HEAD_OFFSET_LIMIT, HEAD_OFFSET_LIMIT);
    updateClip(clip.id, (c) => (isPitchTrail(c) ? { ...c, heads: { ...c.heads, [partId]: { dx: Math.round(dx * 1000) / 1000, dy: Math.round(dy * 1000) / 1000 } } } : c), {
      merge: `head:${clip.id}:${partId}`,
    });
  };
  const toNorm = (e: React.PointerEvent) => {
    const r = boxRef.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };

  return (
    <div ref={boxRef} className="pointer-events-none absolute inset-0" role="group" aria-label={`${clip.name} trail heads`}>
      <svg className="absolute inset-0 h-full w-full" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden>
        {handles.map((h) => (
          <line key={h.partId} x1={h.seat.x} y1={h.seat.y} x2={h.head.x} y2={h.head.y} stroke={labelInk(h.color)} strokeOpacity="0.6" strokeWidth="1.2" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
        ))}
      </svg>
      {handles.map((h) => (
        <button
          key={h.partId}
          type="button"
          data-trail-head={h.partId}
          aria-label={`${names.get(h.partId) ?? h.partId} trail head. Drag, or use the arrow keys, to move it.`}
          title={`${names.get(h.partId) ?? h.partId}: drag to place the trail`}
          // a paper rim and a hairline, so a pale part color still reads on the paper stage; it swells under the hand
          className="pointer-events-auto absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 cursor-move touch-none rounded-full border-2 border-paper-2 shadow-sm ring-1 ring-line-strong transition-transform duration-150 ease-spring hover:scale-125 active:scale-150"
          style={{ left: `${h.head.x * 100}%`, top: `${h.head.y * 100}%`, background: h.color }}
          onPointerDown={(e) => {
            // keep the stage from selecting or dragging the glow underneath
            e.stopPropagation();
            dragRef.current = { partId: h.partId, pointerId: e.pointerId };
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            const drag = dragRef.current;
            if (!drag || drag.pointerId !== e.pointerId) return;
            e.stopPropagation();
            const { x, y } = toNorm(e);
            place(drag.partId, x, y);
          }}
          onPointerUp={(e) => {
            e.stopPropagation();
            dragRef.current = null;
          }}
          onPointerCancel={() => {
            dragRef.current = null;
          }}
          onKeyDown={(e) => {
            const step = e.shiftKey ? 0.02 : 0.005;
            const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step * STAGE_ASPECT], ArrowDown: [0, step * STAGE_ASPECT] };
            const m = moves[e.key];
            if (m) {
              e.preventDefault();
              e.stopPropagation();
              place(h.partId, h.head.x + m[0], h.head.y + m[1]);
            } else if (e.key === "Escape") {
              (e.currentTarget as HTMLElement).blur();
            }
          }}
        />
      ))}
    </div>
  );
}
