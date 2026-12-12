/**
 * Automatic motif discovery (ADR 0035). Deterministic, no training data:
 *
 * 1. Count every exact token n-gram of `minNotes` notes across all lines.
 *    Statements are counted by distinct start time, so a doubling in five
 *    parts counts once.
 * 2. Grow each repeated n-gram one token at a time while it keeps enough
 *    statements; report it where it stops growing (a maximal repeat).
 * 3. Drop trivial figures: scale runs, periodic figures (trills, Alberti,
 *    ostinati), back-and-forth accompaniment, patterns that overlap
 *    themselves, low-variety patterns.
 * 4. Rank by distinctiveness × length × statements × spread across parts.
 * 5. Drop patterns that are fragments of a better-ranked one, expand the
 *    rest with the fuzzy search (so sequences and varied returns count too),
 *    then drop motifs that cover the same passages.
 */
import type { InfoMap } from "../info-map";
import { containsPattern, groupStatements, occurrenceFromSpan, searchSegments } from "./match";
import { buildSegments, keyAt, patternAt, signatureOf, type Segment } from "./tokens";
import { DEFAULT_MOTIF_PARAMS, type Motif, type MotifSearchParams, type MotifToken } from "./types";

interface Occ {
  seg: number;
  start: number;
}

interface Candidate {
  tokens: MotifToken[];
  occs: Occ[];
  statements: number;
  score: number;
}

/** Minimum interval entropy (bits) for a pattern to count as a motif. */
const MIN_INTERVAL_ENTROPY = 1;
/** Share of back-and-forth steps (accompaniment zigzags, tremolos, trills) above which a pattern is dropped. */
const MAX_OSCILLATION = 0.6;
/** Share of occurrences that may overlap another occurrence of the same pattern. */
const MAX_SELF_OVERLAP = 0.3;
/** Two motifs whose occurrences overlap this much are the same motif. */
const SAME_PASSAGES = 0.5;

export interface DiscoverOptions {
  /** patterns to leave out (accepted, user-made or rejected motifs already in the map) */
  exclude?: MotifToken[][];
  /** reuse segments built for this info map */
  segments?: Segment[];
}

export function discoverMotifs(
  infoMap: InfoMap,
  params: Partial<MotifSearchParams> = {},
  options: DiscoverOptions = {},
): Motif[] {
  const p = { ...DEFAULT_MOTIF_PARAMS, ...params };
  const segments = options.segments ?? buildSegments(infoMap);
  const exclude = options.exclude ?? [];
  const minLen = Math.max(2, p.minNotes - 1);
  const maxLen = Math.max(minLen, p.maxNotes - 1);

  const candidates = findRepeats(segments, minLen, maxLen, p.minStatements)
    .filter((c) => !isTrivial(c))
    .sort((a, b) => b.score - a.score || firstTime(a, segments) - firstTime(b, segments));

  // pick distinct seeds before the (costlier) fuzzy expansion
  const seeds: Candidate[] = [];
  for (const c of candidates) {
    if (seeds.length >= p.maxSuggestions * 3) break;
    // the same pattern, or a fragment of it (or it of a fragment), is one motif
    if (exclude.some((t) => containsPattern(t, c.tokens, p.threshold))) continue;
    if (seeds.some((s) => containsPattern(s.tokens, c.tokens, p.threshold))) continue;
    if (seeds.some((s) => overlapShare(c, s, segments) >= SAME_PASSAGES)) continue;
    seeds.push(c);
  }

  const motifs: Motif[] = [];
  const taken: Array<Array<{ seg: Segment; start: number; end: number }>> = [];
  for (const seed of seeds) {
    if (motifs.length >= p.maxSuggestions) break;
    const spans = searchSegments(segments, seed.tokens, p.threshold);
    const cover = spans.map((s) => ({ seg: s.segment, start: s.start, end: s.end }));
    if (taken.some((t) => spanOverlapShare(cover, t) >= SAME_PASSAGES)) continue;
    const ref = earliest(seed.occs, segments);
    const referencePitch = segments[ref.seg].notes[ref.start].pitch;
    const signature = signatureOf(seed.tokens);
    const occurrences = groupStatements(
      spans.map((s) => occurrenceFromSpan(s, referencePitch, "suggested")),
      infoMap,
    );
    taken.push(cover);
    motifs.push({
      id: `auto-${hash(signature)}`,
      name: "",
      source: "auto",
      signature,
      tokens: seed.tokens,
      referencePitch,
      status: "suggested",
      occurrences,
    });
  }
  return motifs;
}

