import type { InfoMap, Instrument } from "@/shared/info-map";
import { partLine } from "./effect-clips";

/**
 * Doubling detection for the doubling bands clip (ADR 0041): which parts play
 * the same line, read from the info map (never the recording).
 *
 * Each part's top line (sounding pitch, unpitched and grace notes left out) is
 * walked against every other part's. Two notes match when they start and end
 * together and their pitches relate: the same note or octaves apart, or, in
 * "parallel" mode, a steady distance (within a semitone, so diatonic 3rds and
 * 6ths pass). A run of matches breaks where one part starts a note the other
 * doesn't, or at a shared rest longer than `REST_GAP`. Runs need `minNotes`
 * matched notes and two distinct pitches, so a shared chord stab doesn't count.
 *
 * Runs that overlap in time join parts into groups. Each group is drawn along
 * the minimum spanning tree of seat distance over matched pairs only, so every
 * ribbon on stage is a real doubling and N parts get N−1 ribbons.
 */

export type DoublingMatch = "unison" | "parallel";
export type DoublingRelation = "unison" | "octave" | "parallel";

/** note starts within this many seconds are together (tuplet rounding) */
export const START_TOL = 0.02;
/** a shared rest longer than this ends a run */
export const REST_GAP = 0.5;
/** a parallel line may wander this many semitones from its first distance (diatonic 3rds, 6ths) */
const PARALLEL_SLACK = 1;
/** parallel lines further apart than this aren't the same line */
const PARALLEL_MAX = 24;

export interface DoublingRun {
  a: string;
  b: string;
  start: number;
  end: number;
  relation: DoublingRelation;
  /** shared note starts, ascending */
  onsets: number[];
}

export interface DoublingEdge {
  /** the end the pulse leaves from: the part that was in the group first (score order on ties) */
  a: string;
  b: string;
  relation: DoublingRelation;
  /** when this ribbon appeared (it grows from `a` to `b` from here) */
  since: number;
  /** when it goes away */
  until: number;
  /** shared note starts while it shows */
  onsets: number[];
}

/** A stretch of time with the same members and ribbons. */
export interface DoublingSlice {
  /** slices that follow on with a shared part keep one chain (one color) */
  chain: number;
  start: number;
  end: number;
  /** members, score order */
  parts: string[];
  edges: DoublingEdge[];
}

export interface DoublingOptions {
  /** candidate parts; the pairs are taken among these */
  parts: string[];
  start: number;
  end: number;
  match: DoublingMatch;
  minNotes: number;
  /** normalized seats, for the spanning tree; missing parts fall back to score order */
  positions?: Record<string, { x: number; y: number }>;
}

interface Pt {
  time: number;
  end: number;
  pitch: number;
}

/** A part's pitched top line inside [start, end), sounding pitch. */
function lineOf(inst: Instrument, start: number, end: number): Pt[] {
  return partLine(inst)
    .filter((p) => !inst.notes[p.index].unpitched && p.time >= start - 1e-9 && p.time < end - 1e-9)
    .map((p) => ({ time: p.time, end: p.time + p.duration, pitch: p.pitch }));
}

const endsMatch = (a: Pt, b: Pt) => Math.abs(a.end - b.end) <= Math.max(0.03, 0.25 * Math.min(a.end - a.time, b.end - b.time));

const mod12 = (n: number) => ((n % 12) + 12) % 12;

