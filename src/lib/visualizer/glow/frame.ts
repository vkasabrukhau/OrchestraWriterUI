/**
 * One frame of the Orchestra Glow scene, ready to draw. Everything is in the
 * library's 1920 × 1080 design space (y down); colors are linear 0–1 RGB.
 * Produced by `composeFrame` (evaluator.ts), drawn by `WebGLGlowRenderer`.
 */

export type Vec2 = [number, number];
export type Vec3 = [number, number, number];

export const DESIGN_W = 1920;
export const DESIGN_H = 1080;

export interface OrbDraw {
  id: string;
  /** part index in the score (canonical order before visibility filtering); seeds the shader */
  index: number;
  color: Vec3;
  center: Vec2;
  halo: Vec2;
  radius: number;
  haloRadius: number;
  opacity: number;
  volume: number;
  attack: number;
  sustain: number;
  vibrato: number;
  tremolo: number;
  /** ages (s) of the last three onsets; 9 = none */
  ripples: Vec3;
}

export interface LinkDraw {
  a: Vec2;
  b: Vec2;
  color: Vec3;
  strength: number;
}

export interface GlowStyle {
  glow: number;
  motion: number;
  ripples: number;
  restOpacity: number;
  background: number;
}

/** The library's default "glow" preset (models.Style). */
export const GLOW_STYLE: GlowStyle = { glow: 1, motion: 1, ripples: 1, restOpacity: 0.1, background: 1 };

/**
 * One spotlight layer (ADR 0039): the stage darkened by `alpha` (0–0.9),
 * except at its holes. `holes` is x, y, radius triples in design pixels.
 */
export interface ShadeDraw {
  alpha: number;
  holes: number[];
}

export interface GlowFrame {
  /** seconds fed to the shaders' decorative oscillators (frozen at 0 with reduced motion) */
  time: number;
  /** smoothed ensemble response 0–1.3 */
  level: number;
  tint: Vec3;
  /** ages (s) of the last two ensemble swells; 9 = none */
  swells: Vec2;
  style: GlowStyle;
  links: LinkDraw[];
  orbs: OrbDraw[];
  /** spotlight layers, drawn under the links and orbs in order; absent = none */
  shade?: ShadeDraw[];
}

export function emptyFrame(): GlowFrame {
  return { time: 0, level: 0, tint: [0.62, 0.66, 0.77], swells: [9, 9], style: GLOW_STYLE, links: [], orbs: [] };
}