// ---- 1–2: maximal exact repeats -------------------------------------------

function findRepeats(segments: Segment[], minLen: number, maxLen: number, minStatements: number): Candidate[] {
  const start = new Map<string, Occ[]>();
  segments.forEach((seg, s) => {
    for (let i = 0; i + minLen <= seg.tokens.length; i++) {
      const key = keyAt(seg.tokens, i, minLen);
      let list = start.get(key);
      if (!list) start.set(key, (list = []));
      list.push({ seg: s, start: i });
    }
  });

  const out: Candidate[] = [];
  const stack: Array<{ len: number; occs: Occ[] }> = [];
  for (const occs of start.values()) {
    if (countStatements(occs, segments) >= minStatements) stack.push({ len: minLen, occs });
  }
  while (stack.length) {
    const g = stack.pop()!;
    const statements = countStatements(g.occs, segments);
    let bestChild = 0;
    if (g.len < maxLen) {
      const children = new Map<string, Occ[]>();
      for (const o of g.occs) {
        const tok = segments[o.seg].tokens[o.start + g.len];
        if (!tok) continue;
        const key = `${tok.interval}/${tok.rhythm}`;
        let list = children.get(key);
        if (!list) children.set(key, (list = []));
        list.push(o);
      }
      for (const occs of children.values()) {
        const n = countStatements(occs, segments);
        bestChild = Math.max(bestChild, n);
        if (n >= minStatements) stack.push({ len: g.len + 1, occs });
      }
    }
    // a longer pattern keeps every statement: report that one instead
    if (bestChild === statements) continue;
    if (!isLeftMaximal(g.occs, segments)) continue;
    const first = g.occs[0];
    const tokens = patternAt(segments[first.seg].tokens, first.start, g.len);
    out.push({ tokens, occs: g.occs, statements, score: score(tokens, g.occs, statements, segments) });
  }
  return out;
}

/** False when every occurrence is preceded by the same step: the pattern starting one note earlier covers it. */
function isLeftMaximal(occs: Occ[], segments: Segment[]): boolean {
  let prev: string | null = null;
  for (const o of occs) {
    if (o.start === 0) return true;
    const t = segments[o.seg].tokens;
    const key = `${t[o.start - 1].interval}/${t[o.start].rhythm}`;
    if (prev === null) prev = key;
    else if (prev !== key) return true;
  }
  return false;
}

function countStatements(occs: Occ[], segments: Segment[]): number {
  const times = new Set<number>();
  for (const o of occs) times.add(Math.round(segments[o.seg].notes[o.start].time * 20));
  return times.size;
}

// ---- 3: trivial figures ---------------------------------------------------

function isTrivial(c: Candidate): boolean {
  const iv = c.tokens.map((t) => t.interval);
  if (iv.every((i) => i === 0)) return true;
  // scale or chromatic run
  if (iv.every((i) => i > 0 && i <= 2) || iv.every((i) => i < 0 && i >= -2)) return true;
  if (isPeriodic(c.tokens)) return true;
  if (oscillation(iv) >= MAX_OSCILLATION) return true;
  if (entropy(iv) < MIN_INTERVAL_ENTROPY) return true;
  return selfOverlap(c.occs, c.tokens.length) > MAX_SELF_OVERLAP;
}

