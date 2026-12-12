/**
 * Effect clips (ADR 0036): the motif ring and particles as an effect the user
 * places on a timeline. A clip runs from one bar + beat to another, lists the
 * parts it applies to, and has its own look, with optional overrides per part.
 * Inside a clip the ring traces whatever its parts play, phrase by phrase; no
 * motif detection is needed.
 *
 * Saved inside DisplaySettings (`display.effectClips`), used when
 * `display.motifMode` is "clips". Times are score positions (bar + beat), so
 * clips stay on the music when the sync changes.
 *
 * `effect` names the effect type and picks the clip's own settings: note
 * rings (ADR 0036), spotlight, rhythm line and pitch trail (ADR 0038),
 * doubling bands (ADR 0041).
 */
import {
  MOTIF_BEAMS,
  MOTIF_COLOR_IDS,
  MOTIF_EFFECT_MODES,
  MOTIF_PARTICLE_PRESETS,
  MOTIF_REACH,
  MOTIF_RING_SHAPES,
  type MotifReach,
  type MotifStyle,
} from "./motif-effects";
import type { InfoMap } from "./info-map";

export const EFFECT_TYPES = ["note-rings", "spotlight", "rhythm-line", "pitch-trail", "doubling-bands"] as const;
export type EffectType = (typeof EFFECT_TYPES)[number];

/** How many recently inserted effect types a profile remembers (ADR 0037). */
export const MAX_RECENT_EFFECTS = 5;

/** Recently used effect types, newest first: unknown types and repeats dropped, capped. */
export function cleanRecentEffects(list: readonly unknown[]): EffectType[] {
  const out: EffectType[] = [];
  for (const v of list) {
    if (typeof v !== "string" || !(EFFECT_TYPES as readonly string[]).includes(v) || out.includes(v as EffectType)) continue;
    out.push(v as EffectType);
    if (out.length === MAX_RECENT_EFFECTS) break;
  }
  return out;
}

/** `hiddenEffects` with `type` hidden or shown: effect order, no repeats; undefined when none is hidden. */
export function withEffectHidden(list: readonly EffectType[] | undefined, type: EffectType, hidden: boolean): EffectType[] | undefined {
  const next = EFFECT_TYPES.filter((t) => (t === type ? hidden : (list ?? []).includes(t)));
  return next.length > 0 ? next : undefined;
}

export const MOTIF_MODES = ["auto", "clips"] as const;
/** auto: every kept motif wherever it plays (ADR 0035); clips: only inside effect clips */
export type MotifMode = (typeof MOTIF_MODES)[number];

/** A place in the score: 1-based playback bar, 1-based beat (fractional between beats). */
export interface ScorePos {
  bar: number;
  beat: number;
}

/** One clip's look, or one part's override of it. Missing fields mean auto (clip) or "same as clip" (part). */
export interface ClipLook extends MotifStyle {
  reach?: MotifReach;
  /** particle amount and size, 0.25–1.5 */
  intensity?: number;
}

export interface ClipPhrasing {
  /** a silence at least this long (score seconds) starts a new ring */
  gap: number;
  /** a ring holds at most this many notes */
  maxNotes: number;
}

/** Fields every effect clip has, whatever its type. */
export interface ClipBase {
  id: string;
  effect: EffectType;
  /** shown in the stage key */
  name: string;
  /** off = muted, kept on the track */
  enabled: boolean;
  start: ScorePos;
  /** exclusive */
  end: ScorePos;
  /** Instrument ids */
  parts: string[];
  /** score seconds; 0 = hard cut */
  fadeIn: number;
  fadeOut: number;
}

/** Motif rings and particles tracing what the clip's parts play (ADR 0036). */
export interface NoteRingsClip extends ClipBase {
  effect: "note-rings";
  phrasing: ClipPhrasing;
  /** particles dim inside other playing parts' glows */
  fadeOverGlows: boolean;
  /** when 3 or more parts start a phrase together, the last hits fly to one point between them */
  meetOnDoublings: boolean;
  look: ClipLook;
  /** per part id; fields here win over `look` */
  partLooks: Record<string, ClipLook>;
}

