import type { InfoMap, Instrument, Note } from "@/shared/info-map";
import type { Dynamic } from "@/shared/dynamics";
import { SECTIONS, sectionForInstrumentName, type Section } from "@/shared/sections";
import { soundingTranspose } from "@/shared/score/transpose";

/**
 * Musical preparation for the Orchestra Glow scene: the info map's notes as
 * envelope events in the transport domain (recording seconds when a recording
 * is aligned, score seconds otherwise). Display edits never touch this.
 */

/** The library's musical families (scene.py). */
export type Family = "strings" | "woodwinds" | "brass" | "percussion" | "other";

const FAMILY_OF_SECTION: Record<Section, Family> = {
  Strings: "strings",
  Woodwinds: "woodwinds",
  Brass: "brass",
  Percussion: "percussion",
  Other: "other",
};

/**
 * Musical family of a part, from the section the parser derived at import
 * (`Instrument.section`: part name, MusicXML instrument-sound and MIDI program).
 * Display re-assignments (`DisplaySettings.sections`) are presentation only
 * and never change the envelopes. An unknown or missing section (legacy or
 * hand-edited info maps) falls back to the app's name keywords, then "other".
 * This is the app's classifier, not the library's `family()` regex: the two
 * agree on standard orchestral names but differ at the edges (the app puts
 * harp and keyboards in Other and celesta/mallets in Percussion; the library
 * sends unknown names to "other" via MIDI program only).
 */
export function familyOf(inst: Pick<Instrument, "section" | "name">): Family {
  const s = inst.section as Section | undefined;
  if (s && (SECTIONS as readonly string[]).includes(s)) return FAMILY_OF_SECTION[s];
  return FAMILY_OF_SECTION[sectionForInstrumentName(inst.name ?? "")] ?? "other";
}

/** Library dynamic scalars (score.py DYNAMICS) for the app's written ladder. */
export const LIBRARY_DYNAMIC: Record<Dynamic, number> = {
  pp: 0.21,
  p: 0.32,
  mp: 0.43,
  mf: 0.58,
  f: 0.74,
  ff: 0.9,
  fff: 1.0,
};

export const RELEASE: Record<Family, number> = { strings: 0.23, woodwinds: 0.17, brass: 0.17, percussion: 0.58, other: 0.17 };
export const VIBRATO_BASE: Record<Family, number> = { strings: 0.95, woodwinds: 0.42, brass: 0.06, percussion: 0, other: 0 };

export interface GlowNote {
  /** transport seconds */
  start: number;
  end: number;
  /** library dynamic scalar with hairpins applied */
  dyn: number;
  /** written dynamic (labels) */
  dynamic: Dynamic;
  /** sounding MIDI pitch; null for unpitched percussion */
  pitch: number | null;
  legato: boolean;
  staccato: boolean;
  accent: boolean;
  pizz: boolean;
  tremolo: boolean;
  /** end of the envelope's support: end + 6 × release (scene.py) */
  tail: number;
}

export interface GlowPart {
  id: string;
  /** index in the info map (canonical order, before visibility filtering) */
  index: number;
  family: Family;
  release: number;
  notes: GlowNote[];
  /** running max of `tail` over notes[0..i], for overlap queries */
  maxTail: Float64Array;
  /** unique onset times, ascending (rounded to 1 µs like scene.py) */
  onsets: Float64Array;
  /** 8th / 92nd percentile and median of sounding pitches (40/80/60 without pitched notes) */
  lo: number;
  hi: number;
  median: number;
}

export interface GlowEvents {
  parts: GlowPart[];
  /** string-family neighbor pairs, by part index (scene.py: first two and last) */
  links: Array<[number, number]>;
  /** transport domain the note times are in */
  domain: "recording" | "score";
}

/** Map a score time to the transport clock (identity for score-domain playback). */
export type ToTransport = (scoreSec: number) => number;

const LEGATO = new Set(["Slur", "Legato"]);

/**
 * Build the events. `toTransport` maps score seconds to the transport (the
 * applied recording alignment, or identity for generated/score-only playback).
 * Notes are the info map's individual polyphonic notes with tie-merged durations.
 */
