import { envelopeAt, type ClipEnvelope, type MotifKeyItem } from "./motif-rings";
import type { DoublingRelation, DoublingSlice } from "./doublings";

/**
 * Doubling bands on the stage (ADR 0041): a ribbon between each pair of parts
 * in a doubling group's spanning tree, from one glow's rim to the other's.
 * Solid for unison, two strands for octaves, dashed for parallel lines. A pulse
 * runs along each ribbon on every shared note start, from the part that was
 * there first. Ribbons grow toward a part that joins and draw back when it
 * leaves.
 *
 * Color: a gradient from one end's glow color to the other's, as drawn this
 * frame (color groups and transforms included), so each end matches its own
 * glow and the band adds no hue of its own (decided 2026-12-08). Brightness
 * is fixed, never tied to dynamics, so a band can't read as loudness. Pure
 * functions of score time, like every effect.
 */

export interface BandLayer {
  clipId: string;
  name: string;
  /** clip edge per member part, with any later band clip it yields to */
  envelopes: Record<string, ClipEnvelope>;
  pulses: boolean;
  slices: DoublingSlice[];
  /** relations found in this clip, for its key rows */
  relations: DoublingRelation[];
}

/** A ribbon placed on the stage. Coordinates are 0–1 of the stage (x of the width, y of the height). */
export interface BandSprite {
  x0: number;
  y0: number;
  /** quadratic control point */
  cx: number;
  cy: number;
  x1: number;
  y1: number;
  /** the glow color at (x0, y0) and at (x1, y1): the band blends between them */
  colorA: string;
  colorB: string;
  alpha: number;
  kind: DoublingRelation;
  /** ribbon width, share of stage width */
  width: number;
  /** the drawn share of the ribbon from (x0, y0): grows on join, draws back on leave */
  reach: number;
  /** pulse positions along the ribbon, 0–1 from (x0, y0), with their strength */
  pulses: Array<{ at: number; strength: number }>;
}

export interface BandStage {
  aspect: number;
  position: (partId: string) => { x: number; y: number } | undefined;
  /** where a part's glow ends, share of stage width (the followed ring radius) */
  rim: (partId: string) => number;
  /** every drawn part, so ribbons bend around seats they don't join */
  seats: Array<{ id: string; x: number; y: number }>;
  /** base ring radius, share of stage width; ribbon width scales with it */
  ringRadius: number;
  /** a part's glow color as drawn this frame (hex) */
  color: (partId: string) => string;
}

/** seconds a ribbon takes to grow out to a joining part, or draw back */
export const BAND_GROW = 0.25;
/** seconds a pulse takes to run the ribbon */
export const BAND_PULSE = 0.35;
/** fixed opacity: never from the dynamic */
export const BAND_ALPHA = 0.55;
/** the most a ribbon bends, as a share of its length */
const MAX_BEND = 0.15;
/** a gentle arc when nothing is in the way */
const REST_BEND = 0.05;

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** Key glyphs for bands are neutral: the colors on stage are the parts' own, already in the legend. */
export const BAND_KEY_COLOR = "#c9cbd1";

/**
 * Signed bend (share of length) for a ribbon from p to q: away from the seats
 * of parts it doesn't join that sit near its path, else a gentle arc upward.
 * Works in width units so the stage's aspect doesn't skew it.
 */
export function bendFor(p: { x: number; y: number }, q: { x: number; y: number }, others: Array<{ x: number; y: number }>, aspect: number): number {
  const px = p.x;
  const py = p.y / aspect;
  const dx = q.x - px;
  const dy = q.y / aspect - py;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return 0;
  const ux = dx / len;
  const uy = dy / len;
  // normal pointing "left" of p → q
  const nx = -uy;
  const ny = ux;
  let push = 0;
  for (const o of others) {
    const ox = o.x - px;
    const oy = o.y / aspect - py;
    const along = ox * ux + oy * uy;
    if (along <= len * 0.1 || along >= len * 0.9) continue;
    const across = ox * nx + oy * ny;
    if (Math.abs(across) > len * MAX_BEND * 1.2) continue;
    // a seat close to the path pushes the bend to its other side
    push -= Math.sign(across || 1) * (1 - Math.abs(across) / (len * MAX_BEND * 1.2));
  }
  if (push !== 0) return Math.max(-MAX_BEND, Math.min(MAX_BEND, push * MAX_BEND));
  // arc upward on screen (smaller y) by default
  return ny < 0 ? REST_BEND : ny > 0 ? -REST_BEND : REST_BEND;
}

