import type { InfoMap } from "@/shared/info-map";
import { activeOccurrences, type Motif, type MotifMap } from "@/shared/motifs";
import {
  DEFAULT_MOTIF_EFFECTS,
  MOTIF_COLOR_IDS,
  MOTIF_COLORS,
  type MotifColorId,
  type MotifEffects,
  type MotifParticlePreset,
  type MotifReach,
} from "@/shared/motif-effects";

/**
 * Motif rings (ADR 0035, "Stage display"). While a part plays a kept motif,
 * a neon ring around its glow fills one segment per note, each sized by the
 * rhythm. Calm motifs get a round ring and a steady beam; energetic ones get
 * a corner on every note and a beam that accelerates into each corner and
 * hits it (spike, flash, a spring pulse of the whole ring, an afterimage).
 * Notes still to come show as a faint track. The ring never touches the
 * glow: brightness stays the written dynamic and color stays the section.
 *
 * Everything here is a pure function of score time, so seeking, Preview,
 * Customize and MP4 export draw identical frames.
 */

/** One note's arc, as fractions of the ring (0 = 12 o'clock, clockwise). */
export interface RingSegment {
  from: number;
  to: number;
}

/** Ring radius as a share of the glow's base half-width (GLOW_SIZE rx). */
export const MOTIF_RING_RADIUS = 0.64;

/** seconds */
export const RING_FADE_IN = 0.12;
export const RING_FADE_OUT = 0.45;
export const IMPACT_SECONDS = 0.28;
export const GHOST_SECONDS = 0.34;
export const PULSE_SECONDS = 0.45;
/** a note shorter than this hits (and pulses) proportionally softer, so fast figures don't strobe */
export const FULL_IMPACT_NOTE = 0.22;
/** gap between segments as a fraction of the ring, shrunk for many notes */
const SEGMENT_GAP = 0.02;
/** a segment gets at least this share of an equal split, so short notes stay visible */
const MIN_EQUAL_SHARE = 0.5;
/** polygon edges longer than this share of the turn get extra bends so the shape stays round-ish */
const MAX_EDGE_SPAN = 0.3;

/* ------------------------------------------------------------------ */
/* Character and style                                                  */
/* ------------------------------------------------------------------ */

export interface MotifCharacter {
  /** median over its statements */
  notesPerSec: number;
  /** mean absolute interval, semitones */
  meanLeap: number;
  /** spread of the rhythm ratios (0 = even rhythm) */
  rhythmVar: number;
  /** 0 (calm, lyrical) → 1 (rapid, driving) */
  energy: number;
  /** how hard it hits, from its character rather than its loudness */
  intensity: number;
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const easeOutCubic = (u: number) => 1 - Math.pow(1 - clamp(u, 0, 1), 3);

export function motifCharacter(motif: Motif): MotifCharacter {
  const rates = motif.occurrences.map((o) => (o.endTime > o.startTime ? o.noteIndices.length / (o.endTime - o.startTime) : 0));
  return characterOf(
    rates,
    motif.tokens.map((t) => Math.abs(t.interval)),
    motif.tokens.slice(1).map((t) => t.rhythm),
  );
}

/**
 * The character of plain notes (effect clips, ADR 0036): each phrase is one
 * statement, steps between neighbouring notes give the leaps and the log2
 * ratios of neighbouring onset gaps give the rhythm, as for a motif.
 */
export function noteCharacter(phrases: Array<Array<{ time: number; duration: number; pitch: number }>>): MotifCharacter {
  const rates: number[] = [];
  const leaps: number[] = [];
  const rhythm: number[] = [];
  for (const notes of phrases) {
    if (notes.length < 2) continue;
    const last = notes[notes.length - 1];
    const span = last.time + last.duration - notes[0].time;
    if (span > 0) rates.push(notes.length / span);
    for (let i = 1; i < notes.length; i++) {
      leaps.push(Math.abs(notes[i].pitch - notes[i - 1].pitch));
      if (i >= 2) {
        const a = notes[i - 1].time - notes[i - 2].time;
        const b = notes[i].time - notes[i - 1].time;
        if (a > 0 && b > 0) rhythm.push(Math.log2(b / a));
      }
    }
  }
  return characterOf(rates, leaps, rhythm);
}

/** Character from statement rates (notes/s), absolute leaps (semitones) and log2 rhythm ratios. */
function characterOf(rawRates: number[], leaps: number[], rh: number[]): MotifCharacter {
  const rates = rawRates.filter((r) => r > 0).sort((a, b) => a - b);
  const notesPerSec = rates[Math.floor(rates.length / 2)] ?? 1;
  const meanLeap = leaps.reduce((a, b) => a + b, 0) / Math.max(1, leaps.length);
  const mean = rh.reduce((a, b) => a + b, 0) / Math.max(1, rh.length);
  const rhythmVar = Math.sqrt(rh.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, rh.length));
  const energy = clamp(clamp((notesPerSec - 2) / 6, 0, 1) * 0.75 + clamp((meanLeap - 2) / 6, 0, 1) * 0.25 + (rhythmVar > 0.6 ? 0.05 : 0), 0, 1);
  const intensity = clamp(0.4 + 0.07 * notesPerSec + 0.06 * meanLeap, 0.4, 1.3);
  return { notesPerSec, meanLeap, rhythmVar, energy, intensity };
}

