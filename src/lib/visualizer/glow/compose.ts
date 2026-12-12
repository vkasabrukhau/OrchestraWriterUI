import type { InfoMap } from "@/shared/info-map";
import type { DisplaySettings, PartPosition } from "@/shared/project-file";
import type { Dynamic } from "@/shared/dynamics";
import { hexToRgb } from "@/lib/utils/color";
import { partColor } from "../scene";
import { driveEnsemble, swellAges, type AudioDrive } from "./features";
import { DESIGN_H, DESIGN_W, GLOW_STYLE, type GlowFrame, type LinkDraw, type OrbDraw, type Vec3 } from "./frame";
import type { GlowEvents } from "./prepare";
import { F, FIELDS, GlowTrack, type TrackSample } from "./track";
import { displayRules, partLook, type DisplayRules, type PartLook } from "./display-rules";

/**
 * Per-frame composition: the musical track sample plus the display settings
 * (base positions, colors, visibility, size, reduced motion) → a GlowFrame
 * for the renderer, the rendered geometry for hit testing, selection rings
 * and leader lines, and per-part activity for labels and side panels.
 *
 * Compatibility rules (integration notes, "proposed defaults"):
 * - Parts keep their score index, seed and the 64-part size factor whether or
 *   not they are shown. Hidden parts draw no orb, link or tint; neighbors are
 *   not re-linked. With every part hidden the backdrop keeps the recording's
 *   response in a neutral tint.
 * - `glowScale` scales core, halo and ripple radii only.
 * - Reduced motion: no vibrato/sustain/attack offsets, deformation, halo lag,
 *   link drift, ripples, swells or shader oscillators. Note and RMS brightness,
 *   size and the ensemble backdrop remain.
 * - `previewAll` (paused Customize): every shown part at a steady 0.55, at its
 *   base position, regardless of the recording's level at that moment.
 */

export interface PartActivity {
  id: string;
  /** a note is sounding at this transport time */
  playing: boolean;
  /** loudest written dynamic among the sounding notes (else the last one heard) */
  dynamic: Dynamic;
  /** smoothed envelope 0–1 */
  level: number;
}

export interface RenderedPart {
  id: string;
  /** rendered center, normalized 0–1 */
  x: number;
  y: number;
  /** rendered core radius as a fraction of stage width */
  r: number;
  /**
   * the orb shader's breathing on held notes (ORB_FRAG `breath`) this frame,
   * 1 when still: `r · breath` is the radius actually drawn. Effects that
   * follow the blob (motif rings) read it; hit tests use `r`.
   */
  breath?: number;
}

/** The orb shader's `breath` term (shaders.ts ORB_FRAG), evaluated on the CPU. */
export function orbBreath(motion: number, sustain: number, time: number, index: number): number {
  return 1 + motion * sustain * 0.045 * Math.sin(time * 2.8 + index * 1.719);
}

export interface ComposeOptions {
  /** transport seconds */
  time: number;
  reducedMotion: boolean;
  /** paused Customize: steady 0.55 for every shown part */
  previewAll?: boolean;
  /** parts being dragged: their animation offset (design px) is held */
  held?: ReadonlyMap<string, { dx: number; dy: number }>;
  /** score seconds at this frame, for transforms (ADR 0030); defaults to `time` */
  scoreTime?: number;
}

/** A part's pull this frame: drawn base = a·seat + b (normalized stage coordinates). */
export interface PartPull {
  a: number;
  bx: number;
  by: number;
}

export interface ComposedFrame {
  frame: GlowFrame;
  /** per visible part: the color drawn this frame (sRGB 0–1), for labels and lists */
  colors: Map<string, Vec3>;
  /** parts moved by a pull this frame (missing = not pulled) */
  pulls: Map<string, PartPull>;
  /** parts whose brightness isn't the written dynamic this frame (labels drop the dynamic glyph) */
  remapped: Set<string>;
  /** visible parts, in score order */
  rendered: RenderedPart[];
  /** every part, in score order */
  activity: PartActivity[];
  /** current animation offset per visible part (design px), for drag holds */
  offsets: Map<string, { dx: number; dy: number }>;
  /** the track sample this frame read; pass it back as `scratch` to reuse its arrays */
  sample?: TrackSample;
}

const NEUTRAL_TINT: Vec3 = [0.62, 0.66, 0.77];
const PREVIEW_LEVEL = 0.55;

