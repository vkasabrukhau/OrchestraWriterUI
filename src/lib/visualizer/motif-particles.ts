import type { InfoMap } from "@/shared/info-map";
import type { MotifMap } from "@/shared/motifs";
import { DEFAULT_MOTIF_EFFECTS, type MotifEffects, type MotifParticlePreset, type MotifReach } from "@/shared/motif-effects";
import { buildMotifRingIndex, envelopeAt, segmentProgress, unitPoint, type MotifRingIndex, type RingEntry } from "./motif-rings";

/**
 * Motif particles (ADR 0027, "Stage display"). Where the beam lands on each
 * note, a burst flies out in the motif's color and particle preset; lyrical
 * motifs shed a trail behind the beam instead and burst only on the last
 * note. When 3 or more parts play the same statement, their last hits fly to
 * one point between them and burst there together.
 *
 * Bursts come from the motif's character (speed, leaps, rhythm), never from
 * loudness. Within a motif each burst follows the note it ends: a note
 * shorter than the motif's typical note throws quick, short-lived particles,
 * a longer one slow, lingering and slightly bigger ones over the same
 * distance, and particles dim inside other playing parts' glows, so the
 * glows keep showing the written dynamic. Every event regenerates its
 * particles from a fixed seed, so a frame depends only on the time: seeking,
 * slow motion and MP4 export are exact.
 */

/** seconds */
export const MEET_TRAVEL = 0.42;
/** trail emissions per second along the beam */
const TRAIL_RATE = 26;
/**
 * The most particles drawn in one frame. Above it, each particle's fixed
 * random key decides whether it stays, so the same particles are kept from
 * frame to frame (no flicker), and those near the cut fade instead of popping.
 */
export const PARTICLE_CAP = 700;
/** the open floor in front of the strings, where bursts lean and doublings meet */
const OPEN_SPACE = { x: 0.5, y: 0.66 };
/** how far particles fly, as a share of the stage width */
export const REACH_DISTANCE: Record<MotifReach, number> = { close: 0.05, medium: 0.13, broad: 0.27 };

const PRESETS: Record<MotifParticlePreset, { base: number; life: number; size: number }> = {
  sparks: { base: 14, life: 0.6, size: 1.3 },
  embers: { base: 10, life: 1.35, size: 2.4 },
  petals: { base: 7, life: 1.7, size: 5.2 },
  shards: { base: 9, life: 0.95, size: 4.2 },
};
/** pace limits: how much faster or slower than its motif's typical note one note's burst can be */
export const PACE_RANGE = { min: 0.625, max: 1.5 } as const;
/** longest a particle can live, with every multiplier (petals 1.7 × final 1.25 × 1.3 random × 1.6 slowest pace) */
const MAX_LIFE = 4.5;

/**
 * How fast the burst at the end of note `i` moves compared with the motif's
 * typical note: the square root of typical ÷ this note, kept in PACE_RANGE.
 * Above 1 is a quicker note than usual, below 1 a longer one.
 */
export function notePace(entry: RingEntry, i: number): number {
  const lengths = entry.bounds.map((b, j) => b - entry.onsets[j]);
  const typical = median(lengths);
  const note = lengths[i];
  if (!(typical > 0) || !(note > 0)) return 1;
  return clamp(Math.sqrt(typical / note), PACE_RANGE.min, PACE_RANGE.max);
}

