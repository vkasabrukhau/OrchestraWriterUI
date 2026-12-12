/**
 * Fuzzy pattern search over melodic lines: approximate string matching (edit
 * distance with a free start in the text) on interval/rhythm tokens.
 *
 * Costs per token, chosen so musically close variants stay cheap:
 *   interval   same 0 · ±1 semitone 0.25 (a major third answered by a minor
 *              third in a sequence) · same direction, further off 0.25/semitone
 *              up to 0.8 · different direction (contour change) 1
 *   rhythm     0.35 per octave of IOI-ratio difference, up to 0.5
 *   insert or delete a note: 1
 * similarity = 1 − cost / pattern length.
 *
 * Short patterns get a smaller error budget: three steps at 80% would allow
 * a wrong interval in every step and match nearly anything, so patterns
 * under SHORT_PATTERN steps scale the budget down with their length.
 */
import type { InfoMap } from "../info-map";
import type { Segment } from "./tokens";
import type { MotifOccurrence, MotifStatus, MotifToken } from "./types";

export const INDEL_COST = 1;
export const SHORT_PATTERN = 6;

/** Total cost a match of `n` steps may have at this similarity threshold. */
export function costBudget(n: number, threshold: number): number {
  return (1 - threshold) * n * Math.min(1, n / SHORT_PATTERN) + 1e-9;
}

export function intervalCost(a: number, b: number): number {
  const d = Math.abs(a - b);
  if (d === 0) return 0;
  if (d === 1) return 0.25;
  if (Math.sign(a) !== Math.sign(b)) return 1;
  return Math.min(0.8, 0.25 * d);
}

export function rhythmCost(a: number, b: number): number {
  return Math.min(0.5, 0.35 * Math.abs(a - b));
}

function stepCost(q: MotifToken, t: MotifToken, withRhythm: boolean): number {
  return intervalCost(q.interval, t.interval) + (withRhythm ? rhythmCost(q.rhythm, t.rhythm) : 0);
}

/** A match of the query in one segment: tokens [start, end), i.e. notes start..end. */
export interface MatchSpan {
  segment: Segment;
  start: number;
  end: number;
  cost: number;
  similarity: number;
}

/**
 * Every non-overlapping match of `query` in `segment` with similarity ≥
 * threshold, best first within each overlapping cluster.
 */
export function searchSegment(segment: Segment, query: MotifToken[], threshold: number): MatchSpan[] {
  return searchTokens(segment.tokens, query, threshold).map((s) => ({ segment, ...s }));
}

/** Matches of `query` inside a token sequence (see searchSegment). */
export function searchTokens(text: MotifToken[], query: MotifToken[], threshold: number): Omit<MatchSpan, "segment">[] {
  const n = query.length;
  const m = text.length;
  if (n === 0 || m === 0) return [];
  const budget = costBudget(n, threshold);

  // two DP rows over text positions; start[] tracks where each alignment began
  let prevCost = new Float64Array(m + 1); // row i - 1
  let prevStart = new Int32Array(m + 1);
  let curCost = new Float64Array(m + 1);
  let curStart = new Int32Array(m + 1);
  for (let j = 0; j <= m; j++) {
    prevCost[j] = 0;
    prevStart[j] = j;
  }
  for (let i = 1; i <= n; i++) {
    curCost[0] = i * INDEL_COST;
    curStart[0] = 0;
    const q = query[i - 1];
    for (let j = 1; j <= m; j++) {
      const sub = prevCost[j - 1] + stepCost(q, text[j - 1], i > 1 && prevStart[j - 1] < j - 1);
      const del = prevCost[j] + INDEL_COST; // query note missing from the text
      const ins = curCost[j - 1] + INDEL_COST; // extra note in the text
      if (sub <= del && sub <= ins) {
        curCost[j] = sub;
        curStart[j] = prevStart[j - 1];
      } else if (del <= ins) {
        curCost[j] = del;
        curStart[j] = prevStart[j];
      } else {
        curCost[j] = ins;
        curStart[j] = curStart[j - 1];
      }
    }
    [prevCost, curCost] = [curCost, prevCost];
    [prevStart, curStart] = [curStart, prevStart];
  }

  const candidates: Omit<MatchSpan, "segment">[] = [];
  for (let j = 1; j <= m; j++) {
    const cost = prevCost[j];
    const start = prevStart[j];
    if (cost <= budget && j > start) {
      candidates.push({ start, end: j, cost, similarity: Math.max(0, 1 - cost / n) });
    }
  }
  candidates.sort((a, b) => a.cost - b.cost || b.end - b.start - (a.end - a.start) || a.start - b.start);
  const chosen: Omit<MatchSpan, "segment">[] = [];
  for (const c of candidates) {
    if (chosen.some((o) => c.start < o.end && o.start < c.end)) continue;
    chosen.push(c);
  }
  return chosen.sort((a, b) => a.start - b.start);
}