/** A motif's look with every "auto" decided. */
export interface ResolvedMotifStyle {
  /** the motif id, or the effect clip id (ADR 0036) */
  motifId: string;
  /** the stage key row this look belongs to: the motif or clip id, or `clip::part` for a part override with its own color or particles */
  keyId: string;
  name: string;
  preset: MotifParticlePreset;
  colorId: MotifColorId;
  /** hex */
  color: string;
  effect: "burst" | "trail";
  ring: "round" | "corners";
  /** beam start speed as a share of its average: 1 = steady, lower = accelerates into each note */
  startSpeed: number;
  character: MotifCharacter;
  /** how far particles fly */
  reach: MotifReach;
  /** particles dim inside other playing parts' glows */
  fadeOverGlows: boolean;
  /** doubled statements' last hits meet between the parts */
  meetOnDoublings: boolean;
  /** particle amount and size multiplier (1 for motifs) */
  intensity: number;
}

export const autoEffect = (c: MotifCharacter): "burst" | "trail" => (c.notesPerSec < 3.2 && c.meanLeap < 4 ? "trail" : "burst");
export const autoRing = (c: MotifCharacter): "round" | "corners" => (c.energy >= 0.25 ? "corners" : "round");
export function startSpeedFor(beam: "auto" | "steady" | "accelerate" | undefined, c: MotifCharacter): number {
  if (beam === "steady") return 1;
  const e = beam === "accelerate" ? Math.max(0.75, c.energy) : c.energy;
  return lerp(1, 0.15, smoothstep(0.15, 0.8, e));
}
/** Particle presets in order of fit: lyrical → petals, fast stepwise → sparks, fast leaps → shards, the rest → embers. */
export function presetPreferences(c: MotifCharacter): MotifParticlePreset[] {
  if (autoEffect(c) === "trail") return ["petals", "embers", "sparks", "shards"];
  if (c.notesPerSec >= 6 && c.meanLeap < 2.5) return ["sparks", "shards", "embers", "petals"];
  if (c.meanLeap >= 3 && c.notesPerSec >= 4) return ["shards", "sparks", "embers", "petals"];
  return ["embers", "shards", "sparks", "petals"];
}

/**
 * Decide each kept motif's look. Motifs are taken in order of first
 * appearance; automatic presets avoid ones already in use, so motifs that
 * play near each other differ by particle shape as well as color.
 */
