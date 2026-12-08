import type { InfoMap } from "@/shared/info-map";
import type { DisplaySettings } from "@/shared/project-file";
import { SECTION_ORDER, type Section } from "@/shared/sections";
import {
  beatsPerBar,
  clipSpan,
  scorePosAt,
  isPitchTrail,
  isRhythmLine,
  isSpotlight,
  isDoublingBands,
  type EffectClip,
  type PitchTrailClip,
  type RhythmAccent,
  type TrailOffset,
} from "@/shared/effect-clips";
import { envelopeAt, type ClipEdge, type ClipEnvelope, type MotifKeyItem } from "./motif-rings";
import { partLine } from "./effect-clips";
import type { MotifParticle } from "./motif-particles";
import { findDoublings, type DoublingRelation } from "./doublings";
import type { BandLayer } from "./doubling-bands";

/**
 * Spotlight, rhythm line and pitch trail clips (ADR 0038). Built once from the
 * clips (`buildEffectLayers`), then sampled per frame by pure functions of the
 * score time, so Preview and the MP4 export draw the same frame.
 *
 * None of them touches a glow: the spotlight darkens the background under the
 * glows, the rhythm line and trails are particles of their own.
 *
 * Where clips of one type overlap, the later clip in the list wins and the
 * earlier one cross-fades into it (per part for trails, stage-wide for the
 * spotlight and rhythm line). Clips of different types layer.
 */

/* ------------------------------------------------------------------ */
/* Building                                                             */
/* ------------------------------------------------------------------ */

export interface SpotlightLayer {
  clipId: string;
  envelope: ClipEnvelope;
  darkness: number;
  feather: number;
  parts: string[];
}

export interface RhythmPart {
  partId: string;
  section: Section;
  /** note starts, score seconds, ascending */
  onsets: number[];
  /** beat strength of each onset: 1 downbeat, 0.72 mid-bar, 0.55 other beats, 0.38 between beats */
  strengths: number[];
}

export interface RhythmLayer {
  clipId: string;
  envelope: ClipEnvelope;
  accent: RhythmAccent;
  hideResting: boolean;
}

export interface TrailNote {
  time: number;
  end: number;
  pitch: number;
}

export interface TrailLayer {
  clipId: string;
  name: string;
  partId: string;
  envelope: ClipEnvelope;
  angle: number;
  head: PitchTrailClip["head"];
  /** dragged head, stage units relative to the glow; wins over `head` */
  offset?: TrailOffset;
  length: number;
  /** MIDI range the trail spreads across */
  low: number;
  high: number;
  notes: TrailNote[];
}

export interface EffectLayers {
  spotlights: SpotlightLayer[];
  rhythm: RhythmLayer[];
  /** every visible part, in score order, for the rhythm line */
  rhythmParts: RhythmPart[];
  /** sections present among `rhythmParts`, in seating order */
  rhythmSections: Section[];
  trails: TrailLayer[];
  /** doubling bands (ADR 0041), one per clip */
  bands: BandLayer[];
}

export const EMPTY_EFFECT_LAYERS: EffectLayers = { spotlights: [], rhythm: [], rhythmParts: [], rhythmSections: [], trails: [], bands: [] };

/** C2–C7, the fixed pitch range shared by every part. */
export const FIXED_PITCH_RANGE = { low: 36, high: 96 } as const;

/** Beat strength at a beat offset from the downbeat (in beats, snapped to halves). */
export function beatStrength(offset: number, beats: number): number {
  const o = Math.round(offset * 2) / 2;
  if (Math.abs(o) < 1e-6 || Math.abs(o - beats) < 1e-6) return 1;
  if (beats % 2 === 0 && beats > 2 && Math.abs(o - beats / 2) < 1e-6) return 0.72;
  if (Math.abs(o - Math.round(o)) < 1e-6) return 0.55;
  return 0.38;
}

/**
 * For clips listed in order, the later overlapping edges each one yields to,
 * per key (a part id, or one key for stage-wide effects).
 */
export function stackEdges(items: Array<{ edge: ClipEdge; keys: string[] }>): Array<Map<string, ClipEdge[]>> {
  const out = items.map(() => new Map<string, ClipEdge[]>());
  for (let i = 0; i < items.length; i++) {
    const a = items[i];
    for (let j = i + 1; j < items.length; j++) {
      const b = items[j];
      if (!(b.edge.start < a.edge.end && b.edge.end > a.edge.start)) continue;
      for (const key of a.keys) {
        if (!b.keys.includes(key)) continue;
        const list = out[i].get(key) ?? [];
        list.push(b.edge);
        out[i].set(key, list);
      }
    }
  }
  return out;
}

