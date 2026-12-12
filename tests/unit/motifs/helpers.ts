import type { InfoMap, Instrument, Note } from "@/shared/info-map";
import type { Section } from "@/shared/sections";

/** [pitch, onset (s), duration (s), staff?] — at 60 bpm one beat is one second */
export type N = [number, number, number, number?];

export interface PartSpec {
  id: string;
  name?: string;
  section?: Section;
  transpose?: number;
  notes: N[];
  unpitched?: number[];
}

/** A 4/4 info map at 60 bpm (4 s bars) from hand-written notes. */
export function makeInfoMap(parts: PartSpec[]): InfoMap {
  const end = Math.max(4, ...parts.flatMap((p) => p.notes.map(([, t, d]) => t + d)));
  const bars = Math.ceil(end / 4);
  const measures = Array.from({ length: bars }, (_, i) => ({ number: i + 1, startTime: i * 4, duration: 4 }));
  const instruments: Instrument[] = parts.map((p) => ({
    id: p.id,
    name: p.name ?? p.id,
    shortName: p.name ?? p.id,
    section: p.section ?? "Strings",
    transpose: p.transpose,
    notes: p.notes.map(
      ([pitch, time, duration, staff], i): Note => ({
        time,
        duration,
        pitch,
        dynamics: "mf",
        styleMarking: null,
        measure: Math.floor(time / 4) + 1,
        ...(staff ? { staff } : {}),
        ...(p.unpitched?.includes(i) ? { unpitched: true as const } : {}),
      }),
    ),
  }));
  return { instruments, measures, duration: bars * 4, tempo: 60, timeSignature: "4/4", warnings: [] };
}

/** Lay a motif ([pitch offset, duration]) down at `start`, transposed to `root`, durations scaled by `stretch`. */
export function place(motif: Array<[number, number]>, root: number, start: number, stretch = 1): N[] {
  const out: N[] = [];
  let t = start;
  for (const [offset, dur] of motif) {
    out.push([root + offset, t, dur * stretch]);
    t += dur * stretch;
  }
  return out;
}

/** Deterministic filler: a random walk with varied rhythm (seeded LCG). */
export function filler(seed: number, root: number, start: number, length: number): N[] {
  let s = seed >>> 0;
  const rand = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
  const durs = [0.5, 1, 1, 1.5, 2];
  const out: N[] = [];
  let t = start;
  let pitch = root;
  while (t < start + length) {
    const d = durs[Math.floor(rand() * durs.length)];
    pitch += Math.floor(rand() * 11) - 5;
    pitch = Math.max(root - 12, Math.min(root + 12, pitch));
    out.push([pitch, t, d]);
    t += d;
  }
  return out;
}

/** The planted test motif: a leap, a turn and a long note (6 notes). */
export const MOTIF: Array<[number, number]> = [
  [0, 1],
  [7, 0.5],
  [5, 0.5],
  [4, 1],
  [9, 1],
  [2, 2],
];