/** Dims the stage background except around the clip's parts (ADR 0038). Glows are untouched. */
export interface SpotlightClip extends ClipBase {
  effect: "spotlight";
  /** how dark the background gets, 0–0.9 */
  darkness: number;
  /** radius of the soft opening around each part, as a fraction of stage width */
  feather: number;
}

/** A line of particles along the bottom of the stage that light up at note starts (ADR 0038). */
export interface RhythmLineClip extends ClipBase {
  effect: "rhythm-line";
  /** beat: a stronger beat spreads the flash wider; even: every note start spreads the same */
  accent: RhythmAccent;
  /** only particles answering a note start are drawn */
  hideResting: boolean;
}

/** One part's dragged trail head, in stage units relative to its glow. */
export interface TrailOffset {
  dx: number;
  dy: number;
}

/** Particles leave each part's glow at a height set by the note and drift away (ADR 0038). */
export interface PitchTrailClip extends ClipBase {
  effect: "pitch-trail";
  /** degrees the trail drifts toward: 0 right, 90 up */
  angle: number;
  /** default head for every part: distance (fraction of stage width) and direction (degrees) from the glow */
  head: { distance: number; direction: number };
  /** per part id: a head the user dragged; wins over `head` */
  heads: Record<string, TrailOffset>;
  /** seconds of melody the trail shows */
  length: number;
  /** part: the part's own lowest to highest note; fixed: C2–C7 for every part */
  range: PitchRange;
}

/**
 * Bands between parts playing the same line inside the clip (ADR 0041). The
 * doublings are found from the score among `parts` (all visible parts when
 * empty). Each band blends between its two parts' own colors. Glows are
 * untouched.
 */
export interface DoublingBandsClip extends ClipBase {
  effect: "doubling-bands";
  /** unison: same notes or octaves; parallel: also a steady distance such as 3rds or 6ths */
  match: DoublingMatch;
  /** matched notes a doubling needs before it shows */
  minNotes: number;
  /** a pulse runs along the band on every shared note */
  pulses: boolean;
}

export type EffectClip = NoteRingsClip | SpotlightClip | RhythmLineClip | PitchTrailClip | DoublingBandsClip;

export const RHYTHM_ACCENTS = ["beat", "even"] as const;
export type RhythmAccent = (typeof RHYTHM_ACCENTS)[number];
export const PITCH_RANGES = ["part", "fixed"] as const;
export type PitchRange = (typeof PITCH_RANGES)[number];
export const DOUBLING_MATCHES = ["unison", "parallel"] as const;
export type DoublingMatch = (typeof DOUBLING_MATCHES)[number];
export const MIN_NOTES_RANGE = { min: 2, max: 8 } as const;

export const DARKNESS_RANGE = { min: 0, max: 0.9 } as const;
export const FEATHER_RANGE = { min: 0.04, max: 0.2 } as const;
export const TRAIL_LENGTH_RANGE = { min: 1, max: 4 } as const;
export const HEAD_DISTANCE_RANGE = { min: 0, max: 0.2 } as const;
/** a dragged head stays within this many stage units of its glow */
export const HEAD_OFFSET_LIMIT = 1;

export const isNoteRings = (c: EffectClip): c is NoteRingsClip => c.effect === "note-rings";
export const isSpotlight = (c: EffectClip): c is SpotlightClip => c.effect === "spotlight";
export const isRhythmLine = (c: EffectClip): c is RhythmLineClip => c.effect === "rhythm-line";
export const isPitchTrail = (c: EffectClip): c is PitchTrailClip => c.effect === "pitch-trail";
export const isDoublingBands = (c: EffectClip): c is DoublingBandsClip => c.effect === "doubling-bands";

