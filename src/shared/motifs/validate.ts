/**
 * Checks for a MotifMap arriving from outside (the API, a project file), and
 * a reconcile step for a map saved against an earlier parse of the score.
 */
import type { InfoMap } from "../info-map";
import { groupStatements } from "./match";
import { DEFAULT_MOTIF_PARAMS, type Motif, type MotifMap, type MotifOccurrence, type MotifSearchParams } from "./types";

export class MotifShapeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MotifShapeError";
  }
}

export const MAX_MOTIFS = 200;
export const MAX_OCCURRENCES = 2000;
export const MAX_PATTERN_NOTES = 64;
export const MAX_NAME_LENGTH = 60;

const SOURCES = ["auto", "user"] as const;
const STATUSES = ["suggested", "accepted", "rejected"] as const;

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isInt = (v: unknown): v is number => Number.isInteger(v);
const isStr = (v: unknown): v is string => typeof v === "string";

/**
 * Validate a MotifMap and copy only the known fields (unknown keys dropped).
 * Throws MotifShapeError naming the first problem.
 */
export function parseMotifMap(input: unknown): MotifMap {
  const fail = (what: string): never => {
    throw new MotifShapeError(what);
  };
  if (!isObject(input)) fail("motifs must be an object");
  const json = input as Json;
  if (json.version !== 1) fail("motifs.version must be 1");
  if (!Array.isArray(json.motifs)) fail("motifs.motifs must be an array");
  const list = json.motifs as unknown[];
  if (list.length > MAX_MOTIFS) fail(`at most ${MAX_MOTIFS} motifs`);
  const params = parseParams(json.params, fail);
  const ids = new Set<string>();
  const motifs = list.map((m, i) => {
    const motif = parseMotif(m, `motifs[${i}]`, fail);
    if (ids.has(motif.id)) fail(`motifs[${i}].id is a duplicate`);
    ids.add(motif.id);
    return motif;
  });
  return { version: 1, motifs, params };
}

function parseParams(v: unknown, fail: (what: string) => never): MotifSearchParams {
  if (v === undefined) return { ...DEFAULT_MOTIF_PARAMS };
  if (!isObject(v)) fail("motifs.params must be an object");
  const p = v as Json;
  const range = (key: keyof MotifSearchParams, min: number, max: number, int: boolean): number => {
    const x = p[key];
    if (x === undefined) return DEFAULT_MOTIF_PARAMS[key];
    if (!isNum(x) || x < min || x > max || (int && !isInt(x))) fail(`motifs.params.${key} must be ${int ? "an integer " : ""}between ${min} and ${max}`);
    return x as number;
  };
  const params: MotifSearchParams = {
    threshold: range("threshold", 0.5, 1, false),
    minNotes: range("minNotes", 3, MAX_PATTERN_NOTES, true),
    maxNotes: range("maxNotes", 3, MAX_PATTERN_NOTES, true),
    minStatements: range("minStatements", 2, 50, true),
    maxSuggestions: range("maxSuggestions", 1, 50, true),
  };
  if (params.maxNotes < params.minNotes) fail("motifs.params.maxNotes must be at least minNotes");
  return params;
}

function parseMotif(v: unknown, at: string, fail: (what: string) => never): Motif {
  if (!isObject(v)) fail(`${at} must be an object`);
  const m = v as Json;
  if (!isStr(m.id) || !m.id || m.id.length > 64) fail(`${at}.id must be a short string`);
  if (!isStr(m.name) || m.name.length > MAX_NAME_LENGTH) fail(`${at}.name must be at most ${MAX_NAME_LENGTH} characters`);
  if (!SOURCES.includes(m.source as never)) fail(`${at}.source must be auto or user`);
  if (!STATUSES.includes(m.status as never)) fail(`${at}.status must be suggested, accepted or rejected`);
  if (!isStr(m.signature) || m.signature.length > 2000) fail(`${at}.signature must be a string`);
  if (!isNum(m.referencePitch)) fail(`${at}.referencePitch must be a number`);
  if (!Array.isArray(m.tokens) || m.tokens.length < 1 || m.tokens.length >= MAX_PATTERN_NOTES) fail(`${at}.tokens must list 1–${MAX_PATTERN_NOTES - 1} steps`);
  const tokens = (m.tokens as unknown[]).map((t, i) => {
    if (!isObject(t) || !isInt(t.interval) || !isNum(t.rhythm)) fail(`${at}.tokens[${i}] must have an integer interval and a numeric rhythm`);
    const tok = t as Json;
    return { interval: tok.interval as number, rhythm: tok.rhythm as number };
  });
  if (!Array.isArray(m.occurrences) || m.occurrences.length > MAX_OCCURRENCES) fail(`${at}.occurrences must be an array of at most ${MAX_OCCURRENCES}`);
  const occurrences = (m.occurrences as unknown[]).map((o, i) => parseOccurrence(o, `${at}.occurrences[${i}]`, fail));
  return {
    id: m.id as string,
    name: m.name as string,
    source: m.source as Motif["source"],
    signature: m.signature as string,
    tokens,
    referencePitch: m.referencePitch as number,
    status: m.status as Motif["status"],
    occurrences,
  };
}