function onsetsSince(sorted: number[], lo: number, hi: number): number[] {
  // binary search for the first onset > lo
  let a = 0;
  let b = sorted.length;
  while (a < b) {
    const m = (a + b) >> 1;
    if (sorted[m] <= lo) a = m + 1;
    else b = m;
  }
  const out: number[] = [];
  for (let i = a; i < sorted.length && sorted[i] <= hi + 1e-9; i++) out.push(sorted[i]);
  return out;
}

/** The ribbons to draw at score time `t`. */
export function bandsAt(layers: BandLayer[], t: number, reducedMotion: boolean, stage: BandStage): BandSprite[] {
  const out: BandSprite[] = [];
  const width = stage.ringRadius * 0.14;
  for (const layer of layers) {
    const seen = new Set<string>();
    for (const slice of layer.slices) {
      if (slice.start > t + 1e-9) break;
      for (const e of slice.edges) {
        const tail = reducedMotion ? 0 : BAND_GROW;
        if (t < e.since - 1e-9 || t >= e.until + tail) continue;
        const key = `${slice.chain}:${e.a}|${e.b}:${e.since}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const pa = stage.position(e.a);
        const pb = stage.position(e.b);
        if (!pa || !pb) continue;
        const envA = layer.envelopes[e.a];
        const envB = layer.envelopes[e.b];
        const env = Math.min(envA ? envelopeAt(envA, t, reducedMotion) : 0, envB ? envelopeAt(envB, t, reducedMotion) : 0);
        if (env <= 0.001) continue;
        // rim to rim, measured in width units
        const dx = pb.x - pa.x;
        const dyW = (pb.y - pa.y) / stage.aspect;
        const len = Math.hypot(dx, dyW);
        const ra = stage.rim(e.a);
        const rb = stage.rim(e.b);
        if (len <= ra + rb + width) continue;
        const ux = dx / len;
        const uy = dyW / len;
        const x0 = pa.x + ux * ra;
        const y0 = pa.y + uy * ra * stage.aspect;
        const x1 = pb.x - ux * rb;
        const y1 = pb.y - uy * rb * stage.aspect;
        const others = stage.seats.filter((s) => !slice.parts.includes(s.id));
        const bend = bendFor({ x: x0, y: y0 }, { x: x1, y: y1 }, others, stage.aspect);
        const inner = len - ra - rb;
        const cx = (x0 + x1) / 2 - uy * bend * inner * 2;
        const cy = (y0 + y1) / 2 + ux * bend * inner * 2 * stage.aspect;
        const grow = reducedMotion ? 1 : clamp01((t - e.since) / BAND_GROW);
        const leave = t >= e.until ? (reducedMotion ? 0 : 1 - clamp01((t - e.until) / BAND_GROW)) : 1;
        const reach = grow * leave;
        if (reach <= 0.001) continue;
        const pulses: BandSprite["pulses"] = [];
        if (layer.pulses && !reducedMotion) {
          for (const on of onsetsSince(e.onsets, t - BAND_PULSE, t)) {
            const u = (t - on) / BAND_PULSE;
            if (u <= reach) pulses.push({ at: u, strength: 1 - u * 0.6 });
          }
        }
        out.push({ x0, y0, cx, cy, x1, y1, colorA: stage.color(e.a), colorB: stage.color(e.b), alpha: BAND_ALPHA * env, kind: e.relation, width, reach, pulses });
      }
    }
  }
  return out;
}

const RELATION_LABEL: Record<DoublingRelation, string> = { unison: "unison", octave: "octaves", parallel: "parallel" };

/**
 * Key rows for doubling bands: one per clip and kind of band it holds, lit
 * while one shows. With `t` null, every row (to size the export key once).
 */
export function bandKeyItems(layers: BandLayer[], t: number | null): MotifKeyItem[] {
  const out: MotifKeyItem[] = [];
  for (const layer of layers) {
    for (const relation of layer.relations) {
      const active = t !== null && layer.slices.some((s) => t >= s.start && t < s.end && s.edges.some((e) => e.relation === relation));
      if (t !== null && !active) continue;
      out.push({
        motifId: `band:${layer.clipId}:${relation}`,
        name: `${layer.name} · ${RELATION_LABEL[relation]}`,
        color: BAND_KEY_COLOR,
        preset: "sparks",
        active,
        count: 0,
        bandKind: relation,
      });
    }
  }
  return out;
}