export const DEFAULT_PHRASING: ClipPhrasing = { gap: 0.5, maxNotes: 12 };
export const PHRASE_GAP_RANGE = { min: 0.1, max: 3 } as const;
export const PHRASE_NOTES_RANGE = { min: 2, max: 32 } as const;
export const FADE_RANGE = { min: 0, max: 4 } as const;
export const INTENSITY_RANGE = { min: 0.25, max: 1.5 } as const;
export const MAX_CLIPS = 200;
export const MAX_CLIP_PARTS = 64;
export const MAX_CLIP_NAME = 60;

export type NewClipFields = { id: string; name: string; start: ScorePos; end: ScorePos; parts: string[] };

/** A new note-rings clip with every look on auto. */
export function newClip(fields: NewClipFields): NoteRingsClip {
  return {
    ...fields,
    effect: "note-rings",
    enabled: true,
    fadeIn: 0,
    fadeOut: 0,
    phrasing: { ...DEFAULT_PHRASING },
    fadeOverGlows: true,
    meetOnDoublings: true,
    look: {},
    partLooks: {},
  };
}

/** A new clip of any type with that type's defaults. */
export function newEffectClip(type: EffectType, fields: NewClipFields): EffectClip {
  const base = { ...fields, enabled: true, fadeIn: 0, fadeOut: 0 };
  switch (type) {
    case "note-rings":
      return newClip(fields);
    case "spotlight":
      return { ...base, effect: "spotlight", darkness: 0.6, feather: 0.1, fadeIn: 0.6, fadeOut: 0.6 };
    case "rhythm-line":
      return { ...base, effect: "rhythm-line", parts: [], accent: "beat", hideResting: false };
    case "pitch-trail":
      return { ...base, effect: "pitch-trail", angle: 0, head: { distance: 0.035, direction: 0 }, heads: {}, length: 2.5, range: "part" };
    case "doubling-bands":
      return { ...base, effect: "doubling-bands", match: "unison", minNotes: 3, pulses: true, fadeIn: 0.3, fadeOut: 0.3 };
  }
}

/* ------------------------------------------------------------------ */
/* Score positions                                                      */
/* ------------------------------------------------------------------ */

/** Beats per bar from the score's time signature (the info map keeps one for the whole score). */
export function beatsPerBar(infoMap: Pick<InfoMap, "timeSignature">): number {
  const n = Number(infoMap.timeSignature?.split("/")[0]);
  return Number.isFinite(n) && n > 0 ? n : 4;
}

/** Score seconds at a bar + beat. Past the last bar is the end of the score. */
export function scoreTimeOf(infoMap: Pick<InfoMap, "measures" | "duration" | "timeSignature">, pos: ScorePos): number {
  const ms = infoMap.measures;
  if (ms.length === 0) return 0;
  if (pos.bar > ms.length) return infoMap.duration;
  const m = ms[Math.max(0, Math.round(pos.bar) - 1)];
  const beats = beatsPerBar(infoMap);
  const frac = Math.max(0, Math.min(1, (pos.beat - 1) / beats));
  return m.startTime + frac * m.duration;
}

/** The bar + beat at a score time, snapped to `snap` beats (0 = no snapping). */
export function scorePosAt(infoMap: Pick<InfoMap, "measures" | "duration" | "timeSignature">, t: number, snap = 1): ScorePos {
  const ms = infoMap.measures;
  if (ms.length === 0) return { bar: 1, beat: 1 };
  const beats = beatsPerBar(infoMap);
  if (t >= infoMap.duration) return { bar: ms.length + 1, beat: 1 };
  let lo = 0;
  let hi = ms.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ms[mid].startTime <= t + 1e-9) lo = mid;
    else hi = mid - 1;
  }
  const m = ms[lo];
  let beat = m.duration > 0 ? Math.max(0, (t - m.startTime) / m.duration) * beats : 0;
  if (snap > 0) beat = Math.round(beat / snap) * snap;
  if (beat >= beats - 1e-9) return lo + 1 < ms.length ? { bar: lo + 2, beat: 1 } : { bar: ms.length + 1, beat: 1 };
  return { bar: m.number, beat: Math.round((1 + beat) * 1000) / 1000 };
}