export function searchSegments(segments: Segment[], query: MotifToken[], threshold: number): MatchSpan[] {
  return segments.flatMap((s) => searchSegment(s, query, threshold));
}

/** True when the shorter pattern occurs (fuzzily) inside the longer one. */
export function containsPattern(a: MotifToken[], b: MotifToken[], threshold: number): boolean {
  const [long, short] = a.length >= b.length ? [a, b] : [b, a];
  return searchTokens(long, short, threshold).length > 0;
}

/** Global edit-distance similarity of two patterns (0–1), for deduplicating motifs. */
export function tokenSimilarity(a: MotifToken[], b: MotifToken[]): number {
  const n = a.length;
  const m = b.length;
  if (n === 0 || m === 0) return n === m ? 1 : 0;
  let prev = new Float64Array(m + 1);
  let cur = new Float64Array(m + 1);
  for (let j = 0; j <= m; j++) prev[j] = j * INDEL_COST;
  for (let i = 1; i <= n; i++) {
    cur[0] = i * INDEL_COST;
    for (let j = 1; j <= m; j++) {
      cur[j] = Math.min(
        prev[j - 1] + stepCost(a[i - 1], b[j - 1], i > 1 && j > 1),
        prev[j] + INDEL_COST,
        cur[j - 1] + INDEL_COST,
      );
    }
    [prev, cur] = [cur, prev];
  }
  return Math.max(0, 1 - prev[m] / Math.max(n, m));
}

export function occurrenceFromSpan(span: MatchSpan, referencePitch: number, status: MotifStatus): MotifOccurrence {
  const { segment, start, end } = span;
  const notes = segment.notes.slice(start, end + 1);
  const first = notes[0];
  const last = notes[notes.length - 1];
  return {
    id: `${segment.partId}.${segment.staff}:${first.index}`,
    partId: segment.partId,
    staff: segment.staff,
    noteIndices: notes.map((n) => n.index),
    startTime: first.time,
    endTime: last.time + last.duration,
    startMeasure: first.measure,
    endMeasure: last.measure,
    transposition: first.pitch - referencePitch,
    similarity: Math.round(span.similarity * 1000) / 1000,
    statementId: "",
    status,
  };
}

/**
 * Sort occurrences (time, then score order) and group the ones that start
 * together into statements: a doubling in several parts is one statement.
 * Mutates and returns the array.
 */
export function groupStatements(occurrences: MotifOccurrence[], infoMap: InfoMap): MotifOccurrence[] {
  const order = new Map(infoMap.instruments.map((inst, i) => [inst.id, i]));
  occurrences.sort(
    (a, b) => a.startTime - b.startTime || (order.get(a.partId) ?? 0) - (order.get(b.partId) ?? 0) || a.staff - b.staff,
  );
  let statement = 0;
  let anchor: MotifOccurrence | null = null;
  for (const occ of occurrences) {
    const tol = anchor
      ? Math.max(0.05, 0.25 * Math.min(anchor.endTime - anchor.startTime, occ.endTime - occ.startTime))
      : 0;
    if (!anchor || occ.startTime - anchor.startTime > tol) {
      statement++;
      anchor = occ;
    }
    occ.statementId = `s${statement}`;
  }
  return occurrences;
}
