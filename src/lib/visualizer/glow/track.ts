import { driveVolume, GRID_HZ, type AudioDrive } from "./features";
import { notesOverlapping, VIBRATO_BASE, type GlowEvents, type GlowPart } from "./prepare";
import { gaussianInterior } from "./signal";

/**
 * The musical half of orchestra_glow.scene.build_scene, evaluated lazily on
 * a fixed 60 Hz transport grid in blocks.
 *
 * The library computes a whole clip at once (Gaussian smoothing looks ahead
 * and behind; pitch carry and the halo lag are recursive). Here each block is
 * computed from the events alone with fixed margins: smoothing reads up to
 * 2 s ahead and ~4.3 s behind, the halo lag warms up over 2.5 s (residual
 * weight e^-8 ≈ 3e-4), and the carried pitch at the left edge comes from an
 * exact look-back over the notes before it. So a block's values do not depend
 * on what was evaluated before: seeking gives the same appearance as
 * continuous playback, and live Preview and export read the same numbers.
 *
 * Everything layout- or color-dependent (base positions, colors, size,
 * visibility) is kept out of the block: it is linear in the stored terms and
 * applied per frame (compose.ts).
 *
 * Fidelity notes (vs scene.py): per-pitch spectral weighting ("intensity",
 * audio.fund) is deferred, so every note's intensity is 1; the grid is 60 Hz
 * whatever the export frame rate; the transport start (t = 0) is treated as
 * the clip start (reflected smoothing, pitch carry and halo restart there),
 * but the clip end is not.
 */

export const BLOCK = 240; // 4 s
const LEFT = 260; // samples of left margin (≥ halo warm-up + smoothing radius)
const RIGHT = 120; // samples of right margin (≥ amp + tint smoothing radii)
const WARMUP = 150; // halo EMA warm-up inside the left margin
const HALO_ALPHA = 1 - Math.exp(-1 / (GRID_HZ * 0.31));

/** Per-part fields stored for every grid sample. */
export const F = {
  radiusPre: 0,
  opacity: 1,
  halo: 2,
  volume: 3,
  attack: 4,
  sustain: 5,
  vibrato: 6,
  tremolo: 7,
  amp: 8,
  /** motion offsets at motion = 1 (design px), and their halo-lagged versions */
  dx: 9,
  dy: 10,
  hx: 11,
  hy: 12,
  /** tint weight: smooth(amp / Σ amp, 0.35 s) */
  tintW: 13,
  /**
   * ADR 0030 color rules. pitch: smoothed sounding MIDI pitch, carried through
   * rests (unpitched notes count as 60). dyn: smoothed written dynamic on the
   * library's 0.21 (pp) – 1 (fff) scale. ampU / volU: amp and volume with the
   * dynamic taken out (as if every note were fff), so a rule can set its own
   * level and keep the recording's swell. rshape: the core radius's pitch and
   * articulation shape (radiusPre = max(17, (24 + 34√amp)·rshape)·factor).
   */
  pitch: 14,
  dyn: 15,
  ampU: 16,
  volU: 17,
  rshape: 18,
  /**
   * amp lagged like the halo (the same EMA): a pull toward a point drifts the
   * core by amp and the halo by this, as the library's harmony links do (ADR 0033)
   */
  ampLag: 19,
} as const;
export const FIELDS = 20;

interface Block {
  /** [sample][part][field] */
  parts: Float32Array;
  /** [sample][link][0: s, 1: lagged s, 2: harmony strength] — s is the link displacement scalar (×(b − a)) */
  links: Float32Array;
}

export interface TrackSample {
  t: number;
  /** [part][field] */
  parts: Float32Array;
  /** [link][3]: displacement, lagged displacement, harmony strength */
  links: Float32Array;
}

const REST_OPACITY = 0.1;

export class GlowTrack {
  readonly partCount: number;
  readonly linkCount: number;
  private blocks = new Map<number, Block>();
  private readonly maxBlocks: number;

  constructor(
    readonly events: GlowEvents,
    readonly drive: AudioDrive,
    options: { maxBlocks?: number } = {},
  ) {
    this.partCount = events.parts.length;
    this.linkCount = events.links.length;
    this.maxBlocks = options.maxBlocks ?? 6;
  }