/** A clip's span in score seconds. */
export function clipSpan(infoMap: Pick<InfoMap, "measures" | "duration" | "timeSignature">, clip: Pick<EffectClip, "start" | "end">): { start: number; end: number } {
  const start = scoreTimeOf(infoMap, clip.start);
  return { start, end: Math.max(start, scoreTimeOf(infoMap, clip.end)) };
}

/** The look a part gets in a clip: its override, then the clip's look. */
export function partLook(clip: NoteRingsClip, partId: string): ClipLook {
  const own = clip.partLooks[partId];
  if (!own) return clip.look;
  const out: ClipLook = { ...clip.look };
  for (const [k, v] of Object.entries(own)) if (v !== undefined) (out as Record<string, unknown>)[k] = v;
  return out;
}

/** Drop parts the score no longer has (from `parts`, and from `partLooks` or `heads`). */
export function pruneClipParts(clips: EffectClip[], partIds: Set<string>): EffectClip[] {
  return clips.map((c) => {
    const parts = c.parts.filter((p) => partIds.has(p));
    if (isNoteRings(c)) {
      const looks = Object.entries(c.partLooks).filter(([p]) => partIds.has(p));
      return parts.length === c.parts.length && looks.length === Object.keys(c.partLooks).length ? c : { ...c, parts, partLooks: Object.fromEntries(looks) };
    }
    if (isPitchTrail(c)) {
      const heads = Object.entries(c.heads).filter(([p]) => partIds.has(p));
      return parts.length === c.parts.length && heads.length === Object.keys(c.heads).length ? c : { ...c, parts, heads: Object.fromEntries(heads) };
    }
    return parts.length === c.parts.length ? c : { ...c, parts };
  });
}

/* ------------------------------------------------------------------ */
/* Validation                                                           */
/* ------------------------------------------------------------------ */

export class EffectClipsShapeError extends Error {}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function oneOf<T extends string>(value: unknown, allowed: readonly T[], field: string): T {
  if (typeof value !== "string" || !(allowed as readonly string[]).includes(value)) {
    throw new EffectClipsShapeError(`${field} must be one of ${allowed.join(", ")}`);
  }
  return value as T;
}

function finite(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new EffectClipsShapeError(`${field} must be a number`);
  return value;
}

const clampTo = (v: number, r: { min: number; max: number }) => Math.max(r.min, Math.min(r.max, v));

function bool(value: unknown, field: string): boolean {
  if (typeof value !== "boolean") throw new EffectClipsShapeError(`${field} must be true or false`);
  return value;
}

function parsePos(value: unknown, field: string): ScorePos {
  if (!isObject(value)) throw new EffectClipsShapeError(`${field} must be an object`);
  const bar = Math.round(finite(value.bar, `${field}.bar`));
  const beat = finite(value.beat, `${field}.beat`);
  if (bar < 1) throw new EffectClipsShapeError(`${field}.bar must be 1 or more`);
  if (beat < 1) throw new EffectClipsShapeError(`${field}.beat must be 1 or more`);
  return { bar, beat };
}

function parseLook(value: unknown, field: string): ClipLook {
  if (!isObject(value)) throw new EffectClipsShapeError(`${field} must be an object`);
  const look: ClipLook = {};
  if (value.preset !== undefined) look.preset = oneOf(value.preset, MOTIF_PARTICLE_PRESETS, `${field}.preset`);
  if (value.color !== undefined) look.color = oneOf(value.color, MOTIF_COLOR_IDS, `${field}.color`);
  if (value.effect !== undefined) look.effect = oneOf(value.effect, MOTIF_EFFECT_MODES, `${field}.effect`);
  if (value.ring !== undefined) look.ring = oneOf(value.ring, MOTIF_RING_SHAPES, `${field}.ring`);
  if (value.beam !== undefined) look.beam = oneOf(value.beam, MOTIF_BEAMS, `${field}.beam`);
  if (value.reach !== undefined) look.reach = oneOf(value.reach, MOTIF_REACH, `${field}.reach`);
  if (value.intensity !== undefined) look.intensity = clampTo(finite(value.intensity, `${field}.intensity`), INTENSITY_RANGE);
  return look;
}