export function resolveMotifStyles(motifMap: MotifMap | null | undefined, effects: MotifEffects = DEFAULT_MOTIF_EFFECTS): Map<string, ResolvedMotifStyle> {
  const out = new Map<string, ResolvedMotifStyle>();
  if (!motifMap) return out;
  const kept = motifMap.motifs
    .filter((m) => m.status === "accepted")
    .sort((a, b) => (a.occurrences[0]?.startTime ?? 0) - (b.occurrences[0]?.startTime ?? 0));
  const used = new Set(kept.map((m) => effects.styles[m.id]?.preset).filter((p): p is MotifParticlePreset => !!p));
  kept.forEach((motif, i) => {
    const style = effects.styles[motif.id] ?? {};
    const character = motifCharacter(motif);
    let preset = style.preset;
    if (!preset) {
      const prefs = presetPreferences(character);
      preset = prefs.find((p) => !used.has(p)) ?? prefs[0];
      used.add(preset);
    }
    const colorId = style.color ?? MOTIF_COLOR_IDS[i % MOTIF_COLOR_IDS.length];
    out.set(motif.id, {
      motifId: motif.id,
      keyId: motif.id,
      name: motif.name,
      preset,
      colorId,
      color: MOTIF_COLORS[colorId],
      effect: !style.effect || style.effect === "auto" ? autoEffect(character) : style.effect,
      ring: !style.ring || style.ring === "auto" ? autoRing(character) : style.ring,
      startSpeed: startSpeedFor(style.beam, character),
      character,
      reach: effects.reach,
      fadeOverGlows: effects.fadeOverGlows,
      meetOnDoublings: effects.meetOnDoublings,
      intensity: 1,
    });
  });
  return out;
}

/* ------------------------------------------------------------------ */
/* Index                                                                */
/* ------------------------------------------------------------------ */

export interface RingEntry {
  motifId: string;
  occurrenceId: string;
  partId: string;
  /** `${motifId}:${statementId}`: doublings share one */
  statement: string;
  startTime: number;
  endTime: number;
  onsets: number[];
  /** where each note's segment ends: the next onset, and the end of the last note */
  bounds: number[];
  segments: RingSegment[];
  /** polygon corners as ring fractions, one per note boundary (length = notes + 1, last = 1) */
  corners: number[];
  similarity: number;
  /** the closest match of its statement; doubling parts get a lighter effect */
  lead: boolean;
  /** parts playing this statement */
  doublings: number;
  /** 1, or less when the same motif started within the last 3 s */
  repeat: number;
  /** the motif's first statement in the score */
  firstTime: boolean;
  style: ResolvedMotifStyle;
  /** effect clips (ADR 0036): the clip's span and edge fades; the ring and its particles show only inside it */
  envelope?: ClipEnvelope;
}

/** A clip's span in score seconds and its edge fades (0 = hard cut). */
export interface ClipEnvelope {
  start: number;
  end: number;
  fadeIn: number;
  fadeOut: number;
  /**
   * Later clips that take this part over (ADR 0036). This clip shows
   * 1 − their edge envelope, so it cross-fades into a later clip over that
   * clip's fade-in, and back out of it over its fade-out.
   */
  yieldTo?: ClipEdge[];
}

/** A clip's span and edge fades, without hand-offs. */
export type ClipEdge = Omit<ClipEnvelope, "yieldTo">;

/** 0–1 from a span and its edge fades alone. */
export function edgeAt(edge: ClipEdge, time: number, reducedMotion = false): number {
  if (time < edge.start || time >= edge.end) return 0;
  if (reducedMotion) return 1;
  const fin = edge.fadeIn > 0 ? (time - edge.start) / edge.fadeIn : 1;
  const fout = edge.fadeOut > 0 ? (edge.end - time) / edge.fadeOut : 1;
  return clamp(Math.min(fin, fout), 0, 1);
}

/**
 * 0–1: how much of the effect shows at `time` under a clip's envelope; always
 * 1 without one. Its own edges, times what the later clips it yields to leave
 * over. Reduced motion cuts instead of fading, hand-offs included.
 */
export function envelopeAt(envelope: ClipEnvelope | undefined, time: number, reducedMotion = false): number {
  if (!envelope) return 1;
  let v = edgeAt(envelope, time, reducedMotion);
  if (v > 0 && envelope.yieldTo) for (const later of envelope.yieldTo) v *= 1 - edgeAt(later, time, reducedMotion);
  return v;
}

export interface MotifRingIndex {
  parts: Map<string, RingEntry[]>;
  /** longest occurrence per part, bounds the backwards scan for overlaps */
  longest: Map<string, number>;
  /** every entry, sorted by start */
  entries: RingEntry[];
  /** statement key → its entries */
  statements: Map<string, RingEntry[]>;
  styles: Map<string, ResolvedMotifStyle>;
  effects: MotifEffects;
}