  /** Interpolated fields at transport time t (seconds). */
  sample(t: number, out?: TrackSample): TrackSample {
    const P = this.partCount;
    const L = this.linkCount;
    const res = out ?? { t, parts: new Float32Array(P * FIELDS), links: new Float32Array(L * 3) };
    res.t = t;
    const pos = t * GRID_HZ;
    const k0 = Math.floor(pos);
    const f = pos - k0;
    const a = this.at(k0);
    const b = f > 1e-9 ? this.at(k0 + 1) : a;
    const stride = P * FIELDS;
    for (let i = 0; i < stride; i++) res.parts[i] = a.parts[a.offset * stride + i] * (1 - f) + b.parts[b.offset * stride + i] * f;
    for (let i = 0; i < L * 3; i++) res.links[i] = a.links[a.offset * L * 3 + i] * (1 - f) + b.links[b.offset * L * 3 + i] * f;
    return res;
  }

  /** Compute the block containing t ahead of time (called from idle callbacks). */
  prefetch(t: number) {
    const bi = Math.floor((t * GRID_HZ) / BLOCK);
    if (!this.blocks.has(bi)) this.block(bi);
  }

  private at(k: number): { parts: Float32Array; links: Float32Array; offset: number } {
    const bi = Math.floor(k / BLOCK);
    const block = this.block(bi);
    return { parts: block.parts, links: block.links, offset: k - bi * BLOCK };
  }

  private block(bi: number): Block {
    const hit = this.blocks.get(bi);
    if (hit) {
      this.blocks.delete(bi);
      this.blocks.set(bi, hit);
      return hit;
    }
    const block = computeBlock(this.events, this.drive, bi);
    this.blocks.set(bi, block);
    while (this.blocks.size > this.maxBlocks) {
      const oldest = this.blocks.keys().next().value;
      if (oldest === undefined) break;
      this.blocks.delete(oldest);
    }
    return block;
  }
}

/* ------------------------------------------------------------------ */

interface Raw {
  amp: Float64Array;
  pw: Float64Array;
  w: Float64Array;
  /** Σ dyn·gate */
  dw: Float64Array;
  /** amp with every note's dynamic at 1 */
  ampU: Float64Array;
  attack: Float64Array;
  sustain: Float64Array;
  vibrato: Float64Array;
  tremolo: Float64Array;
  pizz: Float64Array;
  mask: Uint16Array;
}

function newRaw(n: number): Raw {
  return {
    amp: new Float64Array(n),
    pw: new Float64Array(n),
    w: new Float64Array(n),
    dw: new Float64Array(n),
    ampU: new Float64Array(n),
    attack: new Float64Array(n),
    sustain: new Float64Array(n),
    vibrato: new Float64Array(n),
    tremolo: new Float64Array(n),
    pizz: new Float64Array(n),
    mask: new Uint16Array(n),
  };
}

/**
 * Raw (unsmoothed) envelopes of one part on global grid indexes [g0, g1),
 * g0 ≥ 0. scene.py lines 125–213, with intensity = 1.
 */
function rawPart(part: GlowPart, drive: AudioDrive, g0: number, g1: number, volumeCache: Float64Array | null): Raw {
  const n = g1 - g0;
  const r = newRaw(n);
  const fps = GRID_HZ;
  const release = part.release;
  const vbBase = VIBRATO_BASE[part.family];
  for (const j of notesOverlapping(part, g0 / fps, g1 / fps)) {
    const note = part.notes[j];
    const st = note.start;
    const en = note.end;
    const duration = en - st;
    const a = Math.max(0, Math.floor(st * fps), g0);
    const b = Math.min(Math.ceil((en + release * 6) * fps), g1);
    if (a >= b) continue;
    const ending = note.staccato ? en - Math.min(0.16, duration * 0.4) : en;
    const onTau = note.legato ? 0.035 : 0.028;
    const pizzTau = Math.max(0.13, Math.min(0.55, duration));
    const pulseScale = (note.legato ? 0.65 : 1) * (note.accent ? 1.25 : 1);
    const pitchValue = note.pitch ?? 60;
    const bit = note.pitch !== null ? 1 << (((Math.round(note.pitch) % 12) + 12) % 12) : 0;
    const vb = note.pizz && part.family === "strings" ? 0 : vbBase;
    for (let g = a; g < b; g++) {
      const k = g - g0;
      const t = g / fps;
      const dt = t - st;
      let gate = Math.exp(-Math.max(t - ending, 0) / release) * (1 - Math.exp(-Math.max(dt, 0) / onTau));
      if (st < 0 && t < ending) gate = 1;
      if (note.pizz) gate *= Math.exp(-Math.max(dt - 0.08, 0) / pizzTau);
      const gv = volumeCache ? volumeCache[k] : driveVolume(drive, t);
      const strength = note.dyn * (0.37 + 0.68 * gv) * gate;
      if (strength > r.amp[k]) r.amp[k] = strength;
      const unit = (0.37 + 0.68 * gv) * gate;
      if (unit > r.ampU[k]) r.ampU[k] = unit;
      r.dw[k] += note.dyn * gate;
      r.pw[k] += pitchValue * gate;
      r.w[k] += gate;
      let pulse = 0;
      if (dt >= 0) {
        const u = dt / 0.065;
        pulse = u * Math.exp(1 - Math.min(u, 700)) * pulseScale;
      }
      if (pulse > r.attack[k]) r.attack[k] = pulse;
      if (duration > 0.6) {
        const s = Math.min(1, Math.max(0, (dt - 0.42) / 0.8)) * gate;
        if (s > r.sustain[k]) r.sustain[k] = s;
      }
      const v = vb * Math.min(1, Math.max(0, (dt - 0.13) / 0.3)) * gate;
      if (v > r.vibrato[k]) r.vibrato[k] = v;
      if (note.tremolo && gate > r.tremolo[k]) r.tremolo[k] = gate;
      if (note.pizz && pulse > r.pizz[k]) r.pizz[k] = pulse;
      if (bit && t >= st && t < en) r.mask[k] |= bit;
    }
  }
  return r;
}

