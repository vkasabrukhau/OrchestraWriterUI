import type { InfoMap } from "@/shared/info-map";
import type { DisplaySettings } from "@/shared/project-file";
import type { Section } from "@/shared/sections";
import { motifRingsAt, type MotifRing } from "./motif-rings";
import { motifParticlesAt, type MotifFx, type MotifParticle } from "./motif-particles";
import { pitchTrailsAt, rhythmLineAt, spotlightAt, type EffectLayers, type SpotlightFrame } from "./effect-layers";
import { sectionColor } from "./scene";
import { bandsAt, type BandSprite } from "./doubling-bands";
import { DESIGN_H, DESIGN_W, type ShadeDraw } from "./glow/frame";
import type { ComposedFrame } from "./glow/compose";

/**
 * Effects on the WebGL stage (ADR 0039): the pure effect models (motif rings
 * and particles, spotlight, rhythm line, pitch trail; ADRs 0035–0038) sampled
 * at score time and placed from the composed frame, so they sit where the
 * glows are actually drawn: after pulls and transforms, hidden parts dropped.
 *
 * Doubling bands (ADR 0041), rings, particles, the rhythm line and trails are drawn by `drawEffects` on
 * a 2D overlay; the spotlight goes to the renderer as `GlowFrame.shade`.
 * Effects never change a glow's brightness, color, size or position; motif
 * rings and particles follow the size the glow is drawn at (`followRing`).
 */

/** The stage is always drawn 16:9 (Preview, Customize and MP4 export). */
export const STAGE_ASPECT = 16 / 9;

/**
 * Ring radius in design pixels for one part of a 17-part score at glow size 1:
 * between the largest core (about 70 px) and the halo, like the Canvas 2D
 * ring (0.64 of the old glow's half-width). Scaled by the library's part-count
 * factor, so rings shrink with the orbs on a 64-part stage.
 */
export const RING_DESIGN_PX = 96;

/**
 * Rings follow their blob (2026-12-08): the ring's radius moves by this share
 * of the blob's drawn radius relative to `RING_REF_CORE_PX` (the core at which
 * the ring sits at `RING_DESIGN_PX`). 0 = fixed ring, 1 = fully proportional.
 * The blob's size includes the recording's swell, so the ring does too.
 */
export const RING_FOLLOW = 0.5;
/** design px (17 parts, glow size 1): a loud core, where the ring keeps its base radius */
export const RING_REF_CORE_PX = 70;
/** the ring stays at least this far out from the drawn core, as a multiple of its radius */
export const RING_CLEARANCE = 1.2;

/** A motif ring placed on the stage: center 0–1 of the stage, radius as a share of its width (glow size included). */
export interface MotifRingSprite extends MotifRing {
  x: number;
  y: number;
  r: number;
}

/** Everything the overlay draws for one frame, plus the spotlight for the renderer. */
export interface EffectSprites {
  rings: MotifRingSprite[];
  /** doubling bands, drawn under the rings and particles (ADR 0041) */
  bands: BandSprite[];
  /** motif particles, then the rhythm line and pitch trails */
  particles: MotifParticle[];
  spotlights: SpotlightFrame[];
  /** 0–1: how much the rhythm line hides the conductor mark and caption */
  conductorFade: number;
}

export const NO_EFFECTS: EffectSprites = { rings: [], bands: [], particles: [], spotlights: [], conductorFade: 0 };

export interface EffectSources {
  fx: MotifFx | null;
  layers: EffectLayers | null;
}

export function hasEffects(src: EffectSources): boolean {
  return Boolean(
    (src.fx && src.fx.index.entries.length > 0) || (src.layers && (src.layers.spotlights.length > 0 || src.layers.rhythm.length > 0 || src.layers.trails.length > 0 || src.layers.bands.length > 0)),
  );
}

const hex2 = (v: number) =>
  Math.round(Math.max(0, Math.min(1, v)) * 255)
    .toString(16)
    .padStart(2, "0");

/** The ring radius for a stage of `partCount` parts, as a share of stage width. */
export function ringRadius(partCount: number, glowScale: number): number {
  const factor = Math.min(1, Math.sqrt(17 / Math.max(1, partCount)));
  return (RING_DESIGN_PX * factor * (glowScale > 0 ? glowScale : 1)) / DESIGN_W;
}

/**
 * The ring radius around a blob drawn at `drawn` (share of stage width), given
 * the stage's base ring radius `base` (`ringRadius`): it swells and shrinks
 * with the blob, damped by `RING_FOLLOW`, and never closes in on the core.
 */
