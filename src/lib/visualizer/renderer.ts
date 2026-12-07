import type { MotifParticle } from "./motif-particles";
import type { MotifRing } from "./motif-rings";
import type { SpotlightFrame } from "./effect-layers";
import type { Dynamic } from "@/shared/dynamics";

/** One glow to draw. Coordinates are normalized 0–1 on the stage. */
export interface GlowSprite {
  id: string;
  x: number;
  y: number;
  /** half-width / half-height as a fraction of stage width */
  rx: number;
  ry: number;
  /** radians; elongation direction */
  angle: number;
  /** hex color */
  color: string;
  /** brightness 0–1 (luminance, not alpha) */
  level: number;
  dynamic: Dynamic;
  selected?: boolean;
}

/**
 * A motif ring around a part's glow (ADR 0027). Ink and motif color only: it
 * never changes the glow's brightness or color. Built from MotifRing
 * (motif-rings.ts) plus the part's seat.
 */
export interface MotifRingSprite extends MotifRing {
  /** seat, 0–1 of the stage */
  x: number;
  y: number;
  /** ring radius before glowScale, as a share of the stage width */
  r: number;
}

export interface RenderScene {
  sprites: GlowSprite[];
  /** motif rings, drawn over the glows; omitted = none */
  motifRings?: MotifRingSprite[];
  /** motif particles, drawn over the rings; omitted = none */
  motifParticles?: MotifParticle[];
  /** spotlight clips (ADR 0030): darken the background under the glows, with soft openings; omitted = none */
  spotlights?: SpotlightFrame[];
  /** rhythm line and pitch trail particles (ADR 0030), drawn over the motif particles; omitted = none */
  effectParticles?: MotifParticle[];
  /** 0–1: how much a rhythm line replaces the conductor point; omitted = 0 */
  conductorFade?: number;
  showSeating: boolean;
  showConductor: boolean;
  /** 0.6–1.4 */
  glowScale: number;
}

/**
 * The one renderer interface. Preview, Customize, auth demo and MP4 export all
 * call `render(scene)`. Swap the implementation (PixiJS, Three, headless
 * canvas on AWS) without touching the pages.
 */
export interface GlowRenderer {
  mount(canvas: HTMLCanvasElement): void;
  resize(width: number, height: number, dpr: number): void;
  render(scene: RenderScene): void;
  destroy(): void;
}
