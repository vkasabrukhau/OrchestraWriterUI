"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { DisplaySettings } from "@/shared/project-file";
import { useProject } from "@/lib/store/project";
import { useCustomizeUi } from "@/lib/store/customize-ui";
import { useEditor } from "@/lib/store/editor";
import { labelBox } from "@/lib/visualizer/transform-labels";
import { resolveLabelStyle } from "@/lib/visualizer/labels";

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/**
 * Over the Customize stage: the selected transform's label (ADR 0050) as a
 * dashed box to drag into place. Arrow keys nudge it when focused (Shift:
 * more). The label itself is drawn by the stage; this is only the handle.
 */
export function TransformLabelHandle({ display }: { display: DisplaySettings }) {
  const context = useCustomizeUi((s) => s.context);
  const partSelected = useEditor((s) => s.selectedId);
  const boxRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const dragRef = useRef<{ pointerId: number; dx: number; dy: number } | null>(null);
  const clip = !partSelected && context.kind === "transform" ? display.transforms?.find((t) => t.id === context.id) : undefined;
  const label = clip?.label;
  const hasLabel = label !== undefined;
  const measure = useMemo(() => (typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d")), []);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, [hasLabel]);

  if (!clip || !label) return <div ref={boxRef} className="pointer-events-none absolute inset-0" />;

  const box = measure && size.w > 0 ? labelBox(measure, label, size.w, size.h, resolveLabelStyle()) : null;
  const move = (x: number, y: number, merge = true) =>
    useProject.getState().updateTransform(clip.id, { label: { ...label, x: Math.round(clamp(x, 0, 1) * 1000) / 1000, y: Math.round(clamp(y, 0, 1) * 1000) / 1000 } }, merge ? { merge: `tf:${clip.id}:label-pos` } : undefined);
  const toNorm = (e: React.PointerEvent) => {
    const r = boxRef.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };

  return (
    <div ref={boxRef} className="pointer-events-none absolute inset-0">
      {box && (
        <button
          type="button"
          data-label-handle={clip.id}
          aria-label={`${clip.name} label. Drag, or use the arrow keys, to move it.`}
          title="Drag to place the label"
          className="pointer-events-auto absolute cursor-move touch-none rounded-[4px] border border-dashed border-stage-text-3 hover:border-stage-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mark"
          style={{ left: box.x - 4, top: box.y - 4, width: box.w + 8, height: box.h + 8 }}
          onPointerDown={(e) => {
            // keep the stage from selecting or dragging a glow underneath
            e.stopPropagation();
            const p = toNorm(e);
            dragRef.current = { pointerId: e.pointerId, dx: label.x - p.x, dy: label.y - p.y };
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            const drag = dragRef.current;
            if (!drag || drag.pointerId !== e.pointerId) return;
            e.stopPropagation();
            const p = toNorm(e);
            move(p.x + drag.dx, p.y + drag.dy);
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
            const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
            const m = moves[e.key];
            if (!m) return;
            e.preventDefault();
            e.stopPropagation();
            move(label.x + m[0], label.y + m[1]);
          }}
        />
      )}
    </div>
  );
}
