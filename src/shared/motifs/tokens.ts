/**
 * Melodic lines and tokens: the representation every motif search runs on.
 *
 * Each part's staff becomes one melodic line: the top sounding note at each
 * onset (skyline), with grace notes and unpitched percussion left out. A line
 * is split into segments at long rests, so no pattern spans a silence. Each
 * segment becomes a sequence of tokens (interval, rhythm ratio), see
 * MotifToken.
 */
import type { InfoMap } from "../info-map";
import type { Section } from "../sections";
import type { MotifToken } from "./types";

export interface LineNote {
  /** index into Instrument.notes */
  index: number;
  time: number;
  duration: number;
  /** sounding MIDI pitch */
  pitch: number;
  measure: number;
}

/** A stretch of one staff's melodic line with no long rest inside. */
export interface Segment {
  partId: string;
  /** position of the part in InfoMap.instruments, for stable ordering */
  partIndex: number;
  staff: number;
  section: Section;
  notes: LineNote[];
  /** tokens[k] is the step from notes[k] to notes[k + 1] */
  tokens: MotifToken[];
}

/** A rest longer than this (score seconds) ends a segment. */
export const SEGMENT_REST_SEC = 3;
/** Onsets closer than this (seconds) count as one chord. */
const ONSET_EPS = 1e-3;

/** Musical IOI ratios a step can snap to, as log2 values: 1/8 … 8. */
const RHYTHM_SNAPS = [1 / 8, 1 / 6, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4, 1, 4 / 3, 3 / 2, 2, 3, 4, 6, 8].map(Math.log2);

/** log2 of an IOI ratio, snapped to the nearest musical ratio and rounded for stable keys. */
export function snapRhythm(ratio: number): number {
  if (!(ratio > 0) || !Number.isFinite(ratio)) return 0;
  const l = Math.log2(ratio);
  let best = RHYTHM_SNAPS[0];
  for (const s of RHYTHM_SNAPS) if (Math.abs(s - l) < Math.abs(best - l)) best = s;
  return Math.round(best * 1000) / 1000;
}

export function buildSegments(infoMap: InfoMap): Segment[] {
  const segments: Segment[] = [];
  infoMap.instruments.forEach((inst, partIndex) => {
    const transpose = inst.transpose ?? 0;
    const byStaff = new Map<number, LineNote[]>();
    inst.notes.forEach((n, index) => {
      if (n.unpitched || !(n.duration > 0)) return;
      const staff = n.staff ?? 1;
      let list = byStaff.get(staff);
      if (!list) byStaff.set(staff, (list = []));
      list.push({ index, time: n.time, duration: n.duration, pitch: n.pitch + transpose, measure: n.measure });
    });
    for (const staff of [...byStaff.keys()].sort((a, b) => a - b)) {
      const line = skyline(byStaff.get(staff)!);
      for (const notes of splitAtRests(line)) {
        if (notes.length < 2) continue;
        segments.push({ partId: inst.id, partIndex, staff, section: inst.section, notes, tokens: tokenize(notes) });
      }
    }
  });
  return segments;
}

/** Top note at each onset. */
function skyline(notes: LineNote[]): LineNote[] {
  const sorted = [...notes].sort((a, b) => a.time - b.time || b.pitch - a.pitch || a.index - b.index);
  const out: LineNote[] = [];
  for (const n of sorted) {
    const last = out[out.length - 1];
    if (last && Math.abs(n.time - last.time) < ONSET_EPS) continue; // lower note of a chord
    out.push(n);
  }
  return out;
}

function splitAtRests(line: LineNote[]): LineNote[][] {
  const parts: LineNote[][] = [];
  let cur: LineNote[] = [];
  for (const n of line) {
    const prev = cur[cur.length - 1];
    if (prev && n.time - (prev.time + prev.duration) > SEGMENT_REST_SEC) {
      parts.push(cur);
      cur = [];
    }
    cur.push(n);
  }
  if (cur.length) parts.push(cur);
  return parts;
}

export function tokenize(notes: Array<{ time: number; pitch: number }>): MotifToken[] {
  const tokens: MotifToken[] = [];
  for (let k = 0; k + 1 < notes.length; k++) {
    const ioi = notes[k + 1].time - notes[k].time;
    const prevIoi = k > 0 ? notes[k].time - notes[k - 1].time : ioi;
    tokens.push({ interval: notes[k + 1].pitch - notes[k].pitch, rhythm: k > 0 ? snapRhythm(ioi / prevIoi) : 0 });
  }
  return tokens;
}

/**
 * Canonical text of a pattern: intervals, then the rhythm ratios after the
 * first (the first token's ratio points outside the pattern).
 */
export function signatureOf(tokens: MotifToken[]): string {
  return `${tokens.map((t) => t.interval).join(",")}|${tokens
    .slice(1)
    .map((t) => t.rhythm)
    .join(",")}`;
}

/** tokens[start, start + len) as a stand-alone pattern: the first ratio, which points outside, is zeroed. */
export function patternAt(tokens: MotifToken[], start: number, len: number): MotifToken[] {
  return tokens.slice(start, start + len).map((t, i) => (i === 0 ? { ...t, rhythm: 0 } : t));
}

/** Hash key of tokens[start, start + len) of a segment (same text as signatureOf). */
export function keyAt(tokens: MotifToken[], start: number, len: number): string {
  return signatureOf(tokens.slice(start, start + len));
}