const withYield = (edge: ClipEdge, yieldTo: ClipEdge[] | undefined): ClipEnvelope => (yieldTo && yieldTo.length > 0 ? { ...edge, yieldTo } : edge);

/** Everything the stage needs to draw the spotlight, rhythm line and pitch trail clips. */
export function buildEffectLayers(infoMap: InfoMap, display: Pick<DisplaySettings, "motifMode" | "effectClips" | "visibleParts" | "sections" | "hiddenEffects"> & Partial<Pick<DisplaySettings, "positions">>): EffectLayers {
  // clips of a hidden type (ADR 0040) are dropped before stacking, so they don't make others yield
  const hiddenTypes = display.hiddenEffects ?? [];
  const clips = display.motifMode === "clips" ? (display.effectClips ?? []).filter((c) => !hiddenTypes.includes(c.effect)) : [];
  if (clips.length === 0) return EMPTY_EFFECT_LAYERS;
  const live = (c: EffectClip) => {
    const span = clipSpan(infoMap, c);
    return c.enabled && span.end > span.start ? span : null;
  };
  const edgeOf = (c: EffectClip, span: { start: number; end: number }): ClipEdge => ({ start: span.start, end: span.end, fadeIn: c.fadeIn, fadeOut: c.fadeOut });
  const instruments = new Map(infoMap.instruments.map((i) => [i.id, i]));

  // spotlight: one stage-wide stack
  const spots = clips.filter(isSpotlight).flatMap((c) => {
    const span = live(c);
    return span && c.parts.length > 0 ? [{ c, edge: edgeOf(c, span) }] : [];
  });
  const spotYields = stackEdges(spots.map((s) => ({ edge: s.edge, keys: ["stage"] })));
  const spotlights = spots.map((s, i) => ({
    clipId: s.c.id,
    envelope: withYield(s.edge, spotYields[i].get("stage")),
    darkness: s.c.darkness,
    feather: s.c.feather,
    parts: s.c.parts,
  }));

  // rhythm line: one stage-wide stack; every visible part feeds it
  const lines = clips.filter(isRhythmLine).flatMap((c) => {
    const span = live(c);
    return span ? [{ c, edge: edgeOf(c, span) }] : [];
  });
  const lineYields = stackEdges(lines.map((l) => ({ edge: l.edge, keys: ["stage"] })));
  const rhythm = lines.map((l, i) => ({ clipId: l.c.id, envelope: withYield(l.edge, lineYields[i].get("stage")), accent: l.c.accent, hideResting: l.c.hideResting }));
  let rhythmParts: RhythmPart[] = [];
  let rhythmSections: Section[] = [];
  if (rhythm.length > 0) {
    const visible = new Set(display.visibleParts);
    const beats = beatsPerBar(infoMap);
    rhythmParts = infoMap.instruments
      .filter((inst) => visible.has(inst.id))
      .map((inst) => {
        const onsets = [...new Set(inst.notes.filter((n) => n.duration > 0).map((n) => Math.round(n.time * 1000) / 1000))].sort((a, b) => a - b);
        const strengths = onsets.map((t) => beatStrength(scorePosAt(infoMap, t, 0).beat - 1, beats));
        return { partId: inst.id, section: display.sections[inst.id] ?? inst.section, onsets, strengths };
      });
    const present = new Set(rhythmParts.map((p) => p.section));
    rhythmSections = SECTION_ORDER.filter((s) => present.has(s));
  }

  // pitch trails: stacked per part
  const trailClips = clips.filter(isPitchTrail).flatMap((c) => {
    const span = live(c);
    return span && c.parts.length > 0 ? [{ c, edge: edgeOf(c, span) }] : [];
  });
  const trailYields = stackEdges(trailClips.map((t) => ({ edge: t.edge, keys: t.c.parts })));
  const notesOf = new Map<string, TrailNote[]>();
  const trails: TrailLayer[] = [];
  trailClips.forEach(({ c, edge }, i) => {
    for (const partId of c.parts) {
      const inst = instruments.get(partId);
      if (!inst) continue;
      let notes = notesOf.get(partId);
      if (!notes) {
        notes = partLine(inst)
          .filter((p) => !inst.notes[p.index].unpitched)
          .map((p) => ({ time: p.time, end: p.time + p.duration, pitch: p.pitch }));
        notesOf.set(partId, notes);
      }
      if (notes.length === 0) continue;
      let low: number = FIXED_PITCH_RANGE.low;
      let high: number = FIXED_PITCH_RANGE.high;
      if (c.range === "part") {
        low = Math.min(...notes.map((n) => n.pitch));
        high = Math.max(...notes.map((n) => n.pitch));
        if (high - low < 12) {
          const mid = (low + high) / 2;
          low = mid - 6;
          high = mid + 6;
        }
      }
      trails.push({
        clipId: c.id,
        name: c.name,
        partId,
        envelope: withYield(edge, trailYields[i].get(partId)),
        angle: c.angle,
        head: c.head,
        offset: c.heads[partId],
        length: c.length,
        low,
        high,
        notes,
      });
    }
  });

  // doubling bands: found per clip among its parts (all visible parts when it lists none), stacked per part
  const visibleSet = new Set(display.visibleParts);
  const bandClips = clips.filter(isDoublingBands).flatMap((c) => {
    const span = live(c);
    if (!span) return [];
    const parts = (c.parts.length > 0 ? c.parts : display.visibleParts).filter((p) => visibleSet.has(p) && instruments.has(p));
    return parts.length >= 2 ? [{ c, edge: edgeOf(c, span), span, parts }] : [];
  });
  const bandYields = stackEdges(bandClips.map((b) => ({ edge: b.edge, keys: b.parts })));
  const bands: BandLayer[] = bandClips.flatMap(({ c, edge, span, parts }, i) => {
    const slices = findDoublings(infoMap, { parts, start: span.start, end: span.end, match: c.match, minNotes: c.minNotes, positions: display.positions });
    if (slices.length === 0) return [];
    const envelopes: Record<string, ClipEnvelope> = {};
    for (const p of parts) envelopes[p] = withYield(edge, bandYields[i].get(p));
    const found = new Set(slices.flatMap((s) => s.edges.map((e) => e.relation)));
    const relations = (["unison", "octave", "parallel"] as DoublingRelation[]).filter((r) => found.has(r));
    return [{ clipId: c.id, name: c.name, envelopes, pulses: c.pulses, slices, relations }];
  });

  return { spotlights, rhythm, rhythmParts, rhythmSections, trails, bands };
}

