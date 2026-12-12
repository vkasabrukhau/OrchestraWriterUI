/**
 * Pure edits on a MotifMap, for the UI and the project file. Every function
 * returns a new map and leaves its input untouched.
 *
 * What the visualizer shows: `activeOccurrences` — occurrences of accepted
 * motifs that the user hasn't rejected.
 */
import type { InfoMap } from "../info-map";
import { discoverMotifs } from "./discover";
import { tokenSimilarity } from "./match";
import type { Segment } from "./tokens";
import type { Motif, MotifMap, MotifOccurrence, MotifStatus } from "./types";
import { MAX_NAME_LENGTH } from "./validate";

/**
 * Re-run discovery: drop the old unreviewed suggestions, keep everything the
 * user accepted, made or rejected, and add new suggestions that don't repeat
 * any of those.
 */
export function rediscover(map: MotifMap, infoMap: InfoMap, segments?: Segment[]): MotifMap {
  const kept = map.motifs.filter((m) => m.status !== "suggested" || m.source === "user");
  const found = discoverMotifs(infoMap, map.params, { exclude: kept.map((m) => m.tokens), segments });
  // list (and letter) suggestions in the order they first appear in the score
  found.sort((a, b) => (a.occurrences[0]?.startTime ?? 0) - (b.occurrences[0]?.startTime ?? 0));
  return withNames({ ...map, motifs: [...kept, ...found] });
}

/** Add a user motif (from findSimilar); replaces a motif with the same pattern. */
export function addMotif(map: MotifMap, motif: Motif): MotifMap {
  const others = map.motifs.filter(
    (m) => m.id !== motif.id && !(m.status !== "accepted" && tokenSimilarity(m.tokens, motif.tokens) >= 0.999),
  );
  return withNames({ ...map, motifs: [...others, motif] });
}

/** Keep (accepted) or delete (rejected) a motif. Rejected motifs stay as memory and are hidden. */
export function setMotifStatus(map: MotifMap, motifId: string, status: MotifStatus): MotifMap {
  return { ...map, motifs: map.motifs.map((m) => (m.id === motifId ? { ...m, status } : m)) };
}

export function setOccurrenceStatus(map: MotifMap, motifId: string, occurrenceId: string, status: MotifStatus): MotifMap {
  return {
    ...map,
    motifs: map.motifs.map((m) =>
      m.id === motifId
        ? { ...m, occurrences: m.occurrences.map((o) => (o.id === occurrenceId ? { ...o, status } : o)) }
        : m,
    ),
  };
}

export function renameMotif(map: MotifMap, motifId: string, name: string): MotifMap {
  const trimmed = name.trim().slice(0, MAX_NAME_LENGTH);
  if (!trimmed) return map;
  return { ...map, motifs: map.motifs.map((m) => (m.id === motifId ? { ...m, name: trimmed } : m)) };
}

/** Motifs the user can see and review (not rejected). */
export function visibleMotifs(map: MotifMap): Motif[] {
  return map.motifs.filter((m) => m.status !== "rejected");
}

/** What the visualizer draws: occurrences of accepted motifs, minus rejected ones. */
export function activeOccurrences(map: MotifMap): Array<{ motif: Motif; occurrence: MotifOccurrence }> {
  return map.motifs
    .filter((m) => m.status === "accepted")
    .flatMap((motif) =>
      motif.occurrences.filter((o) => o.status !== "rejected").map((occurrence) => ({ motif, occurrence })),
    );
}

/** Give unnamed motifs the next free "Motif A", "Motif B", … in order of first appearance. */
function withNames(map: MotifMap): MotifMap {
  const used = new Set(map.motifs.map((m) => m.name).filter(Boolean));
  let next = 0;
  const nextName = () => {
    for (;;) {
      const name = `Motif ${letters(next++)}`;
      if (!used.has(name)) {
        used.add(name);
        return name;
      }
    }
  };
  const unnamed = map.motifs
    .filter((m) => !m.name)
    .sort((a, b) => (a.occurrences[0]?.startTime ?? 0) - (b.occurrences[0]?.startTime ?? 0));
  const names = new Map(unnamed.map((m) => [m.id, nextName()]));
  return { ...map, motifs: map.motifs.map((m) => (m.name ? m : { ...m, name: names.get(m.id)! })) };
}

/** 0 → A, 25 → Z, 26 → AA */
function letters(i: number): string {
  let s = "";
  let n = i + 1;
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}
