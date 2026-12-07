"use client";

import type { EffectType } from "@/shared/effect-clips";
import { MOTIF_COLORS } from "@/shared/motif-effects";
import { MotifGlyph } from "@/components/visualizer/MotifKey";
import { cx } from "@/lib/utils/format";

/** An effect type's icon on a small stage-colored tile, for pickers and lists (ADR 0029). */
export function EffectIcon({ type, size = 18, className }: { type: EffectType; size?: number; className?: string }) {
  return (
    <span className={cx("grid shrink-0 place-items-center rounded-[5px] bg-stage", className)} style={{ width: size, height: size }} aria-hidden>
      {type === "note-rings" && <MotifGlyph preset="sparks" color={MOTIF_COLORS.lime} size={Math.round(size * 0.68)} />}
    </span>
  );
}
