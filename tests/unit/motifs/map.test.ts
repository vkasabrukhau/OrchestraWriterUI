import { describe, expect, it } from "vitest";
import {
  activeOccurrences,
  addMotif,
  emptyMotifMap,
  findSimilar,
  rediscover,
  renameMotif,
  setMotifStatus,
  setOccurrenceStatus,
  visibleMotifs,
} from "@/shared/motifs";
import { MOTIF, filler, makeInfoMap, place } from "./helpers";

const OTHER: Array<[number, number]> = [[0, 2], [-3, 1], [-1, 1], [-8, 0.5], [-5, 0.5], [-12, 2]];

function score() {
  return makeInfoMap([
    { id: "Fl", notes: [...place(MOTIF, 72, 0), ...filler(21, 72, 7, 10), ...place(OTHER, 79, 20), ...place(MOTIF, 74, 40)] },
    { id: "Vc", notes: [...place(OTHER, 55, 0), ...filler(22, 48, 8, 20), ...place(MOTIF, 48, 30), ...place(OTHER, 50, 45)] },
  ]);
}

describe("motif map edits", () => {
  it("lists and names new suggestions in order of appearance", () => {
    const map = rediscover(emptyMotifMap(), score());
    expect(map.motifs.length).toBeGreaterThanOrEqual(2);
    expect(map.motifs.map((m) => m.name)).toEqual(map.motifs.map((_, i) => `Motif ${String.fromCharCode(65 + i)}`));
    const starts = map.motifs.map((m) => m.occurrences[0].startTime);
    expect(starts).toEqual([...starts].sort((a, b) => a - b));
  });

  it("orders suggestions by appearance when rank and time disagree", () => {
    // the longer, more distinctive motif appears second; it ranks first but must be listed second
    const late: Array<[number, number]> = [[0, 1], [12, 0.5], [11, 0.5], [7, 1], [8, 1], [3, 0.5], [5, 0.5], [0, 2]];
    const im = makeInfoMap([
      { id: "A", notes: [...place(MOTIF, 60, 0), ...place(late, 60, 10), ...place(MOTIF, 62, 25), ...place(late, 62, 35), ...place(MOTIF, 58, 50), ...place(late, 58, 60)] },
    ]);
    const map = rediscover(emptyMotifMap(), im);
    expect(map.motifs[0].name).toBe("Motif A");
    expect(map.motifs[0].occurrences[0].startTime).toBe(0);
  });

  it("remembers deleted motifs and keeps accepted ones across re-runs", () => {
    const im = score();
    let map = rediscover(emptyMotifMap(), im);
    const [a, b] = map.motifs;
    map = setMotifStatus(map, a.id, "accepted");
    map = setMotifStatus(map, b.id, "rejected");
    map = renameMotif(map, a.id, "  Fate  ");
    const again = rediscover(map, im);
    expect(again.motifs.filter((m) => m.signature === a.signature)).toEqual([expect.objectContaining({ status: "accepted", name: "Fate" })]);
    expect(again.motifs.filter((m) => m.signature === b.signature)).toEqual([expect.objectContaining({ status: "rejected" })]);
    expect(visibleMotifs(again).some((m) => m.id === b.id)).toBe(false);
  });

  it("shows only accepted motifs, minus rejected occurrences, to the visualizer", () => {
    const im = score();
    const user = findSimilar(im, { partId: "Fl", startTime: 0, endTime: 6 })!;
    let map = addMotif(emptyMotifMap(), user);
    expect(map.motifs[0].name).toBe("Motif A");
    const second = user.occurrences[1];
    map = setOccurrenceStatus(map, user.id, second.id, "rejected");
    const shown = activeOccurrences(map).map((x) => x.occurrence.id);
    expect(shown).toContain(user.occurrences[0].id);
    expect(shown).not.toContain(second.id);

    map = setMotifStatus(map, user.id, "suggested");
    expect(activeOccurrences(map)).toEqual([]);
  });

  it("does not mutate its input", () => {
    const map = rediscover(emptyMotifMap(), score());
    const before = JSON.stringify(map);
    setMotifStatus(map, map.motifs[0].id, "rejected");
    renameMotif(map, map.motifs[0].id, "x");
    expect(JSON.stringify(map)).toBe(before);
  });
});