/** Repeats itself with a period of at most half its length (trill, Alberti bass, ostinato). */
function isPeriodic(tokens: MotifToken[]): boolean {
  const n = tokens.length;
  for (let p = 1; p <= n / 2; p++) {
    let ok = true;
    for (let k = 0; k + p < n && ok; k++) {
      ok = tokens[k].interval === tokens[k + p].interval && (k === 0 || tokens[k].rhythm === tokens[k + p].rhythm);
    }
    if (ok) return true;
  }
  return false;
}

/**
 * Share of neighbouring steps that go out and come straight back (+7 −7,
 * +4 −3): oom-pah basses, broken-chord accompaniment, tremolos.
 */
function oscillation(iv: number[]): number {
  if (iv.length < 2) return 0;
  let back = 0;
  for (let k = 0; k + 1 < iv.length; k++) {
    if (iv[k] !== 0 && Math.sign(iv[k]) === -Math.sign(iv[k + 1]) && Math.abs(iv[k] + iv[k + 1]) <= 1) back++;
  }
  return back / (iv.length - 1);
}

/** Share of occurrences that overlap another occurrence on the same line. */
function selfOverlap(occs: Occ[], len: number): number {
  if (occs.length === 0) return 0;
  const bySeg = new Map<number, number[]>();
  for (const o of occs) {
    let list = bySeg.get(o.seg);
    if (!list) bySeg.set(o.seg, (list = []));
    list.push(o.start);
  }
  // occurrences share a length, so neighbours in start order are enough
  let overlapping = 0;
  for (const starts of bySeg.values()) {
    starts.sort((a, b) => a - b);
    for (let i = 0; i < starts.length; i++) {
      const prevClose = i > 0 && starts[i] - starts[i - 1] < len;
      const nextClose = i + 1 < starts.length && starts[i + 1] - starts[i] < len;
      if (prevClose || nextClose) overlapping++;
    }
  }
  return overlapping / occs.length;
}

// ---- 4: ranking -----------------------------------------------------------

function score(tokens: MotifToken[], occs: Occ[], statements: number, segments: Segment[]): number {
  const distinct = entropy(tokens.map((t) => t.interval)) + 0.5 * entropy(tokens.slice(1).map((t) => t.rhythm));
  const parts = new Set(occs.map((o) => segments[o.seg].partId)).size;
  return distinct * Math.sqrt(tokens.length) * Math.log2(1 + statements) * (1 + 0.1 * Math.min(parts - 1, 6));
}

function entropy(values: number[]): number {
  if (values.length === 0) return 0;
  const counts = new Map<number, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  let h = 0;
  for (const c of counts.values()) {
    const p = c / values.length;
    h -= p * Math.log2(p);
  }
  return h;
}

// ---- 5: dedupe ------------------------------------------------------------

function overlapShare(c: Candidate, other: Candidate, segments: Segment[]): number {
  const spans = (x: Candidate) =>
    x.occs.map((o) => ({ seg: segments[o.seg], start: o.start, end: o.start + x.tokens.length }));
  return spanOverlapShare(spans(c), spans(other));
}

/** Share of spans in `a` that overlap some span of `b` on the same line. */
function spanOverlapShare(
  a: Array<{ seg: Segment; start: number; end: number }>,
  b: Array<{ seg: Segment; start: number; end: number }>,
): number {
  if (a.length === 0) return 0;
  let hit = 0;
  for (const x of a) if (b.some((y) => y.seg === x.seg && x.start < y.end && y.start < x.end)) hit++;
  return hit / a.length;
}

function earliest(occs: Occ[], segments: Segment[]): Occ {
  let best = occs[0];
  for (const o of occs) {
    const t = segments[o.seg].notes[o.start].time;
    const bt = segments[best.seg].notes[best.start].time;
    if (t < bt || (t === bt && segments[o.seg].partIndex < segments[best.seg].partIndex)) best = o;
  }
  return best;
}

function firstTime(c: Candidate, segments: Segment[]): number {
  const o = earliest(c.occs, segments);
  return segments[o.seg].notes[o.start].time;
}

/** FNV-1a, base 36: short stable ids from signatures. */
export function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}