/* ------------------------------------------------------------------ */
/* Per frame                                                            */
/* ------------------------------------------------------------------ */

export interface EffectStage {
  /** stage width ÷ height */
  aspect: number;
  /** normalized seat of a visible part, or undefined when hidden */
  position: (partId: string) => { x: number; y: number } | undefined;
  /** a part's glow color */
  color: (partId: string) => string;
  /** a section's color */
  sectionColor: (section: Section) => string;
}

export interface SpotlightFrame {
  /** 0–0.9: how dark the background gets for this clip right now */
  alpha: number;
  /** soft openings, normalized centers, radius as a share of the stage width */
  holes: Array<{ x: number; y: number; r: number }>;
}

/** The spotlight layers to darken the background with at `t`. */
export function spotlightAt(layers: EffectLayers, t: number, reducedMotion: boolean, stage: Pick<EffectStage, "position">): SpotlightFrame[] {
  const out: SpotlightFrame[] = [];
  for (const s of layers.spotlights) {
    const env = envelopeAt(s.envelope, t, reducedMotion);
    if (env <= 0.001) continue;
    const holes: SpotlightFrame["holes"] = [];
    for (const id of s.parts) {
      const p = stage.position(id);
      if (p) holes.push({ x: p.x, y: p.y, r: s.feather });
    }
    out.push({ alpha: Math.min(0.9, s.darkness * env), holes });
  }
  return out;
}

/** The rhythm line: how many points, and where it sits. */
export const RHYTHM_LINE = { points: 76, x0: 0.06, x1: 0.94, y: 0.955, spread: 0.045, window: 0.6 } as const;

function lastAtOrBefore(sorted: number[], t: number): number {
  let lo = 0;
  let hi = sorted.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] <= t + 1e-9) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

