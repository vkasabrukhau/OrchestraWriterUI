/**
 * Motif map: recurring melodic/rhythmic figures found in the info map, with
 * every place they occur and which parts play them. Produced by the motif
 * engine (ADR 0027), read by the visualizer. Times are score seconds, like the
 * info map, so the sync function maps them to the recording the same way it
 * maps notes.
 */

export type MotifSource = "auto" | "user";

/**
 * suggested: found by discovery, not yet reviewed.
 * accepted: kept by the user (user-made motifs start accepted).
 * rejected: deleted by the user; kept so a re-run doesn't suggest it again.
 */
export type MotifStatus = "suggested" | "accepted" | "rejected";

/**
 * One step between consecutive notes of a melodic line: the pitch interval and
 * the onset-to-onset time (IOI) from one note to the next. A pattern of n
 * tokens covers n + 1 notes. Patterns compare intervals (transposition-
 * invariant) and IOI *ratios* between neighbouring steps (tempo-invariant, so
 * augmentation and diminution still match).
 */
export interface MotifToken {
  /** semitones from the step's first note to its second (sounding pitch) */
  interval: number;
  /**
   * log2 of this step's IOI over the previous step's IOI, snapped to musical
   * ratios (1/4 … 4). Ignored on a pattern's first token, which has no
   * previous step inside the pattern.
   */
  rhythm: number;
}

export interface MotifOccurrence {
  /** `${partId}.${staff}:${first note index}`, stable across runs */
  id: string;
  /** Instrument.id */
  partId: string;
  /** staff within the part (1 when the part has one staff) */
  staff: number;
  /** indices into Instrument.notes of the melodic notes matched, in order */
  noteIndices: number[];
  /** score seconds: onset of the first matched note */
  startTime: number;
  /** score seconds: end of the last matched note */
  endTime: number;
  startMeasure: number;
  endMeasure: number;
  /** semitones from the motif's reference statement (octave doublings differ by 12) */
  transposition: number;
  /** 0–1, 1 = same intervals and rhythm as the motif */
  similarity: number;
  /** occurrences that start together (doublings) share a statement id */
  statementId: string;
  status: MotifStatus;
}

export interface Motif {
  id: string;
  /** "Motif A"; the user can rename it */
  name: string;
  source: MotifSource;
  /** canonical text of the token pattern; identifies the motif across runs */
  signature: string;
  tokens: MotifToken[];
  /** sounding MIDI pitch of the reference statement's first note */
  referencePitch: number;
  status: MotifStatus;
  /** sorted by startTime, then part order */
  occurrences: MotifOccurrence[];
}

export interface MotifSearchParams {
  /** minimum similarity (0–1) for a fuzzy match */
  threshold: number;
  /** shortest pattern discovery reports, in notes */
  minNotes: number;
  /** longest pattern discovery grows to, in notes */
  maxNotes: number;
  /** a pattern must start at this many distinct times (doublings count once) */
  minStatements: number;
  /** how many suggestions discovery returns */
  maxSuggestions: number;
}

export interface MotifMap {
  version: 1;
  motifs: Motif[];
  params: MotifSearchParams;
}

export const DEFAULT_MOTIF_PARAMS: MotifSearchParams = {
  threshold: 0.8,
  minNotes: 5,
  maxNotes: 17,
  minStatements: 3,
  maxSuggestions: 8,
};

export function emptyMotifMap(params: Partial<MotifSearchParams> = {}): MotifMap {
  return { version: 1, motifs: [], params: { ...DEFAULT_MOTIF_PARAMS, ...params } };
}