export function followRing(base: number, drawn: number): number {
  const ref = (base * RING_REF_CORE_PX) / RING_DESIGN_PX;
  const followed = base * (1 + RING_FOLLOW * (drawn / ref - 1));
  return Math.max(followed, drawn * RING_CLEARANCE);
}

/**
 * The effects at score time `time`, placed from `composed`. Nothing is drawn
 * when `display.showMotifs` is off. Reduced motion: no particles (motif
 * particles), and the models' own reduced-motion rules for the rest.
 */
export function effectSprites(
  infoMap: InfoMap,
  display: DisplaySettings,
  src: EffectSources,
  composed: ComposedFrame,
  opts: { time: number; reducedMotion: boolean },
): EffectSprites {
  if (display.showMotifs === false || !hasEffects(src)) return NO_EFFECTS;
  const seats = new Map(composed.rendered.map((r) => [r.id, r]));
  const position = (partId: string) => {
    const r = seats.get(partId);
    return r ? { x: r.x, y: r.y } : undefined;
  };
  const R = ringRadius(infoMap.instruments.length, display.glowScale);
  // each part's ring follows its blob as drawn this frame
  const ringOf = new Map(composed.rendered.map((r) => [r.id, followRing(R, r.r * (r.breath ?? 1))]));
  const ringR = (partId: string) => ringOf.get(partId) ?? R;
  const rm = opts.reducedMotion;
  // the color drawn this frame, so trails and bands follow color groups and transforms
  const drawnColor = (partId: string) => {
    const c = composed.colors.get(partId);
    return c ? `#${hex2(c[0])}${hex2(c[1])}${hex2(c[2])}` : "#ffffff";
  };

  const rings: MotifRingSprite[] = [];
  const particles: MotifParticle[] = [];
  const fx = src.fx;
  if (fx && fx.index.entries.length > 0) {
    for (const ring of motifRingsAt(fx.index, opts.time, { reducedMotion: rm })) {
      const seat = seats.get(ring.partId);
      if (seat) rings.push({ ...ring, x: seat.x, y: seat.y, r: ringR(ring.partId) });
    }
    if (!rm) {
      const playing = new Map(composed.activity.map((a) => [a.id, a.level]));
      const glows = composed.rendered.filter((r) => (playing.get(r.id) ?? 0) > 0.05).map((r) => ({ partId: r.id, x: r.x, y: r.y, r: ringR(r.id) * 1.1 }));
      particles.push(...motifParticlesAt(fx.index, fx.events, opts.time, { aspect: STAGE_ASPECT, position, ringRadius: ringR, glows }));
    }
  }

  let spotlights: SpotlightFrame[] = [];
  let conductorFade = 0;
  const layers = src.layers;
  let bands: BandSprite[] = [];
  if (layers && layers.bands.length > 0) {
    // ribbons run between the glows as drawn (pulls, transforms) and stop at each glow's followed rim
    bands = bandsAt(layers.bands, opts.time, rm, {
      aspect: STAGE_ASPECT,
      position,
      rim: ringR,
      seats: composed.rendered.map((r) => ({ id: r.id, x: r.x, y: r.y })),
      color: drawnColor,
      ringRadius: R,
    });
  }
  if (layers && (layers.spotlights.length > 0 || layers.rhythm.length > 0 || layers.trails.length > 0)) {
    const stage = {
      aspect: STAGE_ASPECT,
      position,
      color: drawnColor,
      sectionColor: (section: Section) => sectionColor(display, section),
    };
    spotlights = spotlightAt(layers, opts.time, rm, stage);
    const line = rhythmLineAt(layers, opts.time, rm, stage);
    conductorFade = line.conductorFade;
    particles.push(...line.particles, ...pitchTrailsAt(layers, opts.time, rm, stage));
  }
  if (rings.length === 0 && bands.length === 0 && particles.length === 0 && spotlights.length === 0 && conductorFade === 0) return NO_EFFECTS;
  return { rings, bands, particles, spotlights, conductorFade };
}

/** The spotlight layers for `GlowFrame.shade`, in design pixels; undefined when there are none. */
export function shadeOf(spotlights: SpotlightFrame[]): ShadeDraw[] | undefined {
  if (spotlights.length === 0) return undefined;
  return spotlights.map((s) => ({
    alpha: s.alpha,
    holes: s.holes.flatMap((h) => [h.x * DESIGN_W, h.y * DESIGN_H, h.r * DESIGN_W]),
  }));
}