/**
 * The rhythm line at `t`: points cycle through the sections present; a part's
 * note start lights its own section's points under its seat. Beat strength
 * widens the flash; it never makes it brighter, so it can't read as loudness.
 * `conductorFade` (0–1) is how much the line replaces the conductor point.
 */
export function rhythmLineAt(layers: EffectLayers, t: number, reducedMotion: boolean, stage: EffectStage): { particles: MotifParticle[]; conductorFade: number } {
  const particles: MotifParticle[] = [];
  let conductorFade = 0;
  if (layers.rhythm.length === 0 || layers.rhythmSections.length === 0) return { particles, conductorFade };
  const { points, x0, x1, y, spread, window } = RHYTHM_LINE;
  const sections = layers.rhythmSections;

  // the latest note start of every visible part, if recent
  const hits: Array<{ section: Section; x: number; strength: number; decay: number }> = [];
  for (const part of layers.rhythmParts) {
    const pos = stage.position(part.partId);
    if (!pos) continue;
    const i = lastAtOrBefore(part.onsets, t);
    if (i < 0) continue;
    const since = t - part.onsets[i];
    if (since > window) continue;
    const decay = reducedMotion ? (since < 0.18 ? 1 : 0) : Math.exp(-since * 9);
    if (decay > 0.01) hits.push({ section: part.section, x: pos.x, strength: part.strengths[i], decay });
  }

  for (const layer of layers.rhythm) {
    const env = envelopeAt(layer.envelope, t, reducedMotion);
    if (env <= 0.001) continue;
    conductorFade = Math.min(1, conductorFade + env);
    for (let k = 0; k < points; k++) {
      const section = sections[k % sections.length];
      const u = x0 + (k / (points - 1)) * (x1 - x0);
      let a = 0;
      for (const hit of hits) {
        if (hit.section !== section) continue;
        const strength = layer.accent === "even" ? 0.8 : hit.strength;
        const d = (u - hit.x) / (spread * (0.55 + 0.9 * strength));
        a = Math.max(a, hit.decay * Math.exp(-d * d));
      }
      const lit = reducedMotion ? a : Math.min(1, a * 1.4);
      if (layer.hideResting && lit < 0.02) continue;
      const color = stage.sectionColor(section);
      if (!reducedMotion && lit > 0.03) {
        particles.push({ shape: "dot", x: u, y, size: 0.034, rotation: 0, alpha: 0.16 * lit * env, color });
      }
      const rest = layer.hideResting ? 0 : 0.32;
      particles.push({ shape: "dot", x: u, y, size: 0.0048 + 0.006 * lit, rotation: 0, alpha: (rest + (1 - rest) * lit) * env, color });
      if (lit > 0.05) particles.push({ shape: "dot", x: u, y, size: 0.0022 + 0.003 * lit, rotation: 0, alpha: 0.8 * lit * env, color: "#ffffff" });
    }
  }
  return { particles, conductorFade };
}

/** Particles per frame across every pitch trail (the 64-part budget). */
export const TRAIL_PARTICLE_CAP = 900;
/** samples per second along a trail */
const TRAIL_RATE = 16;
/** stage widths per second the trail drifts */
const TRAIL_SPEED = 0.09;
/** stage widths between the lowest and highest note */
const TRAIL_SPAN = 0.13;
/** seconds a new note glides from the previous one */
const GLIDE = 0.14;

const rad = (deg: number) => (deg * Math.PI) / 180;

/** Where a part's trail starts, normalized: its dragged head, or the clip's distance and direction from the glow. */
export function trailHead(layer: Pick<TrailLayer, "head" | "offset">, seat: { x: number; y: number }, aspect: number): { x: number; y: number } {
  if (layer.offset) return { x: seat.x + layer.offset.dx, y: seat.y + layer.offset.dy };
  const a = rad(layer.head.direction);
  return { x: seat.x + Math.cos(a) * layer.head.distance, y: seat.y - Math.sin(a) * layer.head.distance * aspect };
}

function noteAt(notes: TrailNote[], s: number): number {
  let lo = 0;
  let hi = notes.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (notes[mid].time <= s + 1e-9) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found >= 0 && s < notes[found].end ? found : -1;
}