function parseOccurrence(v: unknown, at: string, fail: (what: string) => never): MotifOccurrence {
  if (!isObject(v)) fail(`${at} must be an object`);
  const o = v as Json;
  if (!isStr(o.id) || !o.id || o.id.length > 128) fail(`${at}.id must be a short string`);
  if (!isStr(o.partId) || !o.partId || o.partId.length > 64) fail(`${at}.partId must be a part id`);
  if (!isInt(o.staff) || (o.staff as number) < 1) fail(`${at}.staff must be a positive integer`);
  if (!Array.isArray(o.noteIndices) || o.noteIndices.length < 2 || o.noteIndices.length > MAX_PATTERN_NOTES * 2) fail(`${at}.noteIndices must list the matched notes`);
  if (!(o.noteIndices as unknown[]).every((n) => isInt(n) && (n as number) >= 0)) fail(`${at}.noteIndices must be note indices`);
  for (const key of ["startTime", "endTime", "transposition", "similarity"] as const) {
    if (!isNum(o[key])) fail(`${at}.${key} must be a number`);
  }
  if ((o.similarity as number) < 0 || (o.similarity as number) > 1) fail(`${at}.similarity must be between 0 and 1`);
  for (const key of ["startMeasure", "endMeasure"] as const) {
    if (!isInt(o[key]) || (o[key] as number) < 1) fail(`${at}.${key} must be a bar number`);
  }
  if (!isStr(o.statementId) || o.statementId.length > 32) fail(`${at}.statementId must be a short string`);
  if (!STATUSES.includes(o.status as never)) fail(`${at}.status must be suggested, accepted or rejected`);
  return {
    id: o.id as string,
    partId: o.partId as string,
    staff: o.staff as number,
    noteIndices: [...(o.noteIndices as number[])],
    startTime: o.startTime as number,
    endTime: o.endTime as number,
    startMeasure: o.startMeasure as number,
    endMeasure: o.endMeasure as number,
    transposition: o.transposition as number,
    similarity: o.similarity as number,
    statementId: o.statementId as string,
    status: o.status as MotifOccurrence["status"],
  };
}

/**
 * Fit a map saved against an earlier parse of the score to `infoMap`: drop
 * occurrences whose part or notes no longer exist, re-read times and bars
 * from the notes, regroup statements, and drop motifs left with no
 * occurrence. `dropped` counts the occurrences removed.
 */
export function reconcileMotifs(map: MotifMap, infoMap: InfoMap): { map: MotifMap; dropped: number } {
  const parts = new Map(infoMap.instruments.map((i) => [i.id, i]));
  let dropped = 0;
  const motifs: Motif[] = [];
  for (const motif of map.motifs) {
    const kept: MotifOccurrence[] = [];
    for (const occ of motif.occurrences) {
      const inst = parts.get(occ.partId);
      const notes = inst ? occ.noteIndices.map((i) => inst.notes[i]) : [];
      if (!inst || notes.length === 0 || notes.some((n) => !n)) {
        dropped++;
        continue;
      }
      const first = notes[0];
      const last = notes[notes.length - 1];
      kept.push({ ...occ, startTime: first.time, endTime: last.time + last.duration, startMeasure: first.measure, endMeasure: last.measure });
    }
    if (kept.length === 0) continue;
    motifs.push({ ...motif, occurrences: groupStatements(kept, infoMap) });
  }
  return { map: { ...map, motifs }, dropped };
}