/** Long notes throw slightly bigger particles (up to 1.25×); quick ones keep their size. */
export function paceSize(pace: number): number {
  return 1 + 0.25 * clamp((1 / pace - 1) / (1 / PACE_RANGE.min - 1), 0, 1);
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

type EventKind = "trail" | "hit" | "final" | "streamer" | "meet";

export interface MotifFxEvent {
  /** score seconds */
  t: number;
  kind: EventKind;
  entry: RingEntry;
  /** segment and distance along it where the event happens (ring events) */
  segment: number;
  s: number;
  strength: number;
  /** speed against the motif's typical note (notePace); 1 for streamers and meets */
  pace: number;
  seed: number;
  /** meet: the statement's entries, whose positions decide the meeting point */
  group?: RingEntry[];
}

/** Every particle event for the index, sorted by time. Built once per index; positions are resolved per frame. */
export function buildMotifEvents(index: MotifRingIndex): MotifFxEvent[] {
  const events: MotifFxEvent[] = [];
  let seed = 1;
  for (const entry of index.entries) {
    const { style } = entry;
    const meet = style.meetOnDoublings;
    const base = style.intensity * style.character.intensity * entry.repeat * (entry.lead ? 1 : 1 / Math.sqrt(entry.doublings)) * (entry.firstTime ? 1.15 : 1);
    const last = entry.onsets.length - 1;
    for (let i = 0; i <= last; i++) {
      const final = i === last;
      const pace = notePace(entry, i);
      if (style.effect === "trail" && !final) {
        const t0 = entry.onsets[i];
        const t1 = entry.bounds[i];
        const steps = Math.max(1, Math.floor((t1 - t0) * TRAIL_RATE));
        for (let k = 0; k < steps; k++) {
          const t = t0 + ((k + 0.5) / steps) * (t1 - t0);
          events.push({ t, kind: "trail", entry, segment: i, s: segmentProgress(entry, i, t), strength: base * 0.22, pace, seed: seed++ });
        }
        continue;
      }
      if (final && meet && entry.doublings >= 3) {
        events.push({ t: entry.bounds[i], kind: "streamer", entry, segment: i, s: 1, strength: 1, pace: 1, seed: seed++ });
        continue;
      }
      events.push({ t: entry.bounds[i], kind: final ? "final" : "hit", entry, segment: i, s: 1, strength: base * (final ? 2.2 : 1), pace, seed: seed++ });
    }
  }
  {
    for (const group of index.statements.values()) {
      const lead = group[0];
      if (group.length < 3 || !lead.style.meetOnDoublings) continue;
      const end = Math.max(...group.map((e) => e.endTime));
      events.push({
        t: end + MEET_TRAVEL,
        kind: "meet",
        entry: lead,
        segment: lead.segments.length - 1,
        s: 1,
        strength: lead.style.intensity * lead.style.character.intensity * lead.repeat * (1.6 + 0.35 * group.length),
        pace: 1,
        seed: seed++,
        group,
      });
    }
  }
  events.sort((a, b) => a.t - b.t);
  return events;
}

/** Everything the stage needs to draw motifs: the rings and their particle events. */
export interface MotifFx {
  index: MotifRingIndex;
  events: MotifFxEvent[];
}

export function buildMotifFx(infoMap: InfoMap, motifMap: MotifMap | null | undefined, effects: MotifEffects = DEFAULT_MOTIF_EFFECTS): MotifFx {
  const index = buildMotifRingIndex(infoMap, motifMap, effects);
  return { index, events: buildMotifEvents(index) };
}

/** One particle to draw. Positions are 0–1 of the stage width (x) and height (y); size is a share of the width. */
export interface MotifParticle {
  shape: "streak" | "dot" | "petal" | "shard";
  x: number;
  y: number;
  /** streak tail */
  x0?: number;
  y0?: number;
  size: number;
  rotation: number;
  alpha: number;
  /** hex; "#ffffff" for hot cores */
  color: string;
}

export interface ParticleStage {
  /** stage width ÷ height */
  aspect: number;
  /** normalized seat of a visible part, or undefined when the part is hidden */
  position: (partId: string) => { x: number; y: number } | undefined;
  /** ring radius of a part, as a share of the stage width */
  ringRadius: (partId: string) => number;
  /** playing glows that particles dim inside (radius as a share of the width); empty to never dim */
  glows: Array<{ partId: string; x: number; y: number; r: number }>;
}

/** Deterministic PRNG (mulberry32). */
function rng(seed: number) {
  let s = Math.imul(seed, 2654435761) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeOutCubic = (u: number) => 1 - Math.pow(1 - u, 3);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/**
 * The particles alive at `time`. Works in "width units" (x and y both in
 * stage widths) so motion is round on any aspect, then converts back.
 */
export function motifParticlesAt(index: MotifRingIndex, events: MotifFxEvent[], time: number, stage: ParticleStage): MotifParticle[] {
  // first event that can still be alive
  let lo = 0;
  let hi = events.length;
  const from = time - MAX_LIFE;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (events[mid].t < from) lo = mid + 1;
    else hi = mid;
  }
  const live: Array<{ e: MotifFxEvent; n: number }> = [];
  for (let i = lo; i < events.length && events[i].t <= time; i++) {
    const e = events[i];
    if (!stage.position(e.entry.partId)) continue;
    const n = e.kind === "streamer" ? 7 : Math.max(1, Math.round(PRESETS[e.entry.style.preset].base * e.strength));
    live.push({ e, n });
  }
  const H = 1 / stage.aspect; // stage height in width units
  const glows = stage.glows.map((g) => ({ ...g, y: g.y * H }));
  const out: MotifParticle[] = [];
  /** each drawn particle's fixed key in [0, 1), parallel to `out`, for the cap */
  const keys: number[] = [];
  let key = 0;

  const ringPoint = (entry: RingEntry, segment: number, s: number) => {
    const pos = stage.position(entry.partId)!;
    const r = stage.ringRadius(entry.partId);
    const [ux, uy] = unitPoint({ shape: entry.style.ring, segments: entry.segments, corners: entry.corners }, segment, s);
    return { x: pos.x + ux * r, y: pos.y * H + uy * r, a: Math.atan2(uy, ux) };
  };
  const meetPoint = (group: RingEntry[]) => {
    const seats = group.map((e) => stage.position(e.partId)).filter((p): p is { x: number; y: number } => !!p);
    const cx = seats.reduce((a, p) => a + p.x, 0) / Math.max(1, seats.length);
    const cy = seats.reduce((a, p) => a + p.y, 0) / Math.max(1, seats.length);
    return { x: lerp(cx, OPEN_SPACE.x, 0.3), y: lerp(cy, OPEN_SPACE.y, 0.3) * H };
  };
  const fade = (x: number, y: number, source: string | null, overGlows: boolean) => {
    let a = 1;
    if (!overGlows) return a;
    for (const g of glows) {
      if (g.partId === source) continue;
      const d = Math.hypot(x - g.x, y - g.y) / g.r;
      if (d < 1) a *= lerp(0.1, 1, smooth(0.45, 1, d));
    }
    return a;
  };
  const push = (p: MotifParticle) => {
    out.push({ ...p, y: p.y / H, ...(p.y0 !== undefined ? { y0: p.y0 / H } : {}) });
    keys.push(key);
  };

  for (const { e, n } of live) {
    const age = time - e.t;
    const { style } = e.entry;
    const color = style.color;
    const reach = REACH_DISTANCE[style.reach];
    // effect clips: particles fade with the clip's edges, and stop at a hard cut
    const env = envelopeAt(e.entry.envelope, time);
    if (env <= 0) continue;
    // keys come from their own stream so the particles' motion doesn't depend on them
    const keyOf = rng(e.seed ^ 0x5bd1e995);

    if (e.kind === "streamer") {
      // the last hit of a doubled part flies to the meeting point
      const u = age / MEET_TRAVEL;
      if (u > 1 || !e.entry) continue;
      const group = index.statements.get(e.entry.statement) ?? [e.entry];
      const a = ringPoint(e.entry, e.segment, 1);
      const to = meetPoint(group);
      const ctrl = { x: (a.x + to.x) / 2 + (a.y - to.y) * 0.25, y: (a.y + to.y) / 2 - (a.x - to.x) * 0.25 };
      for (let j = 0; j < 7; j++) {
        key = keyOf();
        const s = clamp(easeOutCubic(u) - j * 0.035, 0, 1);
        const x = (1 - s) * (1 - s) * a.x + 2 * (1 - s) * s * ctrl.x + s * s * to.x;
        const y = (1 - s) * (1 - s) * a.y + 2 * (1 - s) * s * ctrl.y + s * s * to.y;
        push({ shape: "dot", x, y, size: (3.2 - j * 0.35) * 2 / 1280, rotation: 0, alpha: (1 - j / 7) * 0.9 * env, color: j === 0 ? "#ffffff" : color });
      }
      continue;
    }

    let ox: number;
    let oy: number;
    let dir: number;
    let spread: number;
    let D: number;
    let lifeMul = 1;
    let source: string | null = e.entry.partId;
    if (e.kind === "meet") {
      const at = meetPoint(e.group ?? [e.entry]);
      ox = at.x;
      oy = at.y;
      dir = 0;
      spread = Math.PI * 2;
      D = reach * 1.25;
      lifeMul = 1.25;
      source = null;
    } else {
      const hp = ringPoint(e.entry, e.segment, e.s);
      ox = hp.x;
      oy = hp.y;
      const seat = stage.position(e.entry.partId)!;
      const toOpen = Math.atan2(OPEN_SPACE.y * H - seat.y * H, OPEN_SPACE.x - seat.x);
      const bias = e.kind === "trail" ? 0.15 : 0.35;
      dir = Math.atan2(lerp(Math.sin(hp.a), Math.sin(toOpen), bias), lerp(Math.cos(hp.a), Math.cos(toOpen), bias));
      spread = clamp(0.7 + style.character.meanLeap * 0.16, 0.6, 2.4);
      D = reach * (e.kind === "trail" ? 0.4 : e.kind === "final" ? 1.45 : 0.75);
      lifeMul = e.kind === "final" ? 1.25 : e.kind === "trail" ? 0.9 : 1;
    }
    const preset = PRESETS[style.preset];
    // same distance, spread over a longer or shorter life: long notes drift, quick ones snap
    lifeMul /= e.pace;
    const sizeMul = paceSize(e.pace) * Math.sqrt(style.intensity);
    const speedMul = 0.75 + 0.05 * style.character.notesPerSec;
    const jitter = clamp(style.character.rhythmVar * 0.5, 0, 0.8);
    const r = rng(e.seed);
    for (let j = 0; j < n; j++) {
      const r1 = r(), r2 = r(), r3 = r(), r4 = r(), r5 = r(), r6 = r();
      key = keyOf();
      const L = preset.life * lifeMul * (0.7 + 0.6 * r3);
      const u = age / L;
      if (u >= 1 || u < 0) continue;
      const ang = dir + (r1 - 0.5) * spread;
      const spd = (0.45 + 0.9 * r2) * speedMul * (1 + jitter * (r4 - 0.5));
      const curl = (r5 - 0.5) * 2.4;
      const size = (preset.size * sizeMul * (0.7 + 0.6 * r6)) / 1280;
      let x: number;
      let y: number;
      let rotation = 0;
      let alpha: number;
      if (style.preset === "sparks") {
        const d = D * spd * easeOutCubic(u);
        x = ox + Math.cos(ang) * d;
        y = oy + Math.sin(ang) * d + D * 0.12 * u * u;
        const d0 = D * spd * easeOutCubic(Math.max(0, u - 0.07));
        alpha = Math.pow(1 - u, 1.4) * fade(x, y, source, style.fadeOverGlows) * env;
        if (alpha > 0.01) push({ shape: "streak", x, y, x0: ox + Math.cos(ang) * d0, y0: oy + Math.sin(ang) * d0, size, rotation: 0, alpha, color });
        continue;
      }
      if (style.preset === "embers") {
        const d = D * spd * 0.55 * easeOutCubic(u);
        x = ox + Math.cos(ang) * d + Math.sin(u * 7 + r4 * 6) * D * 0.035;
        y = oy + Math.sin(ang) * d - D * 0.5 * u;
        alpha = (1 - u) * (0.72 + 0.28 * Math.sin(u * 28 + r5 * 10));
      } else if (style.preset === "petals") {
        const d = D * spd * easeOutCubic(u);
        const a2 = ang + curl * u;
        x = ox + Math.cos(a2) * d;
        y = oy + Math.sin(a2) * d + D * 0.14 * u;
        rotation = r4 * 6 + u * 3 * Math.sign(curl || 1);
        alpha = Math.pow(1 - u, 1.1) * Math.min(1, u * 8);
      } else {
        const d = D * spd * (1 - Math.pow(1 - u, 2));
        x = ox + Math.cos(ang) * d;
        y = oy + Math.sin(ang) * d + D * 0.42 * u * u;
        rotation = r4 * 6 + u * 11 * (curl || 1);
        alpha = Math.pow(1 - u, 1.3);
      }
      alpha *= fade(x, y, source, style.fadeOverGlows) * env;
      if (alpha <= 0.01) continue;
      push({ shape: style.preset === "embers" ? "dot" : style.preset === "petals" ? "petal" : "shard", x, y, size, rotation, alpha, color });
    }
  }
  return thin(out, keys);
}

/** share of the kept range over which particles near the cut fade out */
const THIN_FADE = 0.15;

/** Over the cap, keep the particles whose key is under cap ÷ count, fading those near the cut. */
function thin(particles: MotifParticle[], keys: number[]): MotifParticle[] {
  if (particles.length <= PARTICLE_CAP) return particles;
  const keep = PARTICLE_CAP / particles.length;
  const out: MotifParticle[] = [];
  for (let i = 0; i < particles.length; i++) {
    const k = keys[i];
    if (k >= keep) continue;
    const a = Math.min(1, (keep - k) / (keep * THIN_FADE));
    out.push(a < 1 ? { ...particles[i], alpha: particles[i].alpha * a } : particles[i]);
  }
  return out;
}