/** scene.py's carried pitch just before global index g (exact look-back). */
function carriedPitchBefore(part: GlowPart, drive: AudioDrive, g: number): number | null {
  if (g <= 0) return null;
  const notes = part.notes;
  const tg = g / GRID_HZ;
  // last note starting before t(g)
  let lo = 0;
  let hi = notes.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (notes[mid].start < tg) lo = mid + 1;
    else hi = mid;
  }
  if (lo === 0) return null;
  const latest = notes[lo - 1].start;
  const from = Math.max(0, Math.floor(latest * GRID_HZ));
  const to = Math.min(g, Math.ceil(part.maxTail[lo - 1] * GRID_HZ) + 1);
  if (from >= to) return null;
  const r = rawPart(part, drive, from, to, null);
  for (let k = to - from - 1; k >= 0; k--) {
    if (r.w[k] >= 0.05) return r.pw[k] / r.w[k];
  }
  return null;
}

function computeBlock(events: GlowEvents, drive: AudioDrive, bi: number): Block {
  const P = events.parts.length;
  const L = events.links.length;
  const g0 = bi * BLOCK - LEFT; // global index of ext[0]
  const n = BLOCK + LEFT + RIGHT;
  const factor = Math.min(1, Math.sqrt(17 / Math.max(1, P)));
  // global index for ext k, reflected at the transport start like scipy's "reflect" at the clip edge
  const src = new Int32Array(n);
  let rawLo = Infinity;
  let rawHi = -Infinity;
  for (let k = 0; k < n; k++) {
    const g = g0 + k;
    const s = g >= 0 ? g : -g - 1;
    src[k] = s;
    rawLo = Math.min(rawLo, s);
    rawHi = Math.max(rawHi, s + 1);
  }
  const volumeCache = new Float64Array(rawHi - rawLo);
  for (let i = 0; i < volumeCache.length; i++) volumeCache[i] = driveVolume(drive, (rawLo + i) / GRID_HZ);

  const out = new Float32Array(BLOCK * P * FIELDS);
  const linkOut = new Float32Array(BLOCK * L * 3);
  const ampS: Float64Array[] = [];
  const ripple0: Float64Array[] = [];
  const masks: Uint16Array[] = [];
  const tmp = new Float64Array(n);
  const times = new Float64Array(n);
  for (let k = 0; k < n; k++) times[k] = (g0 + k) / GRID_HZ;

  // offsets accumulated per part (motion) and per link; halo EMA needs positions = base + Σ link + motion
  const dx: Float64Array[] = [];
  const dy: Float64Array[] = [];

  for (let p = 0; p < P; p++) {
    const part = events.parts[p];
    const rr = rawPart(part, drive, rawLo, rawHi, volumeCache);
    const pick = <T extends Float64Array | Uint16Array>(arr: T, ctor: { new (n: number): T }): T => {
      const o = new ctor(n);
      for (let k = 0; k < n; k++) o[k] = arr[src[k] - rawLo];
      return o;
    };
    const amp = pick(rr.amp, Float64Array);
    const pw = pick(rr.pw, Float64Array);
    const w = pick(rr.w, Float64Array);
    const attack = pick(rr.attack, Float64Array);
    const sustain = pick(rr.sustain, Float64Array);
    const vibrato = pick(rr.vibrato, Float64Array);
    const tremolo = pick(rr.tremolo, Float64Array);
    const pizz = pick(rr.pizz, Float64Array);
    const dw = pick(rr.dw, Float64Array);
    const ampUraw = pick(rr.ampU, Float64Array);
    masks.push(pick(rr.mask, Uint16Array));

    // pitch: weighted mean, else the median register; carried through rests (restarting at the transport start)
    const pitch = new Float64Array(n);
    for (let k = 0; k < n; k++) pitch[k] = w[k] > 0.01 ? pw[k] / w[k] : part.median;
    let carry: number | null = g0 > 0 ? carriedPitchBefore(part, drive, g0) : null;
    if (g0 > 0 && carry === null) carry = part.median;
    for (let k = 0; k < n; k++) {
      const g = g0 + k;
      if (g === 0 || (k === 0 && carry === null)) continue;
      if (w[k] < 0.05) pitch[k] = k === 0 ? (carry as number) : pitch[k - 1];
    }
    // before the transport start the smoothing input is the mirror of the carried track (scipy "reflect")
    for (let k = 0; k < n && g0 + k < 0; k++) pitch[k] = pitch[-(g0 + k) - 1 - g0];
    const span = Math.max(12, part.hi - part.lo);
    for (let k = 0; k < n; k++) tmp[k] = Math.min(1, Math.max(0, (pitch[k] - part.lo) / span));
    const normalized = gaussianInterior(tmp, 0.06 * GRID_HZ, 0, n);
    const pitchS = gaussianInterior(pitch, 0.06 * GRID_HZ, 0, n);
    // written dynamic of what sounds, held through rests so a color doesn't jump when a note ends
    const dynRaw = new Float64Array(n);
    for (let k = 0; k < n; k++) dynRaw[k] = w[k] > 0.01 ? dw[k] / w[k] : k > 0 ? dynRaw[k - 1] : 0.58;
    const dynS = gaussianInterior(dynRaw, 0.1 * GRID_HZ, 0, n);
    const aU = gaussianInterior(ampUraw, 0.045 * GRID_HZ, 0, n);
    const vU = gaussianInterior(aU, 0.16 * GRID_HZ, 0, n);
    const a = gaussianInterior(amp, 0.045 * GRID_HZ, 0, n);
    const att = gaussianInterior(attack, 0.018 * GRID_HZ, 0, n);
    const vol = gaussianInterior(a, 0.16 * GRID_HZ, 0, n);
    const sus = gaussianInterior(sustain, 0.07 * GRID_HZ, 0, n);
    const vib = gaussianInterior(vibrato, 0.03 * GRID_HZ, 0, n);
    ampS.push(a);

    // ripple age of the latest onset (links' "shared" term)
    const r0 = new Float64Array(n);
    const on = part.onsets;
    for (let k = 0; k < n; k++) {
      const t = times[k] < 0 ? (src[k] / GRID_HZ) : times[k];
      // onsets <= t (searchsorted right)
      let lo = 0;
      let hi = on.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (on[mid] <= t) lo = mid + 1;
        else hi = mid;
      }
      r0[k] = lo >= 1 ? t - on[lo - 1] : 9;
    }
    ripple0.push(r0);

    // motion offsets at motion = 1 (scene.py 291–304)
    const ox = new Float64Array(n);
    const oy = new Float64Array(n);
    const i = part.index;
    for (let k = 0; k < n; k++) {
      const t = times[k];
      const ph = t * (5.05 + i * 0.07) * 2 * Math.PI + i;
      ox[k] = 1.8 * vib[k] * Math.sin(ph) + a[k] * (3.5 * sus[k] * Math.sin(t * 1.35 + i * 0.8) + 2.6 * att[k] * Math.cos(i * 1.1));
      oy[k] = 0.9 * vib[k] * Math.sin(ph + 1.3) + a[k] * (3 * sus[k] * Math.cos(t * 1.1 + i * 0.7) - 5.5 * att[k]);
    }
    dx.push(ox);
    dy.push(oy);

    for (let s = 0; s < BLOCK; s++) {
      const k = s + LEFT;
      const o = (s * P + p) * FIELDS;
      const ampC = Math.min(1, Math.max(0, a[k]));
      const rshape = (1.17 - 0.37 * normalized[k]) * (1 + 0.1 * att[k] - 0.08 * pizz[k]);
      // same operation order as scene.py, so the default path stays bit-identical
      const radiusPre = Math.max(17, (24 + 34 * Math.sqrt(ampC)) * (1.17 - 0.37 * normalized[k]) * (1 + 0.1 * att[k] - 0.08 * pizz[k]));
      const v = vol[k];
      out[o + F.radiusPre] = radiusPre * factor;
      out[o + F.opacity] = Math.min(1, Math.max(REST_OPACITY, REST_OPACITY + (1 - REST_OPACITY) * a[k]));
      out[o + F.halo] = (66 + 50 * Math.sqrt(Math.min(1, Math.max(0, v)))) * (1.43 + 0.12 * v) * factor;
      out[o + F.volume] = v;
      out[o + F.attack] = att[k];
      out[o + F.sustain] = sus[k];
      out[o + F.vibrato] = vib[k];
      out[o + F.tremolo] = tremolo[k];
      out[o + F.amp] = a[k];
      out[o + F.dx] = ox[k];
      out[o + F.dy] = oy[k];
      out[o + F.pitch] = pitchS[k];
      out[o + F.dyn] = dynS[k];
      out[o + F.ampU] = aU[k];
      out[o + F.volU] = vU[k];
      out[o + F.rshape] = rshape;
    }
  }

  // links: harmonic agreement of neighboring string parts (scene.py 273–290)
  const SHIFTS = [0, 3, 4, 5, 7, 8, 9];
  const linkS: Float64Array[] = [];
  const linkStrength: Float64Array[] = [];
  for (let j = 0; j < L; j++) {
    const [pa, pb] = events.links[j];
    const raw = new Float64Array(n);
    const ma = masks[pa];
    const mb = masks[pb];
    for (let k = 0; k < n; k++) {
      const b = mb[k];
      let hit = 0;
      for (const sh of SHIFTS) {
        const rot = sh === 0 ? b : ((b << sh) | (b >> (12 - sh))) & 4095;
        if (ma[k] & rot) {
          hit = 1;
          break;
        }
      }
      raw[k] = hit;
    }
    const strength = gaussianInterior(raw, 0.2 * GRID_HZ, 0, n);
    const s = new Float64Array(n);
    for (let k = 0; k < n; k++) {
      const shared = Math.exp(-Math.abs(ripple0[pa][k] - ripple0[pb][k]) / 0.12);
      s[k] = 0.025 * strength[k] * shared;
    }
    linkS.push(s);
    linkStrength.push(strength);
  }

  // halo lag: EMA of each term (positions are linear in them), warmed up inside the left margin
  const ema = (x: Float64Array): Float64Array => {
    const y = new Float64Array(n);
    const start = LEFT - WARMUP;
    y[start] = x[start];
    for (let k = start + 1; k < n; k++) {
      y[k] = g0 + k === 0 ? x[k] : y[k - 1] + HALO_ALPHA * (x[k] - y[k - 1]);
    }
    return y;
  };
  for (let p = 0; p < P; p++) {
    const hx = ema(dx[p]);
    const hy = ema(dy[p]);
    const al = ema(ampS[p]);
    for (let s = 0; s < BLOCK; s++) {
      const o = (s * P + p) * FIELDS;
      out[o + F.hx] = hx[s + LEFT];
      out[o + F.hy] = hy[s + LEFT];
      out[o + F.ampLag] = al[s + LEFT];
    }
  }
  for (let j = 0; j < L; j++) {
    const h = ema(linkS[j]);
    for (let s = 0; s < BLOCK; s++) {
      linkOut[(s * L + j) * 3] = linkS[j][s + LEFT];
      linkOut[(s * L + j) * 3 + 1] = h[s + LEFT];
      linkOut[(s * L + j) * 3 + 2] = linkStrength[j][s + LEFT];
    }
  }

  // tint weights: smooth(amp_p / max(Σ amp, 1e-6), 0.35 s)
  const total = new Float64Array(n);
  for (let p = 0; p < P; p++) for (let k = 0; k < n; k++) total[k] += ampS[p][k];
  for (let p = 0; p < P; p++) {
    for (let k = 0; k < n; k++) tmp[k] = ampS[p][k] / Math.max(total[k], 1e-6);
    const wS = gaussianInterior(tmp, 0.35 * GRID_HZ, 0, n);
    for (let s = 0; s < BLOCK; s++) out[(s * P + p) * FIELDS + F.tintW] = wS[s + LEFT];
  }
  return { parts: out, links: linkOut };
}
