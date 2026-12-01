/**
 * How kept motifs look on the stage (ADR 0027, "Stage display"): a neon ring
 * around each part that plays one, and particles where the beam lands on each
 * note. Saved inside DisplaySettings (`display.motifEffects`); absent = the
 * defaults below. Every per-motif choice starts as "auto", which the
 * visualizer resolves from the motif's character (speed, leaps, rhythm).
 *
 * Colors are stored as ids from a fixed palette, never as free hex, because
 * they are painted on the canvas. The palette avoids the section hues so a
 * motif color never reads as a section.
 */

export const MOTIF_PARTICLE_PRESETS = ["sparks", "embers", "petals", "shards"] as const;
export type MotifParticlePreset = (typeof MOTIF_PARTICLE_PRESETS)[number];

export const MOTIF_COLOR_IDS = ["lime", "ice", "silver", "rose"] as const;
export type MotifColorId = (typeof MOTIF_COLOR_IDS)[number];

/** Saturated hues away from the section colors (amber, green, coral, periwinkle, orchid). */
export const MOTIF_COLORS: Record<MotifColorId, string> = {
  lime: "#c6f24e",
  ice: "#6fe0ff",
  silver: "#eef1ff",
  rose: "#ff72b0",
};

export const MOTIF_COLOR_LABELS: Record<MotifColorId, string> = { lime: "Lime", ice: "Ice", silver: "Silver", rose: "Rose" };
export const MOTIF_PRESET_LABELS: Record<MotifParticlePreset, string> = { sparks: "Sparks", embers: "Embers", petals: "Petals", shards: "Shards" };

export const MOTIF_EFFECT_MODES = ["auto", "burst", "trail"] as const;
export const MOTIF_RING_SHAPES = ["auto", "round", "corners"] as const;
export const MOTIF_BEAMS = ["auto", "steady", "accelerate"] as const;
export const MOTIF_REACH = ["close", "medium", "broad"] as const;

export type MotifEffectMode = (typeof MOTIF_EFFECT_MODES)[number];
export type MotifRingShape = (typeof MOTIF_RING_SHAPES)[number];
export type MotifBeam = (typeof MOTIF_BEAMS)[number];
export type MotifReach = (typeof MOTIF_REACH)[number];

/** One motif's look. Missing fields mean "auto". */
export interface MotifStyle {
  preset?: MotifParticlePreset;
  color?: MotifColorId;
  /** burst on each note, or a trail behind the beam */
  effect?: MotifEffectMode;
  /** a round ring, or a corner on each note */
  ring?: MotifRingShape;
  /** a steady beam, or one that accelerates into each note */
  beam?: MotifBeam;
}

export interface MotifEffects {
  /** how far particles fly */
  reach: MotifReach;
  /** particles dim inside other playing parts' glows, so no part looks lit or louder than written */
  fadeOverGlows: boolean;
  /** when 3 or more parts play the same statement, the last hit flies to one point between them */
  meetOnDoublings: boolean;
  /** per motif id */
  styles: Record<string, MotifStyle>;
}

export const DEFAULT_MOTIF_EFFECTS: MotifEffects = {
  reach: "broad",
  fadeOverGlows: true,
  meetOnDoublings: true,
  styles: {},
};

/** Styles for more motifs than this are refused (a project rarely keeps more than a handful). */
export const MAX_MOTIF_STYLES = 200;

export class MotifEffectsShapeError extends Error {}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], field: string): T {
  if (typeof value !== "string" || !(allowed as readonly string[]).includes(value)) {
    throw new MotifEffectsShapeError(`${field} must be one of ${allowed.join(", ")}`);
  }
  return value as T;
}

/**
 * Check a stored or submitted MotifEffects. Unknown keys are dropped; wrong
 * types throw MotifEffectsShapeError with a readable message.
 */
export function parseMotifEffects(value: unknown): MotifEffects {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new MotifEffectsShapeError("motifEffects must be an object");
  const v = value as Record<string, unknown>;
  const reach = oneOf(v.reach, MOTIF_REACH, "motifEffects.reach");
  for (const field of ["fadeOverGlows", "meetOnDoublings"] as const) {
    if (typeof v[field] !== "boolean") throw new MotifEffectsShapeError(`motifEffects.${field} must be true or false`);
  }
  if (typeof v.styles !== "object" || v.styles === null || Array.isArray(v.styles)) throw new MotifEffectsShapeError("motifEffects.styles must be an object");
  const entries = Object.entries(v.styles as Record<string, unknown>);
  if (entries.length > MAX_MOTIF_STYLES) throw new MotifEffectsShapeError(`motifEffects.styles can hold at most ${MAX_MOTIF_STYLES} motifs`);
  const styles: Record<string, MotifStyle> = {};
  for (const [id, raw] of entries) {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new MotifEffectsShapeError(`motifEffects.styles.${id} must be an object`);
    const r = raw as Record<string, unknown>;
    const style: MotifStyle = {};
    if (r.preset !== undefined) style.preset = oneOf(r.preset, MOTIF_PARTICLE_PRESETS, `motifEffects.styles.${id}.preset`);
    if (r.color !== undefined) style.color = oneOf(r.color, MOTIF_COLOR_IDS, `motifEffects.styles.${id}.color`);
    if (r.effect !== undefined) style.effect = oneOf(r.effect, MOTIF_EFFECT_MODES, `motifEffects.styles.${id}.effect`);
    if (r.ring !== undefined) style.ring = oneOf(r.ring, MOTIF_RING_SHAPES, `motifEffects.styles.${id}.ring`);
    if (r.beam !== undefined) style.beam = oneOf(r.beam, MOTIF_BEAMS, `motifEffects.styles.${id}.beam`);
    styles[id] = style;
  }
  return { reach, fadeOverGlows: v.fadeOverGlows as boolean, meetOnDoublings: v.meetOnDoublings as boolean, styles };
}