/** Display-side inputs resolved once per display change. */
export interface DisplayLayer {
  visible: boolean[];
  base: Array<[number, number]>;
  colors: Vec3[];
  glowScale: number;
  /** color groups, movement and transforms (ADR 0030) */
  rules: DisplayRules;
}

export function displayLayer(infoMap: InfoMap, display: DisplaySettings): DisplayLayer {
  const vis = new Set(display.visibleParts);
  return {
    visible: infoMap.instruments.map((i) => vis.has(i.id)),
    base: infoMap.instruments.map((i) => {
      const p: PartPosition = display.positions[i.id] ?? { x: 0.5, y: 0.5 };
      return [p.x * DESIGN_W, p.y * DESIGN_H];
    }),
    colors: infoMap.instruments.map((i) => {
      const [r, g, b] = hexToRgb(partColor(infoMap, display, i.id));
      return [r / 255, g / 255, b / 255];
    }),
    glowScale: Number.isFinite(display.glowScale) && display.glowScale > 0 ? display.glowScale : 1,
    rules: displayRules(infoMap, display),
  };
}

/** Exact ripple ages (last three onsets at or before t, newest first). */
function rippleAges(onsets: Float64Array, t: number): Vec3 {
  let lo = 0;
  let hi = onsets.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (onsets[mid] <= t) lo = mid + 1;
    else hi = mid;
  }
  return [lo >= 1 ? t - onsets[lo - 1] : 9, lo >= 2 ? t - onsets[lo - 2] : 9, lo >= 3 ? t - onsets[lo - 3] : 9];
}

/** Written-dynamic activity at transport time t, straight from the events. */
export function activityAt(events: GlowEvents, t: number, sample: TrackSample | null, last?: Map<string, Dynamic>): PartActivity[] {
  return events.parts.map((part, p) => {
    let playing = false;
    let best = -1;
    let dynamic: Dynamic = last?.get(part.id) ?? "mp";
    // notes are sorted by start; scan the ones that started at or before t and may still sound
    let lo = 0;
    let hi = part.notes.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (part.notes[mid].start <= t) lo = mid + 1;
      else hi = mid;
    }
    let latestEnded: { end: number; dynamic: Dynamic } | null = null;
    for (let j = lo - 1; j >= 0; j--) {
      const n = part.notes[j];
      if (n.end > t) {
        playing = true;
        if (n.dyn > best) {
          best = n.dyn;
          dynamic = n.dynamic;
        }
      } else if (!latestEnded || n.end > latestEnded.end) latestEnded = { end: n.end, dynamic: n.dynamic };
      if (part.maxTail[j] <= t && latestEnded) break;
    }
    if (!playing && latestEnded) dynamic = latestEnded.dynamic;
    if (last) last.set(part.id, dynamic);
    const level = sample ? Math.min(1, Math.max(0, sample.parts[p * FIELDS + F.amp])) : 0;
    return { id: part.id, playing, dynamic, level };
  });
}

/** Each group's pitch range (from its members' 8th–92nd percentiles), per part; unpitched parts sit mid-range. */
interface Ranges {
  lo: Float64Array;
  hi: Float64Array;
  unpitched: Uint8Array;
}
const rangeCache = new WeakMap<DisplayLayer, WeakMap<GlowEvents, Ranges>>();
function groupRanges(layer: DisplayLayer, events: GlowEvents): Ranges {
  let inner = rangeCache.get(layer);
  if (!inner) rangeCache.set(layer, (inner = new WeakMap()));
  const hit = inner.get(events);
  if (hit) return hit;
  const P = events.parts.length;
  const out: Ranges = { lo: new Float64Array(P), hi: new Float64Array(P), unpitched: new Uint8Array(P) };
  const byGroup = new Map<string, [number, number]>();
  for (let p = 0; p < P; p++) {
    const part = events.parts[p];
    out.unpitched[p] = part.notes.every((n) => n.pitch === null) ? 1 : 0;
    if (out.unpitched[p]) continue;
    const g = layer.rules.parts[p]?.groupId ?? "";
    const r = byGroup.get(g) ?? [Infinity, -Infinity];
    byGroup.set(g, [Math.min(r[0], part.lo), Math.max(r[1], part.hi)]);
  }
  for (let p = 0; p < P; p++) {
    const r = byGroup.get(layer.rules.parts[p]?.groupId ?? "") ?? [events.parts[p].lo, events.parts[p].hi];
    out.lo[p] = r[0];
    out.hi[p] = Math.max(r[0] + 12, r[1]);
  }
  inner.set(events, out);
  return out;
}