export function emptyMotifRingIndex(): MotifRingIndex {
  return { parts: new Map(), longest: new Map(), entries: [], statements: new Map(), styles: new Map(), effects: DEFAULT_MOTIF_EFFECTS };
}

/** Pre-compute every ring the stage can show: occurrences of kept motifs, minus rejected ones. */
export function buildMotifRingIndex(
  infoMap: InfoMap,
  motifMap: MotifMap | null | undefined,
  effects: MotifEffects = DEFAULT_MOTIF_EFFECTS,
): MotifRingIndex {
  const index = emptyMotifRingIndex();
  index.effects = effects;
  if (!motifMap) return index;
  index.styles = resolveMotifStyles(motifMap, effects);
  const instruments = new Map(infoMap.instruments.map((i) => [i.id, i]));
  for (const { motif, occurrence } of activeOccurrences(motifMap)) {
    const inst = instruments.get(occurrence.partId);
    const style = index.styles.get(motif.id);
    if (!inst || !style) continue;
    const notes = occurrence.noteIndices.map((i) => inst.notes[i]).filter((n) => n !== undefined);
    if (notes.length < 2) continue;
    const onsets = notes.map((n) => n.time);
    const last = notes[notes.length - 1];
    const endTime = Math.max(occurrence.endTime, last.time + last.duration);
    const bounds = onsets.map((t, i) => (i < onsets.length - 1 ? onsets[i + 1] : endTime));
    const segments = rhythmSegments(bounds.map((b, i) => b - onsets[i]));
    const entry: RingEntry = {
      motifId: motif.id,
      occurrenceId: occurrence.id,
      partId: inst.id,
      statement: `${motif.id}:${occurrence.statementId}`,
      startTime: onsets[0],
      endTime,
      onsets,
      bounds,
      segments,
      corners: cornersOf(segments),
      similarity: occurrence.similarity,
      lead: true,
      doublings: 1,
      repeat: 1,
      firstTime: false,
      style,
    };
    addRingEntry(index, entry);
  }
  return finishRingIndex(index);
}

/** Add one ring to the index (sorted and grouped later by finishRingIndex). */
export function addRingEntry(index: MotifRingIndex, entry: RingEntry): void {
  const list = index.parts.get(entry.partId) ?? [];
  list.push(entry);
  index.parts.set(entry.partId, list);
  index.longest.set(entry.partId, Math.max(index.longest.get(entry.partId) ?? 0, entry.endTime - entry.startTime));
  index.entries.push(entry);
  const group = index.statements.get(entry.statement) ?? [];
  group.push(entry);
  index.statements.set(entry.statement, group);
}

/**
 * Sort the index, mark each statement's lead and doublings, and soften
 * repeats: the same source (motif or clip) again within 3 s hits softer.
 */
export function finishRingIndex(index: MotifRingIndex): MotifRingIndex {
  for (const list of index.parts.values()) list.sort((a, b) => a.startTime - b.startTime);
  index.entries.sort((a, b) => a.startTime - b.startTime);
  for (const group of index.statements.values()) {
    group.sort((a, b) => b.similarity - a.similarity || a.partId.localeCompare(b.partId));
    group.forEach((e, i) => {
      e.lead = i === 0;
      e.doublings = group.length;
    });
  }
  // the same motif again within 3 s hits softer, so a figure played over and over doesn't become a blizzard
  const byMotif = new Map<string, Array<{ start: number; group: RingEntry[] }>>();
  for (const group of index.statements.values()) {
    const list = byMotif.get(group[0].motifId) ?? [];
    list.push({ start: Math.min(...group.map((e) => e.startTime)), group });
    byMotif.set(group[0].motifId, list);
  }
  for (const list of byMotif.values()) {
    list.sort((a, b) => a.start - b.start);
    list.forEach((s, i) => {
      let k = 0;
      for (let j = i - 1; j >= 0 && list[j].start > s.start - 3; j--) k++;
      for (const e of s.group) {
        e.repeat = Math.max(0.4, Math.pow(0.72, k));
        e.firstTime = i === 0;
      }
    });
  }
  return index;
}

