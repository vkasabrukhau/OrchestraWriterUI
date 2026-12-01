/**
 * Motif engine (ADR 0027): finds recurring motifs in the info map and every
 * part that plays them. Isomorphic and deterministic (no DOM, no training
 * data), so it runs in a Web Worker, on the server, or in tests.
 */
export * from "./types";
export { discoverMotifs, type DiscoverOptions } from "./discover";
export { findSimilar, extractPattern, selectionFromMeasures, type MotifSelection } from "./query";
export {
  rediscover,
  addMotif,
  setMotifStatus,
  setOccurrenceStatus,
  renameMotif,
  visibleMotifs,
  activeOccurrences,
} from "./map";
export { tokenSimilarity, intervalCost, rhythmCost } from "./match";
export { buildSegments, tokenize, signatureOf, type Segment, type LineNote } from "./tokens";
export { parseMotifMap, reconcileMotifs, MotifShapeError, MAX_NAME_LENGTH } from "./validate";