function parseOffset(value: unknown, field: string): TrailOffset {
  if (!isObject(value)) throw new EffectClipsShapeError(`${field} must be an object`);
  const lim = { min: -HEAD_OFFSET_LIMIT, max: HEAD_OFFSET_LIMIT };
  return { dx: clampTo(finite(value.dx, `${field}.dx`), lim), dy: clampTo(finite(value.dy, `${field}.dy`), lim) };
}

/** Degrees folded into 0–360. */
const wrapDegrees = (v: number) => ((v % 360) + 360) % 360;

function parseClip(value: unknown, field: string): EffectClip {
  if (!isObject(value)) throw new EffectClipsShapeError(`${field} must be an object`);
  if (typeof value.id !== "string" || value.id === "" || value.id.length > 64) throw new EffectClipsShapeError(`${field}.id must be a short string`);
  if (typeof value.name !== "string") throw new EffectClipsShapeError(`${field}.name must be a string`);
  if (!Array.isArray(value.parts) || !value.parts.every((p) => typeof p === "string")) throw new EffectClipsShapeError(`${field}.parts must be an array of part ids`);
  if (value.parts.length > MAX_CLIP_PARTS) throw new EffectClipsShapeError(`${field}.parts can hold at most ${MAX_CLIP_PARTS} parts`);
  const effect = oneOf(value.effect, EFFECT_TYPES, `${field}.effect`);
  const base = {
    id: value.id,
    name: value.name.trim().slice(0, MAX_CLIP_NAME),
    enabled: bool(value.enabled, `${field}.enabled`),
    start: parsePos(value.start, `${field}.start`),
    end: parsePos(value.end, `${field}.end`),
    parts: [...new Set(value.parts as string[])],
    fadeIn: clampTo(finite(value.fadeIn, `${field}.fadeIn`), FADE_RANGE),
    fadeOut: clampTo(finite(value.fadeOut, `${field}.fadeOut`), FADE_RANGE),
  };
  switch (effect) {
    case "note-rings": {
      const phrasing = value.phrasing;
      if (!isObject(phrasing)) throw new EffectClipsShapeError(`${field}.phrasing must be an object`);
      if (!isObject(value.partLooks)) throw new EffectClipsShapeError(`${field}.partLooks must be an object`);
      const partLooks: Record<string, ClipLook> = {};
      for (const [id, look] of Object.entries(value.partLooks)) partLooks[id] = parseLook(look, `${field}.partLooks.${id}`);
      if (Object.keys(partLooks).length > MAX_CLIP_PARTS) throw new EffectClipsShapeError(`${field}.partLooks can hold at most ${MAX_CLIP_PARTS} parts`);
      return {
        ...base,
        effect,
        phrasing: {
          gap: clampTo(finite(phrasing.gap, `${field}.phrasing.gap`), PHRASE_GAP_RANGE),
          maxNotes: Math.round(clampTo(finite(phrasing.maxNotes, `${field}.phrasing.maxNotes`), PHRASE_NOTES_RANGE)),
        },
        fadeOverGlows: bool(value.fadeOverGlows, `${field}.fadeOverGlows`),
        meetOnDoublings: bool(value.meetOnDoublings, `${field}.meetOnDoublings`),
        look: parseLook(value.look, `${field}.look`),
        partLooks,
      };
    }
    case "spotlight":
      return {
        ...base,
        effect,
        darkness: clampTo(finite(value.darkness, `${field}.darkness`), DARKNESS_RANGE),
        feather: clampTo(finite(value.feather, `${field}.feather`), FEATHER_RANGE),
      };
    case "rhythm-line":
      return {
        ...base,
        effect,
        parts: [],
        accent: oneOf(value.accent, RHYTHM_ACCENTS, `${field}.accent`),
        hideResting: bool(value.hideResting, `${field}.hideResting`),
      };
    case "pitch-trail": {
      const head = value.head;
      if (!isObject(head)) throw new EffectClipsShapeError(`${field}.head must be an object`);
      if (!isObject(value.heads)) throw new EffectClipsShapeError(`${field}.heads must be an object`);
      const heads: Record<string, TrailOffset> = {};
      for (const [id, off] of Object.entries(value.heads)) heads[id] = parseOffset(off, `${field}.heads.${id}`);
      if (Object.keys(heads).length > MAX_CLIP_PARTS) throw new EffectClipsShapeError(`${field}.heads can hold at most ${MAX_CLIP_PARTS} parts`);
      return {
        ...base,
        effect,
        angle: wrapDegrees(finite(value.angle, `${field}.angle`)),
        head: {
          distance: clampTo(finite(head.distance, `${field}.head.distance`), HEAD_DISTANCE_RANGE),
          direction: wrapDegrees(finite(head.direction, `${field}.head.direction`)),
        },
        heads,
        length: clampTo(finite(value.length, `${field}.length`), TRAIL_LENGTH_RANGE),
        range: oneOf(value.range, PITCH_RANGES, `${field}.range`),
      };
    }
    case "doubling-bands":
      return {
        ...base,
        effect,
        match: oneOf(value.match, DOUBLING_MATCHES, `${field}.match`),
        minNotes: Math.round(clampTo(finite(value.minNotes, `${field}.minNotes`), MIN_NOTES_RANGE)),
        pulses: bool(value.pulses, `${field}.pulses`),
      };
  }
}