/** Matched runs between two lines. */
export function pairRuns(aId: string, A: Pt[], bId: string, B: Pt[], match: DoublingMatch, minNotes: number): DoublingRun[] {
  const out: DoublingRun[] = [];
  let cur: { start: number; end: number; gap0: number; octaveOnly: boolean; unison: boolean; onsets: number[]; pitches: Set<number> } | null = null;
  const close = () => {
    if (cur && cur.onsets.length >= Math.max(2, minNotes) && cur.pitches.size >= 2) {
      const relation: DoublingRelation = cur.octaveOnly ? (cur.unison ? "unison" : "octave") : "parallel";
      out.push({ a: aId, b: bId, start: cur.start, end: cur.end, relation, onsets: cur.onsets });
    }
    cur = null;
  };
  const fits = (diff: number, gap0: number | null) => {
    if (match === "unison") return mod12(diff) === 0;
    if (Math.abs(diff) > PARALLEL_MAX) return false;
    return gap0 === null || Math.abs(diff - gap0) <= PARALLEL_SLACK;
  };
  let i = 0;
  let j = 0;
  while (i < A.length && j < B.length) {
    const a = A[i];
    const b = B[j];
    if (Math.abs(a.time - b.time) <= START_TOL) {
      const diff = a.pitch - b.pitch;
      const ok = endsMatch(a, b);
      if (cur && (!ok || a.time - cur.end > REST_GAP || !fits(diff, cur.gap0))) close();
      if (ok && fits(diff, cur ? cur.gap0 : null)) {
        if (!cur) cur = { start: a.time, end: a.end, gap0: diff, octaveOnly: true, unison: true, onsets: [], pitches: new Set() };
        cur.end = Math.max(cur.end, a.end, b.end);
        cur.onsets.push(a.time);
        cur.pitches.add(a.pitch);
        if (mod12(diff) !== 0) cur.octaveOnly = false;
        if (diff !== 0) cur.unison = false;
      }
      i++;
      j++;
    } else if (a.time < b.time) {
      close();
      i++;
    } else {
      close();
      j++;
    }
  }
  close();
  return out;
}

/** Every matched run among the candidate parts, inside the span. */
export function findDoublingRuns(infoMap: InfoMap, opts: Omit<DoublingOptions, "positions">): DoublingRun[] {
  const wanted = new Set(opts.parts);
  const lines = infoMap.instruments
    .filter((inst) => wanted.has(inst.id))
    .map((inst) => ({ id: inst.id, line: lineOf(inst, opts.start, opts.end) }))
    .filter((l) => l.line.length >= 2);
  const runs: DoublingRun[] = [];
  for (let x = 0; x < lines.length; x++) {
    for (let y = x + 1; y < lines.length; y++) {
      runs.push(...pairRuns(lines[x].id, lines[x].line, lines[y].id, lines[y].line, opts.match, opts.minNotes));
    }
  }
  return runs;
}

/**
 * Doubling groups inside the span, as slices of constant membership with the
 * spanning tree's ribbons. Slices are in time order.
 */