/** The pitch heard at `s` (MIDI, gliding into each new note), or null in a rest. */
export function trailPitchAt(notes: TrailNote[], s: number, snap = false): number | null {
  const i = noteAt(notes, s);
  if (i < 0) return null;
  const cur = notes[i];
  const prev = notes[i - 1];
  if (snap || !prev || cur.time - prev.end > 0.1) return cur.pitch;
  const u = Math.min(1, (s - cur.time) / GLIDE);
  return prev.pitch + (cur.pitch - prev.pitch) * (1 - Math.pow(1 - u, 3));
}

function jitter(a: number, b: number): number {
  const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return v - Math.floor(v) - 0.5;
}

/**
 * Pitch trails at `t`: particles leave the head at a distance set by the note
 * (higher notes toward the side 90° counterclockwise of the drift) and drift
 * along `angle`, drawing the last `length` seconds of the line.
 */
export function pitchTrailsAt(layers: EffectLayers, t: number, reducedMotion: boolean, stage: EffectStage): MotifParticle[] {
  const out: MotifParticle[] = [];
  const active = layers.trails.filter((l) => envelopeAt(l.envelope, t, reducedMotion) > 0.001 && stage.position(l.partId));
  if (active.length === 0) return out;
  const budget = Math.max(8, Math.floor(TRAIL_PARTICLE_CAP / active.length / 2));
  active.forEach((layer, li) => {
    const seat = stage.position(layer.partId)!;
    const env = envelopeAt(layer.envelope, t, reducedMotion);
    const color = stage.color(layer.partId);
    const head = trailHead(layer, seat, stage.aspect);
    const a = rad(layer.angle);
    const dir = { x: Math.cos(a), y: -Math.sin(a) * stage.aspect };
    const perp = { x: -Math.sin(a), y: -Math.cos(a) * stage.aspect };
    const norm = (m: number) => Math.max(0, Math.min(1, (m - layer.low) / (layer.high - layer.low)));
    const place = (m: number, age: number, j: number) => {
      const off = (norm(m) - 0.5) * TRAIL_SPAN;
      const along = age * TRAIL_SPEED + j;
      return { x: head.x + dir.x * along + perp.x * off, y: head.y + dir.y * along + perp.y * off };
    };

    if (reducedMotion) {
      const m = trailPitchAt(layer.notes, t, true);
      if (m === null) return;
      const p = place(m, 0, 0);
      out.push({ shape: "dot", x: p.x, y: p.y, size: 0.009, rotation: 0, alpha: 0.9 * env, color });
      out.push({ shape: "dot", x: p.x, y: p.y, size: 0.004, rotation: 0, alpha: 0.85 * env, color: "#ffffff" });
      return;
    }

    const { start, end } = layer.envelope;
    const newest = Math.floor(t * TRAIL_RATE);
    const count = Math.min(budget, Math.ceil(layer.length * TRAIL_RATE));
    for (let k = 0; k < count; k++) {
      const step = newest - k;
      const s = step / TRAIL_RATE;
      if (s < start || s >= end) continue;
      const age = t - s;
      if (age > layer.length) break;
      const m = trailPitchAt(layer.notes, s);
      if (m === null) continue;
      const life = 1 - age / layer.length;
      const p = place(m, age, jitter(step, li) * 0.004);
      out.push({ shape: "dot", x: p.x, y: p.y, size: 0.004 + 0.0045 * life, rotation: 0, alpha: 0.6 * life * env, color });
      out.push({ shape: "dot", x: p.x, y: p.y, size: 0.0018 + 0.002 * life, rotation: 0, alpha: 0.55 * life * env, color: "#ffffff" });
    }
  });
  return out.slice(0, TRAIL_PARTICLE_CAP);
}

/**
 * Stage key rows for pitch trails (one per clip): showing at `t`, or every
 * trail when `t` is null (to size the export key once).
 */
export function trailKeyItems(layers: EffectLayers, t: number | null, color: (partId: string) => string): MotifKeyItem[] {
  const rows = new Map<string, MotifKeyItem>();
  for (const l of layers.trails) {
    const on = t !== null && t >= l.envelope.start && t < l.envelope.end;
    if (t !== null && !on) continue;
    if (rows.has(l.clipId)) continue;
    rows.set(l.clipId, { motifId: `trail:${l.clipId}`, name: `${l.name} · pitch`, color: color(l.partId), preset: "sparks", active: on, count: 0, trailAngle: l.angle });
  }
  return [...rows.values()];
}