/**
 * Lay out one arc per note around the ring, each as long as its share of the
 * rhythm (with a floor so a grace-length note still shows), separated by
 * small gaps. Segments plus gaps cover the whole ring.
 */
export function rhythmSegments(weights: number[]): RingSegment[] {
  const n = weights.length;
  if (n === 0) return [];
  const safe = weights.map((w) => (Number.isFinite(w) && w > 0 ? w : 0));
  const total = safe.reduce((a, b) => a + b, 0);
  const floor = MIN_EQUAL_SHARE / n;
  let shares = safe.map((w) => (total > 0 ? Math.max(w / total, floor) : 1 / n));
  const sum = shares.reduce((a, b) => a + b, 0);
  shares = shares.map((s) => s / sum);
  const gap = n > 1 ? Math.min(SEGMENT_GAP, 0.25 / n) : 0;
  const available = 1 - gap * n;
  const out: RingSegment[] = [];
  let cursor = 0;
  for (const share of shares) {
    const from = cursor + gap / 2;
    const to = from + share * available;
    out.push({ from, to });
    cursor = to + gap / 2;
  }
  return out;
}

/** Polygon corners: one at each note boundary (the middle of the gap between segments), 0 and 1 at the top. */
export function cornersOf(segments: RingSegment[]): number[] {
  const out = [0];
  for (let i = 1; i < segments.length; i++) out.push((segments[i - 1].to + segments[i].from) / 2);
  out.push(1);
  return out;
}

/* ------------------------------------------------------------------ */
/* Geometry                                                             */
/* ------------------------------------------------------------------ */

export interface RingShape {
  shape: "round" | "corners";
  segments: RingSegment[];
  corners: number[];
}

/** The points of segment i on the unit ring: an arc's two ends, or a polygon edge with extra bends when long. */
export function edgePoints(ring: RingShape, i: number): Array<[number, number]> {
  const f0 = ring.corners[i];
  const f1 = ring.corners[i + 1];
  const pieces = Math.max(1, Math.ceil((f1 - f0) / MAX_EDGE_SPAN));
  const pts: Array<[number, number]> = [];
  for (let j = 0; j <= pieces; j++) {
    const a = -Math.PI / 2 + (f0 + ((f1 - f0) * j) / pieces) * Math.PI * 2;
    pts.push([Math.cos(a), Math.sin(a)]);
  }
  return pts;
}

/** Point on the unit ring: segment i, distance s (0–1) along it. */
export function unitPoint(ring: RingShape, i: number, s: number): [number, number] {
  if (ring.shape === "round") {
    const g = ring.segments[i];
    const a = -Math.PI / 2 + (g.from + (g.to - g.from) * clamp(s, 0, 1)) * Math.PI * 2;
    return [Math.cos(a), Math.sin(a)];
  }
  const pts = edgePoints(ring, i);
  const pieces = pts.length - 1;
  const x = clamp(s, 0, 1) * pieces;
  const j = Math.min(pieces - 1, Math.floor(x));
  const f = x - j;
  return [lerp(pts[j][0], pts[j + 1][0], f), lerp(pts[j][1], pts[j + 1][1], f)];
}

/* ------------------------------------------------------------------ */
/* Evaluation at a time                                                 */
/* ------------------------------------------------------------------ */

/** Distance along segment i (0–1) at `time`: constant acceleration from the start speed, landing on the next note. */
export function segmentProgress(entry: RingEntry, i: number, time: number, reducedMotion = false): number {
  const a = entry.onsets[i];
  const b = entry.bounds[i];
  if (time >= b) return 1;
  if (time < a) return 0;
  if (reducedMotion) return 1;
  const u = (time - a) / (b - a);
  const k = entry.style.startSpeed;
  return k * u + (1 - k) * u * u;
}

/** Index of the last note boundary already passed, or -1. */
export function lastBoundary(entry: RingEntry, time: number): number {
  let i = -1;
  for (let j = 0; j < entry.bounds.length; j++) {
    if (entry.bounds[j] <= time) i = j;
    else break;
  }
  return i;
}