export function prepareEvents(infoMap: InfoMap, toTransport: ToTransport | null): GlowEvents {
  const map = toTransport ?? ((t: number) => t);
  const expression = infoMap.timing?.expression ?? [];
  const parts = infoMap.instruments.map((inst, index) => {
    const family = familyOf(inst);
    const release = RELEASE[family];
    const shift = soundingTranspose(inst);
    const hairpins = expression.filter((e) => e.part === inst.id).flatMap((e) => e.hairpins);
    const notes: GlowNote[] = [];
    const pitches: number[] = [];
    for (const n of inst.notes) {
      const st = map(n.time);
      const en = map(n.time + n.duration);
      // scene.py skips notes that ended more than 2 s before the transport starts
      if (!(en - st > 0) || !Number.isFinite(st) || en < -2) continue;
      const pitch = soundingPitch(n, shift);
      if (pitch !== null) pitches.push(pitch);
      let dyn = LIBRARY_DYNAMIC[n.dynamics] ?? 0.58;
      for (const h of hairpins) {
        if (h.end > h.start && n.time >= h.start && n.time <= h.end) dyn *= 1 + (h.crescendo ? 0.23 : -0.25) * ((n.time - h.start) / (h.end - h.start));
      }
      const mark = n.styleMarking;
      notes.push({
        start: st,
        end: en,
        dyn,
        dynamic: n.dynamics,
        pitch,
        legato: mark !== null && LEGATO.has(mark),
        staccato: mark === "Staccato",
        accent: mark === "Accent" || mark === "Marcato",
        pizz: mark === "Pizzicato",
        tremolo: mark === "Tremolo",
        tail: en + release * 6,
      });
    }
    notes.sort((a, b) => a.start - b.start || a.end - b.end);
    const maxTail = new Float64Array(notes.length);
    let m = -Infinity;
    notes.forEach((n, i) => (maxTail[i] = m = Math.max(m, n.tail)));
    const onsets = Float64Array.from(new Set(notes.map((n) => Math.round(n.start * 1e6) / 1e6))).sort();
    const sorted = pitches.slice().sort((a, b) => a - b);
    const [lo, hi, median] = sorted.length ? [percentile(sorted, 8), percentile(sorted, 92), percentile(sorted, 50)] : [40, 80, 60];
    return { id: inst.id, index, family, release, notes, maxTail, onsets, lo, hi, median } satisfies GlowPart;
  });
  const strings = parts.filter((p) => p.family === "strings").map((p) => p.index);
  let links: Array<[number, number]> = [];
  for (let i = 0; i + 1 < strings.length; i++) links.push([strings[i], strings[i + 1]]);
  if (links.length > 3) links = [links[0], links[1], links[links.length - 1]];
  return { parts, links, domain: toTransport ? "recording" : "score" };
}

/** Sounding pitch, or null for unpitched placeholders (they never enter pitch or harmony). */
export function soundingPitch(n: Pick<Note, "pitch" | "unpitched">, shift: number): number | null {
  if (n.unpitched) return null;
  return n.pitch + shift;
}

/** numpy.percentile with linear interpolation, on sorted values. */
export function percentile(sorted: ArrayLike<number>, q: number): number {
  const n = sorted.length;
  if (n === 0) return NaN;
  const pos = ((n - 1) * q) / 100;
  const i = Math.floor(pos);
  const f = pos - i;
  return i + 1 < n ? sorted[i] + (sorted[i + 1] - sorted[i]) * f : sorted[n - 1];
}

/** Indexes of notes whose support [start, tail) overlaps [a, b]. Ascending by start. */
export function notesOverlapping(part: GlowPart, a: number, b: number): number[] {
  const notes = part.notes;
  // last note with start <= b
  let lo = 0;
  let hi = notes.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (notes[mid].start <= b) lo = mid + 1;
    else hi = mid;
  }
  const out: number[] = [];
  for (let j = lo - 1; j >= 0; j--) {
    if (part.maxTail[j] < a) break;
    if (notes[j].tail >= a) out.push(j);
  }
  return out.reverse();
}