/**
 * Check stored or submitted effect clips. Unknown keys are dropped and ranges
 * clamped; wrong types throw EffectClipsShapeError with a readable message.
 */
export function parseEffectClips(value: unknown): EffectClip[] {
  if (!Array.isArray(value)) throw new EffectClipsShapeError("effectClips must be an array");
  if (value.length > MAX_CLIPS) throw new EffectClipsShapeError(`effectClips can hold at most ${MAX_CLIPS} clips`);
  const clips = value.map((c, i) => parseClip(c, `effectClips[${i}]`));
  const ids = new Set<string>();
  for (const c of clips) {
    if (ids.has(c.id)) throw new EffectClipsShapeError(`effectClips has two clips with id ${c.id}`);
    ids.add(c.id);
  }
  return clips;
}

/**
 * `display.hiddenEffects`: a list of effect types. Strict (server, autosave)
 * throws on anything else; lenient (`.ovproj` import) drops unknown entries.
 * Repeats are dropped and the list is kept in effect order either way.
 */
export function parseHiddenEffects(value: unknown, opts: { lenient?: boolean } = {}): EffectType[] {
  if (!Array.isArray(value)) {
    if (opts.lenient) return [];
    throw new EffectClipsShapeError("hiddenEffects must be a list of effect types");
  }
  for (const v of value) {
    if (!opts.lenient && (typeof v !== "string" || !(EFFECT_TYPES as readonly string[]).includes(v))) {
      throw new EffectClipsShapeError(`hiddenEffects entries must be one of ${EFFECT_TYPES.join(", ")}`);
    }
  }
  return EFFECT_TYPES.filter((t) => value.includes(t));
}

export function parseMotifMode(value: unknown): MotifMode {
  if (typeof value !== "string" || !(MOTIF_MODES as readonly string[]).includes(value)) throw new EffectClipsShapeError(`motifMode must be one of ${MOTIF_MODES.join(", ")}`);
  return value as MotifMode;
}
