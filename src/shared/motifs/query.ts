/**
 * Query by example: the user highlights a passage in one part, and the engine
 * finds every place in the score that plays something similar.
 */
import type { InfoMap } from "../info-map";
import { hash } from "./discover";
import { groupStatements, occurrenceFromSpan, searchSegments } from "./match";
import { buildSegments, patternAt, signatureOf, type Segment } from "./tokens";
import { DEFAULT_MOTIF_PARAMS, type Motif } from "./types";

export interface MotifSelection {
  /** Instrument.id */
  partId: string;
  /** staff within the part; omitted = the staff with the most notes in range */
  staff?: number;
  /** score seconds, inclusive: notes starting in [startTime, endTime) are selected */
  startTime: number;
  endTime: number;
}

/** A selection covering whole bars `from`..`to` (1-based, playback order). */
export function selectionFromMeasures(
  infoMap: InfoMap,
  partId: string,
  from: number,
  to: number,
  staff?: number,
): MotifSelection | null {
  const first = infoMap.measures.find((m) => m.number === from);
  const last = infoMap.measures.find((m) => m.number === to);
  if (!first || !last || to < from) return null;
  return { partId, staff, startTime: first.startTime, endTime: last.startTime + last.duration };
}

/** The selected notes' melodic line, or null when fewer than 3 notes are selected. */
export function extractPattern(
  infoMap: InfoMap,
  selection: MotifSelection,
  segments: Segment[] = buildSegments(infoMap),
): { segment: Segment; start: number; end: number } | null {
  let best: { segment: Segment; start: number; end: number } | null = null;
  for (const segment of segments) {
    if (segment.partId !== selection.partId) continue;
    if (selection.staff !== undefined && segment.staff !== selection.staff) continue;
    const inside = segment.notes
      .map((n, i) => (n.time >= selection.startTime - 1e-6 && n.time < selection.endTime - 1e-6 ? i : -1))
      .filter((i) => i >= 0);
    if (inside.length === 0) continue;
    const start = inside[0];
    const end = inside[inside.length - 1];
    if (!best || end - start > best.end - best.start) best = { segment, start, end };
  }
  return best && best.end - best.start >= 2 ? best : null;
}

/**
 * A user motif from the selection with every similar passage in the score.
 * The selected passage is accepted; the other matches start as suggestions
 * for the user to keep or reject. Null when the selection has under 3 notes.
 */
export function findSimilar(
  infoMap: InfoMap,
  selection: MotifSelection,
  threshold = DEFAULT_MOTIF_PARAMS.threshold,
  segments: Segment[] = buildSegments(infoMap),
): Motif | null {
  const pattern = extractPattern(infoMap, selection, segments);
  if (!pattern) return null;
  const { segment, start, end } = pattern;
  const tokens = patternAt(segment.tokens, start, end - start);
  const referencePitch = segment.notes[start].pitch;
  const signature = signatureOf(tokens);

  const spans = searchSegments(segments, tokens, threshold);
  // the selection itself is always an occurrence, even when the search split it
  const isSelf = (s: (typeof spans)[number]) => s.segment === segment && s.start < end && start < s.end;
  const others = spans.filter((s) => !isSelf(s));
  const self = { segment, start, end, cost: 0, similarity: 1 };
  const occurrences = groupStatements(
    [
      occurrenceFromSpan(self, referencePitch, "accepted"),
      ...others.map((s) => occurrenceFromSpan(s, referencePitch, "suggested")),
    ],
    infoMap,
  );
  const first = segment.notes[start];
  return {
    id: `user-${hash(`${signature}@${segment.partId}.${segment.staff}:${first.index}`)}`,
    name: "",
    source: "user",
    signature,
    tokens,
    referencePitch,
    status: "accepted",
    occurrences,
  };
}