/** How big the hit at boundary i is (0–1.5): short notes, doublings and quick repeats hit softer. */
export function impactSize(entry: RingEntry, i: number): number {
  const note = entry.bounds[i] - entry.onsets[i];
  const final = i === entry.bounds.length - 1;
  return Math.min(1, note / FULL_IMPACT_NOTE) * entry.repeat * (entry.lead ? 1 : 0.6) * (final ? 1.5 : 1);
}

/** Spring for the impact pulse: snaps out, swings back past rest, settles. */
export function spring(age: number): number {
  if (age < 0) return 0;
  return age < 0.04 ? age / 0.04 : Math.exp(-(age - 0.04) * 9) * Math.cos((age - 0.04) * 22);
}

export interface MotifRing extends RingShape {
  partId: string;
  motifId: string;
  occurrenceId: string;
  /** hex */
  color: string;
  /** 0–1, from the motif's character */
  energy: number;
  /** how far each segment is filled (0–1) */
  fill: number[];
  /** notes reached so far (their markers light up) */
  reached: number;
  /** the beam on the note in progress; trail = earlier positions along the same segment, newest first */
  head: { segment: number; s: number; speed: number; trail: number[] } | null;
  /** 1 + the impact pulse */
  scale: number;
  /** the hit in progress at a corner */
  impact: { segment: number; phase: number; size: number; final: boolean } | null;
  /** afterimages of the whole shape expanding from strong hits */
  ghosts: Array<{ scale: number; alpha: number }>;
  /** 0–1, fades in at the first note and out after the last */
  opacity: number;
}

const TRAIL_SAMPLES = 8;
const TRAIL_STEP = 0.016;

/** The rings to draw at `time` (score seconds), at most one per part. */
export function motifRingsAt(index: MotifRingIndex, time: number, options: { reducedMotion?: boolean } = {}): MotifRing[] {
  const reduced = options.reducedMotion ?? false;
  const out: MotifRing[] = [];
  for (const [partId, entries] of index.parts) {
    for (const entry of pickEntries(entries, time, (index.longest.get(partId) ?? 0) + RING_FADE_OUT)) {
      const opacity = ringOpacity(entry, time, reduced);
      if (opacity <= 0) continue;
      const { style } = entry;
      const n = entry.segments.length;
      const fill = entry.segments.map((_, i) => segmentProgress(entry, i, time, reduced));
      let reached = 0;
      while (reached < n && entry.onsets[reached] <= time) reached++;

      let head: MotifRing["head"] = null;
      let scale = 1;
      let impact: MotifRing["impact"] = null;
      const ghosts: MotifRing["ghosts"] = [];
      if (!reduced) {
        const current = fill.findIndex((f, i) => entry.onsets[i] <= time && f < 1);
        if (current >= 0) {
          const a = entry.onsets[current];
          const b = entry.bounds[current];
          const k = style.startSpeed;
          const trail: number[] = [];
          for (let j = 1; j < TRAIL_SAMPLES; j++) {
            const tt = time - j * TRAIL_STEP;
            if (tt < a) break;
            trail.push(segmentProgress(entry, current, tt));
          }
          head = { segment: current, s: fill[current], speed: k + 2 * (1 - k) * ((time - a) / (b - a)), trail };
        }
        const hit = lastBoundary(entry, time);
        if (hit >= 0) {
          const age = time - entry.bounds[hit];
          const size = impactSize(entry, hit);
          if (age < PULSE_SECONDS) {
            const amp = (style.ring === "corners" ? 0.13 : 0.05) * (0.35 + style.character.energy) * size;
            scale = 1 + amp * spring(age);
          }
          if (age < IMPACT_SECONDS) impact = { segment: hit, phase: age / IMPACT_SECONDS, size, final: hit === n - 1 };
        }
        // afterimages on strong hits (energetic motifs) and on the last note; at most the two newest
        for (let i = n - 1; i >= 0 && ghosts.length < 2; i--) {
          const age = time - entry.bounds[i];
          const final = i === n - 1;
          if (age < 0 || age > GHOST_SECONDS || (!final && style.character.energy < 0.45)) continue;
          const u = age / GHOST_SECONDS;
          ghosts.push({ scale: 1 + easeOutCubic(u) * (final ? 0.8 : 0.35), alpha: (1 - u) * (final ? 0.55 : 0.3) * impactSize(entry, i) });
        }
      }
      out.push({
        partId,
        motifId: entry.motifId,
        occurrenceId: entry.occurrenceId,
        color: style.color,
        energy: style.character.energy,
        shape: style.ring,
        segments: entry.segments,
        corners: entry.corners,
        fill,
        reached,
        head,
        scale,
        impact,
        ghosts,
        opacity,
      });
    }
  }
  return out;
}

