"use client";

import type { InfoMap } from "@/shared/info-map";
import { useProject } from "@/lib/store/project";
import { useMotifUi } from "@/lib/store/motifs";
import { useProjectTiming } from "@/lib/store/useProjectTiming";
import { cx } from "@/lib/utils/format";
import { EffectTrack, EffectsRowLabel, useEffectTrackLayout } from "@/components/music/EffectTrack";
import { QuickInsertEffect } from "@/components/effects/QuickInsertEffect";
import { barNumber } from "@/components/music/bars";

/**
 * The Timeline's effects area (ADR 0033 left room for it; ADR 0039): above
 * the layers, on the Timeline's own zoomable time axis.
 * - Motif: the open motif's passages (ADR 0035), outlined, dashed while only
 *   suggested. Shown while a motif is open in the Motifs section.
 * - Effects: the effect clips (ADR 0036–0038). Drag on empty space to draw a
 *   clip of the effect used last, drop one from the library, `+` or E to pick
 *   one; select a clip to edit it in the Editor panel.
 * Effects draw around the glows and stack above every transform layer.
 */
export function EffectsRows({ infoMap, view, width }: { infoMap: InfoMap; view: { t0: number; t1: number }; width: number }) {
  const layout = useEffectTrackLayout(infoMap);
  const span = Math.max(1e-6, view.t1 - view.t0);
  const pxPerSec = width / span;
  const shift = -view.t0 * pxPerSec;
  return (
    <>
      <MotifRow infoMap={infoMap} pxPerSec={pxPerSec} shift={shift} />
      <div className="flex shrink-0 border-b border-line" style={{ height: layout.height }}>
        <div className="flex w-[var(--tl-label)] shrink-0 items-center gap-1 border-r border-line pl-2 pr-1">
          <EffectsRowLabel />
          <QuickInsertEffect infoMap={infoMap} />
        </div>
        <div className="relative min-w-0 flex-1 overflow-hidden" data-testid="effects-track">
          <div className="absolute inset-y-0 left-0" style={{ transform: `translateX(${shift}px)` }}>
            <EffectTrack infoMap={infoMap} pxPerSec={pxPerSec} width={Math.ceil(infoMap.duration * pxPerSec)} layout={layout} />
          </div>
        </div>
      </div>
    </>
  );
}

const MOTIF_ROW = 22;

/** The open motif's passages across every part; click one to play from it. */
function MotifRow({ infoMap, pxPerSec, shift }: { infoMap: InfoMap; pxPerSec: number; shift: number }) {
  const motifs = useProject((s) => s.motifs);
  const activeId = useMotifUi((s) => s.activeId);
  const { seekScoreTime } = useProjectTiming();
  const active = activeId ? (motifs?.motifs.find((m) => m.id === activeId && m.status !== "rejected") ?? null) : null;
  if (!active) return null;
  const names = new Map(infoMap.instruments.map((i) => [i.id, i.name]));
  const shown = active.occurrences.filter((o) => o.status !== "rejected" && names.has(o.partId));
  return (
    <div className="flex shrink-0 border-b border-line" style={{ height: MOTIF_ROW + 4 }}>
      <div className="flex w-[var(--tl-label)] shrink-0 items-center border-r border-line px-2">
        <span className="min-w-0 truncate text-[12px] font-medium text-ink-2" title={`Motif: ${active.name}`}>
          {active.name}
        </span>
      </div>
      <div className="relative min-w-0 flex-1 overflow-hidden" data-testid="motif-row" role="list" aria-label={`Passages of ${active.name}`}>
        {shown.map((o) => (
          <button
            key={o.id}
            type="button"
            role="listitem"
            onClick={() => seekScoreTime(o.startTime)}
            title={`${names.get(o.partId)} · bar ${barNumber(infoMap, o.startMeasure)} · ${Math.round(o.similarity * 100)}% match`}
            aria-label={`${names.get(o.partId)}, bar ${barNumber(infoMap, o.startMeasure)}${o.status === "suggested" ? ", suggested" : ""}`}
            className={cx("press absolute top-[3px] rounded-[var(--radius-xs)] border-[1.5px] border-ink hover:bg-paper-3", o.status === "suggested" && "border-dashed")}
            style={{ left: shift + o.startTime * pxPerSec, width: Math.max(3, (o.endTime - o.startTime) * pxPerSec), height: MOTIF_ROW - 2 }}
          />
        ))}
      </div>
    </div>
  );
}
