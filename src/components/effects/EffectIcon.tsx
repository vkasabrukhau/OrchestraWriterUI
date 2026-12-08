"use client";

import type { EffectType } from "@/shared/effect-clips";
import { MOTIF_COLORS } from "@/shared/motif-effects";
import { MotifGlyph } from "@/components/visualizer/MotifKey";
import { cx } from "@/lib/utils/format";

/** An effect type's icon on a small stage-colored tile, for pickers and lists (ADR 0037). */
export function EffectIcon({ type, size = 18, className }: { type: EffectType; size?: number; className?: string }) {
  return (
    <span className={cx("grid shrink-0 place-items-center rounded-[5px] bg-stage", className)} style={{ width: size, height: size }} aria-hidden>
      {type === "note-rings" && <MotifGlyph preset="sparks" color={MOTIF_COLORS.lime} size={Math.round(size * 0.68)} />}
      {type === "spotlight" && (
        <svg width={Math.round(size * 0.72)} height={Math.round(size * 0.72)} viewBox="-7 -7 14 14">
          <circle r="6.2" fill="none" stroke={MOTIF_COLORS.silver} strokeOpacity="0.35" strokeWidth="1.2" />
          <circle r="3.3" fill={MOTIF_COLORS.silver} />
        </svg>
      )}
      {type === "rhythm-line" && (
        <svg width={Math.round(size * 0.72)} height={Math.round(size * 0.72)} viewBox="-7 -7 14 14">
          <g fill={MOTIF_COLORS.ice}>
            {[-6, -3, 0, 3, 6].map((x, i) => (
              <circle key={x} cx={x} cy={i === 2 ? 1.5 : 4} r={i === 2 ? 1.9 : 1.1} opacity={i === 2 ? 1 : 0.55} />
            ))}
          </g>
          <circle cx="0" cy="1.5" r="3.6" fill={MOTIF_COLORS.ice} opacity="0.25" />
        </svg>
      )}
      {type === "pitch-trail" && (
        <svg width={Math.round(size * 0.72)} height={Math.round(size * 0.72)} viewBox="-7 -7 14 14">
          <g fill={MOTIF_COLORS.rose}>
            <circle cx="-5" cy="2" r="2" />
            <circle cx="-1.5" cy="-1.5" r="1.6" opacity="0.8" />
            <circle cx="1.8" cy="0.5" r="1.3" opacity="0.6" />
            <circle cx="4.8" cy="-3.5" r="1" opacity="0.4" />
          </g>
        </svg>
      )}
      {type === "doubling-bands" && (
        <svg width={Math.round(size * 0.72)} height={Math.round(size * 0.72)} viewBox="-7 -7 14 14">
          <path d="M-4.2 3.2 Q0 -2.4 4.2 3.2" fill="none" stroke={MOTIF_COLORS.lime} strokeOpacity="0.4" strokeWidth="2.6" strokeLinecap="round" />
          <path d="M-4.2 3.2 Q0 -2.4 4.2 3.2" fill="none" stroke={MOTIF_COLORS.lime} strokeWidth="1" strokeLinecap="round" />
          <circle cx="-4.6" cy="3.6" r="2" fill={MOTIF_COLORS.lime} />
          <circle cx="4.6" cy="3.6" r="2" fill={MOTIF_COLORS.lime} />
        </svg>
      )}
    </span>
  );
}