export function findDoublings(infoMap: InfoMap, opts: DoublingOptions): DoublingSlice[] {
  const runs = findDoublingRuns(infoMap, opts);
  if (runs.length === 0) return [];
  const order = new Map(infoMap.instruments.map((inst, i) => [inst.id, i]));
  const dist = (a: string, b: string) => {
    const pa = opts.positions?.[a];
    const pb = opts.positions?.[b];
    if (pa && pb) return Math.hypot(pa.x - pb.x, pa.y - pb.y);
    return Math.abs((order.get(a) ?? 0) - (order.get(b) ?? 0)) / 64;
  };

  const cuts = [...new Set(runs.flatMap((r) => [r.start, r.end]))].sort((a, b) => a - b);
  type Raw = { start: number; end: number; parts: string[]; edges: Array<{ a: string; b: string; run: DoublingRun }> };
  const raw: Raw[] = [];
  for (let k = 0; k + 1 < cuts.length; k++) {
    const t0 = cuts[k];
    const t1 = cuts[k + 1];
    if (t1 - t0 < 1e-6) continue;
    const active = runs.filter((r) => r.start <= t0 + 1e-9 && r.end >= t1 - 1e-9);
    if (active.length === 0) continue;
    // Kruskal over matched pairs, shortest seat distance first: a spanning forest
    const parent = new Map<string, string>();
    const find = (p: string): string => {
      let r = p;
      while (parent.get(r) !== r) r = parent.get(r)!;
      parent.set(p, r);
      return r;
    };
    for (const r of active) {
      if (!parent.has(r.a)) parent.set(r.a, r.a);
      if (!parent.has(r.b)) parent.set(r.b, r.b);
    }
    const sorted = active.slice().sort((p, q) => dist(p.a, p.b) - dist(q.a, q.b) || (order.get(p.a) ?? 0) - (order.get(q.a) ?? 0));
    const tree: Raw["edges"] = [];
    for (const r of sorted) {
      const ra = find(r.a);
      const rb = find(r.b);
      if (ra === rb) continue;
      parent.set(ra, rb);
      tree.push({ a: r.a, b: r.b, run: r });
    }
    // one slice per component
    const comps = new Map<string, Raw["edges"]>();
    for (const e of tree) {
      const root = find(e.a);
      const list = comps.get(root) ?? [];
      list.push(e);
      comps.set(root, list);
    }
    for (const edges of comps.values()) {
      const parts = [...new Set(edges.flatMap((e) => [e.a, e.b]))].sort((p, q) => (order.get(p) ?? 0) - (order.get(q) ?? 0));
      raw.push({ start: t0, end: t1, parts, edges });
    }
  }

  // merge neighbors with the same ribbons
  const key = (r: Raw) => r.edges.map((e) => `${e.a}|${e.b}`).sort().join(",");
  raw.sort((p, q) => p.start - q.start || (order.get(p.parts[0]) ?? 0) - (order.get(q.parts[0]) ?? 0));
  const merged: Raw[] = [];
  for (const r of raw) {
    const prev = [...merged].reverse().find((m) => Math.abs(m.end - r.start) < 1e-6 && key(m) === key(r));
    if (prev) prev.end = r.end;
    else merged.push({ ...r });
  }
  merged.sort((p, q) => p.start - q.start || (order.get(p.parts[0]) ?? 0) - (order.get(q.parts[0]) ?? 0));

  // chains, ribbon lifetimes and which end leads
  const out: DoublingSlice[] = [];
  let chains = 0;
  const edgeKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  for (const r of merged) {
    const before = out.filter((s) => Math.abs(s.end - r.start) < 1e-6 && s.parts.some((p) => r.parts.includes(p)));
    const chain = before.length > 0 ? before[0].chain : chains++;
    // how long each member has been in this chain
    const joined = new Map<string, number>();
    for (const p of r.parts) {
      let since = r.start;
      let cursor = r.start;
      for (;;) {
        const prev = out.find((s) => s.chain === chain && Math.abs(s.end - cursor) < 1e-6 && s.parts.includes(p));
        if (!prev) break;
        since = prev.start;
        cursor = prev.start;
      }
      joined.set(p, since);
    }
    const edges: DoublingEdge[] = r.edges.map((e) => {
      const prevEdge = before.flatMap((s) => s.edges).find((x) => edgeKey(x.a, x.b) === edgeKey(e.a, e.b));
      const ja = joined.get(e.a) ?? r.start;
      const jb = joined.get(e.b) ?? r.start;
      const aLeads = prevEdge ? prevEdge.a === e.a : ja < jb - 1e-9 || (Math.abs(ja - jb) < 1e-9 && (order.get(e.a) ?? 0) <= (order.get(e.b) ?? 0));
      const [a, b] = aLeads ? [e.a, e.b] : [e.b, e.a];
      return {
        a,
        b,
        relation: e.run.relation,
        since: prevEdge ? prevEdge.since : r.start,
        until: r.end,
        onsets: e.run.onsets.filter((t) => t >= r.start - 1e-9 && t < r.end - 1e-9),
      };
    });
    out.push({ chain, start: r.start, end: r.end, parts: r.parts, edges });
  }
  // a ribbon that carries on into the next slice goes away only when that one ends
  for (let k = out.length - 1; k >= 0; k--) {
    for (const e of out[k].edges) {
      const next = out.find((s) => s.chain === out[k].chain && Math.abs(s.start - out[k].end) < 1e-6);
      const carried = next?.edges.find((x) => edgeKey(x.a, x.b) === edgeKey(e.a, e.b));
      if (carried) e.until = carried.until;
    }
  }
  return out;
}
