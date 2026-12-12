"use client";

import { motifKeyTitle } from "@/lib/visualizer/labels";
import type { MotifParticlePreset } from "@/shared/motif-effects";
import type { MotifKeyItem } from "@/lib/visualizer";
import { cx } from "@/lib/utils/format";

/** The particle shape a motif throws, as a small icon (matches drawMotifGlyph in the export). */
export function MotifGlyph({ preset, color, size = 14 }: { preset: MotifParticlePreset; color: string; size?: number }) {
  const common = { width: size, height: size, viewBox: "-7 -7 14 14", "aria-hidden": true } as const;
  if (preset === "sparks") {
    return (
      <svg {...common}>
        <g stroke={color} strokeWidth="1.6" strokeLinecap="round">
          <line x1="-6" y1="0" x2="6" y2="0" />
          <line x1="0" y1="-6" x2="0" y2="6" />
          <line x1="-4.2" y1="-4.2" x2="4.2" y2="4.2" />
          <line x1="-4.2" y1="4.2" x2="4.2" y2="-4.2" />
        </g>
      </svg>
    );
  }
  if (preset === "embers") {
    return (
      <svg {...common}>
        <g fill={color}>
          <circle cx="-3" cy="2" r="2.4" />
          <circle cx="2.6" cy="1.6" r="2" />
          <circle cx="0" cy="-3" r="2.1" />
        </g>
      </svg>
    );
  }
  if (preset === "petals") {
    return (
      <svg {...common}>
        <ellipse rx="6" ry="2.7" fill={color} transform="rotate(28)" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path d="M0 -6 L5 4.5 L-4 3 Z" fill={color} />
    </svg>
  );
}

/** A pitch trail's key glyph: dots from low to high notes ending in an arrowhead, turned with the trail (matches drawTrailGlyph). */
export function TrailGlyph({ angle, color, size = 14 }: { angle: number; color: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="-7 -7 14 14" aria-hidden>
      <g transform={`rotate(${-angle})`} fill={color} stroke={color}>
        <circle cx="0" cy="4.8" r="1.4" opacity="0.4" stroke="none" />
        <circle cx="0" cy="1" r="1.4" opacity="0.7" stroke="none" />
        <path d="M-2.6 -2.6 L0 -5.8 L2.6 -2.6" fill="none" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </svg>
  );
}

/** A doubling band's key glyph: two dots joined by the band's kind (matches drawBandGlyph). */
export function BandGlyph({ kind, color, size = 14 }: { kind: "unison" | "octave" | "parallel"; color: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="-7 -7 14 14" aria-hidden>
      <g stroke={color} strokeLinecap="round" fill="none">
        {kind === "octave" ? (
          <>
            <path d="M-4 -1 L4 -1" strokeWidth="1" />
            <path d="M-4 1 L4 1" strokeWidth="1" />
          </>
        ) : (
          <path d="M-4 0 L4 0" strokeWidth="1.6" strokeDasharray={kind === "parallel" ? "2 1.6" : undefined} />
        )}
      </g>
      <circle cx="-5" cy="0" r="1.8" fill={color} />
      <circle cx="5" cy="0" r="1.8" fill={color} />
    </svg>
  );
}

/**
 * The key for motif colors on the stage: each kept motif's particle shape,
 * color and name, in full ink while it plays, with how many times it has started.
 */
export function MotifKey({ items, title, reducedMotion, className }: { items: MotifKeyItem[]; title?: string; reducedMotion?: boolean; className?: string }) {
  if (items.length === 0) return null;
  const heading = (title ?? motifKeyTitle(items)).trim();
  return (
    <div className={cx("stage-glass pointer-events-none rounded-xl px-3 py-2", className)} aria-label={`${heading || motifKeyTitle(items)} key`} role="group">
      {heading && <p className="mb-1 text-[9.5px] font-semibold uppercase tracking-[0.18em] text-stage-text-3">{heading}</p>}
      <ul className="space-y-1">
        {items.map((m) => (
          <li
            key={m.motifId}
            className={cx("flex items-center gap-2 text-[11px] font-semibold", m.active ? "text-stage-text" : "text-stage-text-3", !reducedMotion && "transition-colors duration-200")}
          >
            {m.bandKind !== undefined ? (
              <BandGlyph kind={m.bandKind} color={m.color} size={12} />
            ) : m.trailAngle !== undefined ? (
              <TrailGlyph angle={m.trailAngle} color={m.color} size={12} />
            ) : (
              <MotifGlyph preset={m.preset} color={m.color} size={12} />
            )}
            <span className="max-w-[12rem] truncate">{m.name}</span>
            {m.count > 0 && <span className="tnum ml-auto pl-2 text-[10px] font-medium text-stage-text-3">×{m.count}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