/** Every part's look this frame, or null when the display is plain (the renderer's untouched path). */
function looksAt(layer: DisplayLayer, events: GlowEvents, v: Float32Array | null, ts: number, reduced: boolean): Array<PartLook | null> | null {
  if (layer.rules.plain) return null;
  const ranges = groupRanges(layer, events);
  return events.parts.map((part, p) => {
    if (!layer.rules.parts[p]) return null;
    const o = p * FIELDS;
    const pitch = v ? v[o + F.pitch] : part.median;
    const dyn = v ? v[o + F.dyn] : 0.58;
    const pitchT = ranges.unpitched[p] ? 0.5 : Math.min(1, Math.max(0, (pitch - ranges.lo[p]) / (ranges.hi[p] - ranges.lo[p])));
    const dynamicT = Math.min(1, Math.max(0, (dyn - 0.21) / 0.79));
    return partLook(layer.rules, p, ts, { pitch: pitchT, instrument: layer.rules.parts[p].instrumentT, dynamic: dynamicT }, dyn, reduced, DESIGN_W, DESIGN_H);
  });
}

export function composeFrame(
  events: GlowEvents,
  drive: AudioDrive,
  track: GlowTrack | null,
  layer: DisplayLayer,
  options: ComposeOptions,
  scratch?: TrackSample,
): ComposedFrame {
  const t = options.time;
  const P = events.parts.length;
  const reduced = options.reducedMotion;
  const motion = reduced ? 0 : 1;
  const scale = layer.glowScale;
  const level = driveEnsemble(drive, t);
  const offsets = new Map<string, { dx: number; dy: number }>();
  const rendered: RenderedPart[] = [];
  const orbs: OrbDraw[] = [];
  const links: LinkDraw[] = [];
  const colors = new Map<string, Vec3>();
  const pulls = new Map<string, PartPull>();
  const remapped = new Set<string>();
  const ts = options.scoreTime ?? t;

  if (options.previewAll || !track) {
    // steady arrangement view: every shown part lit at 0.55 at its base position
    const factor = Math.min(1, Math.sqrt(17 / Math.max(1, P)));
    const looks = looksAt(layer, events, null, ts, reduced);
    let tint: Vec3 = [0, 0, 0];
    let shown = 0;
    for (let p = 0; p < P; p++) {
      if (!layer.visible[p]) continue;
      const part = events.parts[p];
      const look = looks?.[p] ?? null;
      let amp = options.previewAll ? PREVIEW_LEVEL : 0;
      // a rule's own brightness, relative to mf (what 0.55 stands for)
      if (look && look.level !== null) {
        amp = options.previewAll ? Math.min(1, (PREVIEW_LEVEL * look.level) / 0.58) : 0;
        remapped.add(part.id);
      }
      const size = look ? look.size : 1;
      const span = Math.max(12, part.hi - part.lo);
      const norm = Math.min(1, Math.max(0, (part.median - part.lo) / span));
      const radius = Math.max(17, (24 + 34 * Math.sqrt(amp)) * (1.17 - 0.37 * norm)) * (0.9 + 0.31 * Math.sqrt(amp)) * factor * scale * size;
      const halo = (66 + 50 * Math.sqrt(amp)) * (1.43 + 0.12 * amp) * factor * scale * size;
      let [bx, by] = layer.base[p];
      // paused, a pull shows as far as the shown level carries it (ADR 0033)
      const d = look ? pullDrift(look, Math.min(1, amp)) : null;
      if (d) {
        bx = d.a * bx + d.bx;
        by = d.a * by + d.by;
        pulls.set(part.id, { a: d.a, bx: d.bx / DESIGN_W, by: d.by / DESIGN_H });
      }
      const color = look?.color ?? layer.colors[p];
      colors.set(part.id, color);
      orbs.push({
        id: part.id,
        index: part.index,
        color,
        center: [bx, by],
        halo: [bx, by],
        radius,
        haloRadius: halo,
        opacity: Math.min(1, 0.1 + 0.9 * amp),
        volume: amp,
        attack: 0,
        sustain: 0,
        vibrato: 0,
        tremolo: 0,
        ripples: [9, 9, 9],
      });
      rendered.push({ id: part.id, x: bx / DESIGN_W, y: by / DESIGN_H, r: radius / DESIGN_W });
      offsets.set(part.id, { dx: 0, dy: 0 });
      tint = [tint[0] + color[0], tint[1] + color[1], tint[2] + color[2]];
      shown++;
    }
    const frame: GlowFrame = {
      time: reduced ? 0 : t,
      level,
      tint: shown ? [tint[0] / shown, tint[1] / shown, tint[2] / shown] : NEUTRAL_TINT,
      swells: [9, 9],
      style: { ...GLOW_STYLE, motion: 0, ripples: 0 },
      links: [],
      orbs,
    };
    return { frame, colors, pulls, remapped, rendered, activity: activityAt(events, t, null), offsets };
  }

  const s = track.sample(t, scratch);
  const v = s.parts;
  const looks = looksAt(layer, events, v, ts, reduced);
  // bases after any pull (design px). Like the library's harmony links, a pull
  // drifts a part toward its point as strongly as it sounds: the core by amp,
  // the halo by amp lagged the same way the halo lags (ADR 0033)
  const haloBase: Array<[number, number]> = layer.base.slice();
  const base: Array<[number, number]> = looks
    ? layer.base.map(([bx, by], p) => {
        const look = looks[p];
        if (!look) return [bx, by];
        const o = p * FIELDS;
        const now = pullDrift(look, Math.min(1, Math.max(0, v[o + F.amp])));
        if (!now) return [bx, by];
        const lag = reduced ? now : pullDrift(look, Math.min(1, Math.max(0, v[o + F.ampLag])));
        if (lag) haloBase[p] = [lag.a * bx + lag.bx, lag.a * by + lag.by];
        pulls.set(events.parts[p].id, { a: now.a, bx: now.bx / DESIGN_W, by: now.by / DESIGN_H });
        return [now.a * bx + now.bx, now.a * by + now.by];
      })
    : layer.base;

  // centers and lagged halo centers: base + link drift + motion
  const cx = new Float64Array(P);
  const cy = new Float64Array(P);
  const hx = new Float64Array(P);
  const hy = new Float64Array(P);
  for (let p = 0; p < P; p++) {
    const o = p * FIELDS;
    const [bx, by] = base[p];
    const held = options.held?.get(events.parts[p].id);
    const shake = motion * (looks?.[p]?.shake ?? 1);
    const i = events.parts[p].index;
    // motion offsets are re-evaluated at the exact time from interpolated controls
    const ph = t * (5.05 + i * 0.07) * 2 * Math.PI + i;
    const amp = v[o + F.amp];
    const att = v[o + F.attack];
    const sus = v[o + F.sustain];
    const vib = v[o + F.vibrato];
    let dx = shake * (1.8 * vib * Math.sin(ph) + amp * (3.5 * sus * Math.sin(t * 1.35 + i * 0.8) + 2.6 * att * Math.cos(i * 1.1)));
    let dy = shake * (0.9 * vib * Math.sin(ph + 1.3) + amp * (3 * sus * Math.cos(t * 1.1 + i * 0.7) - 5.5 * att));
    let lx = shake * v[o + F.hx];
    let ly = shake * v[o + F.hy];
    if (held) {
      dx = held.dx;
      dy = held.dy;
      lx = held.dx;
      ly = held.dy;
    }
    const [gx, gy] = looks ? haloBase[p] : base[p];
    cx[p] = bx + dx;
    cy[p] = by + dy;
    hx[p] = (reduced ? bx : gx) + (reduced ? dx : lx);
    hy[p] = (reduced ? by : gy) + (reduced ? dy : ly);
  }
  if (!reduced) {
    for (let j = 0; j < events.links.length; j++) {
      const [a, b] = events.links[j];
      const together = looks ? Math.min(looks[a]?.together ?? 1, looks[b]?.together ?? 1) : 1;
      const sNow = s.links[j * 3] * together;
      const sLag = s.links[j * 3 + 1] * together;
      const ddx = base[b][0] - base[a][0];
      const ddy = base[b][1] - base[a][1];
      // a held part's offset was captured with its drift already in it
      if (!options.held?.has(events.parts[a].id)) {
        cx[a] += ddx * sNow;
        cy[a] += ddy * sNow;
        hx[a] += ddx * sLag;
        hy[a] += ddy * sLag;
      }
      if (!options.held?.has(events.parts[b].id)) {
        cx[b] -= ddx * sNow;
        cy[b] -= ddy * sNow;
        hx[b] -= ddx * sLag;
        hy[b] -= ddy * sLag;
      }
    }
  }

  let tw = 0;
  let twAll = 0;
  const tint: Vec3 = [0, 0, 0];
  const factor = Math.min(1, Math.sqrt(17 / Math.max(1, P)));
  const opacityOf = new Float64Array(P);
  for (let p = 0; p < P; p++) {
    const o = p * FIELDS;
    const part = events.parts[p];
    const look = looks?.[p] ?? null;
    const w = v[o + F.tintW];
    twAll += w;
    // offsets are from the drawn (pulled) base, so a held drag keeps its look
    offsets.set(part.id, { dx: cx[p] - base[p][0], dy: cy[p] - base[p][1] });
    opacityOf[p] = v[o + F.opacity];
    if (!layer.visible[p]) continue;
    tw += w;
    const color = look?.color ?? layer.colors[p];
    colors.set(part.id, color);
    tint[0] += w * color[0];
    tint[1] += w * color[1];
    tint[2] += w * color[2];
    const att = v[o + F.attack];
    let vol = v[o + F.volume];
    let radiusPre = v[o + F.radiusPre];
    let halo = v[o + F.halo];
    if (look && look.level !== null) {
      // the rule's level in place of the written dynamic; the recording's swell stays in ampU / volU
      const a2 = look.level * v[o + F.ampU];
      vol = look.level * v[o + F.volU];
      radiusPre = Math.max(17, (24 + 34 * Math.sqrt(Math.min(1, Math.max(0, a2)))) * v[o + F.rshape]) * factor;
      halo = (66 + 50 * Math.sqrt(Math.min(1, Math.max(0, vol)))) * (1.43 + 0.12 * vol) * factor;
      opacityOf[p] = Math.min(1, Math.max(0.1, 0.1 + 0.9 * a2));
      remapped.add(part.id);
    }
    const size = look ? look.size : 1;
    const radius = radiusPre * (0.9 + 0.31 * Math.sqrt(Math.max(0, vol)) + 0.2 * att * motion) * scale * size;
    const haloRadius = halo * scale * size;
    orbs.push({
      id: part.id,
      index: part.index,
      color,
      center: [cx[p], cy[p]],
      halo: [hx[p], hy[p]],
      radius,
      haloRadius,
      opacity: opacityOf[p],
      volume: vol,
      attack: att,
      sustain: v[o + F.sustain],
      vibrato: v[o + F.vibrato],
      tremolo: v[o + F.tremolo],
      ripples: reduced ? [9, 9, 9] : rippleAges(part.onsets, t),
    });
    const breath = orbBreath(motion, v[o + F.sustain], reduced ? 0 : t, part.index);
    rendered.push({ id: part.id, x: cx[p] / DESIGN_W, y: cy[p] / DESIGN_H, r: radius / DESIGN_W, breath });
  }
  for (let j = 0; j < events.links.length; j++) {
    const [a, b] = events.links[j];
    if (!layer.visible[a] || !layer.visible[b]) continue;
    const strength = s.links[j * 3 + 2];
    const op = Math.min(opacityOf[a], opacityOf[b]);
    const ca = colors.get(events.parts[a].id) ?? layer.colors[a];
    const cb = colors.get(events.parts[b].id) ?? layer.colors[b];
    links.push({
      a: [cx[a], cy[a]],
      b: [cx[b], cy[b]],
      color: [(ca[0] + cb[0]) / 2, (ca[1] + cb[1]) / 2, (ca[2] + cb[2]) / 2],
      strength: strength * op,
    });
  }
  // hidden parts' share of the tint is redistributed over the shown ones
  let tintOut: Vec3 = NEUTRAL_TINT;
  if (tw > 1e-6) {
    const k = twAll / tw;
    tintOut = [tint[0] * k, tint[1] * k, tint[2] * k];
  } else if (layer.visible.some(Boolean)) {
    tintOut = [0, 0, 0];
  }
  const frame: GlowFrame = {
    time: reduced ? 0 : t,
    level,
    tint: tintOut,
    swells: reduced ? [9, 9] : swellAges(drive, t),
    style: reduced ? { ...GLOW_STYLE, motion: 0, ripples: 0 } : GLOW_STYLE,
    links,
    orbs,
  };
  return { frame, colors, pulls, remapped, rendered, activity: activityAt(events, t, s), offsets, sample: s };
}

/**
 * A part's pull at drift `act` (0–1, how strongly it sounds): the look's
 * `a·seat + b` is where full drift would take it; this mixes that in by
 * `act`. Null when nothing pulls it.
 */
export function pullDrift(look: { a: number; bx: number; by: number }, act: number): { a: number; bx: number; by: number } | null {
  if (look.a === 1 && look.bx === 0 && look.by === 0) return null;
  return { a: 1 - act * (1 - look.a), bx: act * look.bx, by: act * look.by };
}