/**
 * The occurrences a part shows at `time`: one that is playing beats one that
 * is fading out; among equals the closer match wins. Kept motifs show one
 * ring per part. Effect clips pick one per clip, so a part handed from one
 * clip to the next shows both rings while they cross-fade (their envelopes
 * hide the earlier one everywhere else); the earlier, yielding clip first,
 * so the later one draws on top.
 */
function pickEntries(entries: RingEntry[], time: number, lookBack: number): RingEntry[] {
  let lo = 0;
  let hi = entries.length - 1;
  let last = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (entries[mid].startTime <= time) {
      last = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  const best = new Map<string, { entry: RingEntry; playing: boolean }>();
  for (let i = last; i >= 0 && entries[i].startTime >= time - lookBack; i--) {
    const e = entries[i];
    if (time >= e.endTime + RING_FADE_OUT) continue;
    const playing = time < e.endTime;
    const key = e.envelope ? e.motifId : "";
    const b = best.get(key);
    if (!b || (playing && !b.playing) || (playing === b.playing && e.similarity > b.entry.similarity)) best.set(key, { entry: e, playing });
  }
  const out = [...best.values()].map((b) => b.entry);
  if (out.length > 1) out.sort((a, b) => (b.envelope?.yieldTo?.length ?? 0) - (a.envelope?.yieldTo?.length ?? 0));
  return out;
}

function ringOpacity(entry: RingEntry, time: number, reduced: boolean): number {
  return baseOpacity(entry, time, reduced) * envelopeAt(entry.envelope, time, reduced);
}

function baseOpacity(entry: RingEntry, time: number, reduced: boolean): number {
  if (time < entry.startTime) return 0;
  if (reduced) return time < entry.endTime ? 1 : 0;
  if (time >= entry.endTime) return Math.max(0, 1 - (time - entry.endTime) / RING_FADE_OUT);
  return Math.min(1, (time - entry.startTime) / RING_FADE_IN);
}

/* ------------------------------------------------------------------ */
/* Motif key                                                            */
/* ------------------------------------------------------------------ */

export interface MotifKeyItem {
  motifId: string;
  name: string;
  /** hex */
  color: string;
  preset: MotifParticlePreset;
  /** playing now */
  active: boolean;
  /** statements started so far */
  count: number;
  /** a pitch trail row (ADR 0038): the glyph is an arrow from low to high notes, for a trail drifting at this angle (degrees) */
  trailAngle?: number;
  /** a doubling bands row (ADR 0041): the glyph is a band of this kind */
  bandKind?: "unison" | "octave" | "parallel";
}

/**
 * The motif key beside the stage: every kept motif (or effect clip, with a
 * row for each part override that changes the color or particles), whether
 * it's playing, and how many times it has started.
 */
export function motifKeyAt(index: MotifRingIndex, time: number): MotifKeyItem[] {
  const rows = new Map<string, { style: ResolvedMotifStyle; statements: Set<string>; active: boolean }>();
  for (const style of index.styles.values()) if (!rows.has(style.keyId)) rows.set(style.keyId, { style, statements: new Set(), active: false });
  const used = new Set<string>();
  for (const e of index.entries) {
    const row = rows.get(e.style.keyId);
    if (!row) continue;
    used.add(e.style.keyId);
    if (e.startTime <= time && envelopeAt(e.envelope, e.startTime) > 0) row.statements.add(e.statement);
    if (e.startTime <= time && time < e.endTime && envelopeAt(e.envelope, time, true) > 0) row.active = true;
  }
  const items: MotifKeyItem[] = [];
  for (const [keyId, row] of rows) {
    if (!used.has(keyId)) continue;
    items.push({ motifId: keyId, name: row.style.name, color: row.style.color, preset: row.style.preset, active: row.active, count: row.statements.size });
  }
  return items;
}
