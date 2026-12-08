import { EFFECT_TYPES, newClip, newEffectClip, type EffectClip, type EffectType, type ScorePos } from "@/shared/effect-clips";
import type { MotifColorId } from "@/shared/motif-effects";

/**
 * The effect registry (ADR 0037): one entry per effect type a user can put on
 * the timeline. The quick-insert popover, the effect library and the track
 * all read it, so adding an effect is one entry here plus its renderer and
 * its settings; the pickers need no change. List only effects that are
 * built: no placeholders for later-phase ideas.
 *
 * Plain data so it runs in tests and on any page; the icon for each type is
 * drawn by `EffectIcon` (src/components/effects).
 */

export const EFFECT_CATEGORIES = ["Parts", "Stage", "Text"] as const;
export type EffectCategory = (typeof EFFECT_CATEGORIES)[number];

export interface EffectDef {
  type: EffectType;
  name: string;
  category: EffectCategory;
  /** one line, on library cards and quick-insert rows */
  description: string;
  /** extra words that should find it */
  keywords: string[];
  /** "parts": the clip applies to the parts it lists; "stage": to the whole stage */
  target: "parts" | "stage";
  /** a clip inserted at a point (not drawn) covers this many bars */
  defaultBars: number;
  create(fields: { id: string; name: string; start: ScorePos; end: ScorePos; parts: string[] }): EffectClip;
  /** the clip's color on the track; note rings use their own look color instead */
  trackColor?: MotifColorId;
}

export const EFFECTS: readonly EffectDef[] = [
  {
    type: "note-rings",
    name: "Note rings",
    category: "Parts",
    description: "A ring fills note by note around each part's glow, with particles on every note.",
    keywords: ["motif", "phrase", "particles", "sparks", "trail", "burst", "ring"],
    target: "parts",
    defaultBars: 4,
    create: newClip,
  },
  {
    type: "spotlight",
    name: "Spotlight",
    category: "Stage",
    description: "Dims the stage around the chosen parts so they stand out. Their glows stay exactly as bright.",
    keywords: ["focus", "vignette", "dim", "highlight", "listen", "darken"],
    target: "parts",
    defaultBars: 4,
    create: (f) => newEffectClip("spotlight", f),
    trackColor: "silver",
  },
  {
    type: "rhythm-line",
    name: "Rhythm line",
    category: "Stage",
    description: "A line of particles along the bottom lights up under each part as it starts a note.",
    keywords: ["beat", "rhythm", "onset", "pulse", "meter", "conductor"],
    target: "stage",
    defaultBars: 8,
    create: (f) => newEffectClip("rhythm-line", f),
    trackColor: "ice",
  },
  {
    type: "pitch-trail",
    name: "Pitch trail",
    category: "Parts",
    description: "Particles leave each part's glow at a height set by the note, drawing the melody's shape.",
    keywords: ["melody", "contour", "pitch", "trail", "line", "high", "low"],
    target: "parts",
    defaultBars: 4,
    create: (f) => newEffectClip("pitch-trail", f),
    trackColor: "rose",
  },
  {
    type: "doubling-bands",
    name: "Doubling bands",
    category: "Parts",
    description: "Joins parts playing the same line with a band; a pulse runs along it on each shared note.",
    keywords: ["unison", "doubling", "octave", "together", "same", "connect", "link", "parallel"],
    target: "parts",
    defaultBars: 8,
    create: (f) => newEffectClip("doubling-bands", f),
    trackColor: "lime",
  },
];

/** Drag payload type for an effect dragged from a picker onto a timeline: the data is the effect type. */
export const EFFECT_DRAG_MIME = "application/x-ov-effect";

/** The effect a clip draws when nothing else was chosen. */
export const DEFAULT_EFFECT: EffectType = "note-rings";

const byType = new Map(EFFECTS.map((d) => [d.type, d]));

export function effectDef(type: EffectType): EffectDef {
  const def = byType.get(type);
  if (!def) throw new Error(`No effect registered for type ${type}`);
  return def;
}

export function isEffectType(value: unknown): value is EffectType {
  return typeof value === "string" && (EFFECT_TYPES as readonly string[]).includes(value) && byType.has(value as EffectType);
}
