import { describe, expect, it } from "vitest";
import { emptyMotifMap, findSimilar, parseMotifMap, reconcileMotifs, rediscover } from "@/shared/motifs";
import { MOTIF, filler, makeInfoMap, place } from "./helpers";

function score(extra = 0) {
  return makeInfoMap([
    { id: "Fl", notes: [...place(MOTIF, 72, 0), ...filler(41, 72, 7, 10), ...place(MOTIF, 74, 20 + extra), ...place(MOTIF, 70, 30 + extra)] },
    { id: "Vc", notes: [...filler(42, 48, 0, 20), ...place(MOTIF, 48, 40)] },
  ]);
}

describe("parseMotifMap", () => {
  it("accepts what the engine produces, round-tripped through JSON", () => {
    const map = rediscover(emptyMotifMap(), score());
    expect(map.motifs.length).toBeGreaterThan(0);
    expect(parseMotifMap(JSON.parse(JSON.stringify(map)))).toEqual(map);
  });

  it("drops unknown keys and fills missing params", () => {
    const out = parseMotifMap({ version: 1, motifs: [], extra: 1 });
    expect(out).toEqual(emptyMotifMap());
  });

  it.each([
    [null, /must be an object/],
    [{ version: 2, motifs: [] }, /version must be 1/],
    [{ version: 1 }, /must be an array/],
    [{ version: 1, motifs: [], params: { threshold: 2 } }, /threshold must be between/],
    [{ version: 1, motifs: [], params: { minNotes: 6, maxNotes: 4 } }, /maxNotes must be at least/],
    [{ version: 1, motifs: [{ id: "a" }] }, /name must be/],
  ])("rejects %j", (input, message) => {
    expect(() => parseMotifMap(input)).toThrow(message);
  });

  it("rejects a bad occurrence and duplicate ids", () => {
    const motif = findSimilar(score(), { partId: "Fl", startTime: 0, endTime: 6 })!;
    const bad = { ...motif, occurrences: [{ ...motif.occurrences[0], noteIndices: [-1, 2] }] };
    expect(() => parseMotifMap({ version: 1, motifs: [bad] })).toThrow(/noteIndices must be note indices/);
    expect(() => parseMotifMap({ version: 1, motifs: [motif, motif] })).toThrow(/duplicate/);
  });
});

describe("reconcileMotifs", () => {
  it("keeps a map that matches the score unchanged", () => {
    const im = score();
    const map = { ...emptyMotifMap(), motifs: [findSimilar(im, { partId: "Fl", startTime: 0, endTime: 6 })!] };
    expect(reconcileMotifs(map, im)).toEqual({ map, dropped: 0 });
  });

  it("re-reads times from the notes and drops what no longer exists", () => {
    const im = score();
    const motif = findSimilar(im, { partId: "Fl", startTime: 0, endTime: 6 })!;
    const map = { ...emptyMotifMap(), motifs: [motif] };
    // the same score parsed differently: the Fl returns moved 1 s later, the cello is gone
    const later = score(1);
    later.instruments = later.instruments.filter((i) => i.id !== "Vc");
    const { map: out, dropped } = reconcileMotifs(map, later);
    expect(dropped).toBe(motif.occurrences.filter((o) => o.partId === "Vc").length);
    expect(out.motifs[0].occurrences.map((o) => o.startTime)).toEqual([0, 21, 31]);
  });

  it("drops a motif left with no occurrences", () => {
    const im = score();
    const map = { ...emptyMotifMap(), motifs: [findSimilar(im, { partId: "Fl", startTime: 0, endTime: 6 })!] };
    expect(reconcileMotifs(map, makeInfoMap([{ id: "Ob", notes: [[60, 0, 1]] }])).map.motifs).toEqual([]);
  });
});
