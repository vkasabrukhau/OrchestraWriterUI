import type { InfoMap } from "@/shared/info-map";
import type { DisplaySettings, PartPosition } from "@/shared/project-file";
import type { Dynamic } from "@/shared/dynamics";
import { hexToRgb } from "@/lib/utils/color";
import { partColor } from "../scene";
import { driveEnsemble, swellAges, type AudioDrive } from "./features";
import { DESIGN_H, DESIGN_W, GLOW_STYLE, type GlowFrame, type LinkDraw, type OrbDraw, type Vec3 } from "./frame";
import type { GlowEvents } from "./prepare";
import { F, FIELDS, GlowTrack, type TrackSample } from "./track";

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
}

export interface ComposeOptions {
  /** transport seconds */
  time: number;
  reducedMotion: boolean;
  /** paused Customize: steady 0.55 for every shown part */
  previewAll?: boolean;
  /** parts being dragged: their animation offset (design px) is held */
  held?: ReadonlyMap<string, { dx: number; dy: number }>;
}

export interface ComposedFrame {
  frame: GlowFrame;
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

  if (options.previewAll || !track) {
    // steady arrangement view: every shown part lit at 0.55 at its base position
    const factor = Math.min(1, Math.sqrt(17 / Math.max(1, P)));
    let tint: Vec3 = [0, 0, 0];
    let shown = 0;
    for (let p = 0; p < P; p++) {
      if (!layer.visible[p]) continue;
      const part = events.parts[p];
      const amp = options.previewAll ? PREVIEW_LEVEL : 0;
      const span = Math.max(12, part.hi - part.lo);
      const norm = Math.min(1, Math.max(0, (part.median - part.lo) / span));
      const radius = Math.max(17, (24 + 34 * Math.sqrt(amp)) * (1.17 - 0.37 * norm)) * (0.9 + 0.31 * Math.sqrt(amp)) * factor * scale;
      const halo = (66 + 50 * Math.sqrt(amp)) * (1.43 + 0.12 * amp) * factor * scale;
      const [bx, by] = layer.base[p];
      const color = layer.colors[p];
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
    return { frame, rendered, activity: activityAt(events, t, null), offsets };
  }

  const s = track.sample(t, scratch);
  const v = s.parts;

  // centers and lagged halo centers: base + link drift + motion
  const cx = new Float64Array(P);
  const cy = new Float64Array(P);
  const hx = new Float64Array(P);
  const hy = new Float64Array(P);
  for (let p = 0; p < P; p++) {
    const o = p * FIELDS;
    const [bx, by] = layer.base[p];
    const held = options.held?.get(events.parts[p].id);
    const i = events.parts[p].index;
    // motion offsets are re-evaluated at the exact time from interpolated controls
    const ph = t * (5.05 + i * 0.07) * 2 * Math.PI + i;
    const amp = v[o + F.amp];
    const att = v[o + F.attack];
    const sus = v[o + F.sustain];
    const vib = v[o + F.vibrato];
    let dx = motion * (1.8 * vib * Math.sin(ph) + amp * (3.5 * sus * Math.sin(t * 1.35 + i * 0.8) + 2.6 * att * Math.cos(i * 1.1)));
    let dy = motion * (0.9 * vib * Math.sin(ph + 1.3) + amp * (3 * sus * Math.cos(t * 1.1 + i * 0.7) - 5.5 * att));
    let lx = motion * v[o + F.hx];
    let ly = motion * v[o + F.hy];
    if (held) {
      dx = held.dx;
      dy = held.dy;
      lx = held.dx;
      ly = held.dy;
    }
    cx[p] = bx + dx;
    cy[p] = by + dy;
    hx[p] = bx + (reduced ? dx : lx);
    hy[p] = by + (reduced ? dy : ly);
  }
  if (!reduced) {
    for (let j = 0; j < events.links.length; j++) {
      const [a, b] = events.links[j];
      const sNow = s.links[j * 3];
      const sLag = s.links[j * 3 + 1];
      const ddx = layer.base[b][0] - layer.base[a][0];
      const ddy = layer.base[b][1] - layer.base[a][1];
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
  for (let p = 0; p < P; p++) {
    const o = p * FIELDS;
    const part = events.parts[p];
    const w = v[o + F.tintW];
    twAll += w;
    offsets.set(part.id, { dx: cx[p] - layer.base[p][0], dy: cy[p] - layer.base[p][1] });
    if (!layer.visible[p]) continue;
    tw += w;
    const color = layer.colors[p];
    tint[0] += w * color[0];
    tint[1] += w * color[1];
    tint[2] += w * color[2];
    const att = v[o + F.attack];
    const vol = v[o + F.volume];
    const radius = v[o + F.radiusPre] * (0.9 + 0.31 * Math.sqrt(Math.max(0, vol)) + 0.2 * att * motion) * scale;
    const haloRadius = v[o + F.halo] * scale;
    orbs.push({
      id: part.id,
      index: part.index,
      color,
      center: [cx[p], cy[p]],
      halo: [hx[p], hy[p]],
      radius,
      haloRadius,
      opacity: v[o + F.opacity],
      volume: vol,
      attack: att,
      sustain: v[o + F.sustain],
      vibrato: v[o + F.vibrato],
      tremolo: v[o + F.tremolo],
      ripples: reduced ? [9, 9, 9] : rippleAges(part.onsets, t),
    });
    rendered.push({ id: part.id, x: cx[p] / DESIGN_W, y: cy[p] / DESIGN_H, r: radius / DESIGN_W });
  }
  for (let j = 0; j < events.links.length; j++) {
    const [a, b] = events.links[j];
    if (!layer.visible[a] || !layer.visible[b]) continue;
    const strength = s.links[j * 3 + 2];
    const op = Math.min(v[a * FIELDS + F.opacity], v[b * FIELDS + F.opacity]);
    const ca = layer.colors[a];
    const cb = layer.colors[b];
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
  return { frame, rendered, activity: activityAt(events, t, s), offsets, sample: s };
}
