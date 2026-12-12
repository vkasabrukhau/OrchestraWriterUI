import { describe, expect, it } from "vitest";
import { discoverMotifs, tokenSimilarity, tokenize } from "@/shared/motifs";
import { MOTIF, filler, makeInfoMap, place, type N } from "./helpers";

const motifTokens = tokenize(place(MOTIF, 60, 0).map(([pitch, time]) => ({ pitch, time })));

/** The planted motif four times (two transposed, one augmented) between random filler, in three parts. */
function plantedScore() {
  return makeInfoMap([
    { id: "Fl", section: "Woodwinds", notes: [...place(MOTIF, 72, 0), ...filler(11, 74, 7, 30), ...place(MOTIF, 77, 40)] },
    { id: "Hn", section: "Brass", notes: [...filler(12, 60, 0, 20), ...place(MOTIF, 60, 22, 2), ...filler(13, 60, 36, 30)] },
    { id: "Vc", section: "Strings", notes: [...filler(14, 48, 0, 50), ...place(MOTIF, 50, 54)] },
  ]);
}

describe("discoverMotifs", () => {
  it("finds a planted motif and all of its statements", () => {
    const motifs = discoverMotifs(plantedScore(), { minStatements: 3 });
    const planted = motifs.find((m) => tokenSimilarity(m.tokens, motifTokens) >= 0.8);
    expect(planted, JSON.stringify(motifs.map((m) => m.signature))).toBeDefined();
    expect(planted!.source).toBe("auto");
    expect(planted!.status).toBe("suggested");
    const starts = planted!.occurrences.map((o) => [o.partId, o.startTime]);
    expect(starts).toEqual(expect.arrayContaining([["Fl", 0], ["Hn", 22], ["Fl", 40], ["Vc", 54]]));
    expect(planted!.referencePitch).toBe(72);
  });

  it("is deterministic", () => {
    expect(discoverMotifs(plantedScore())).toEqual(discoverMotifs(plantedScore()));
  });

  it("leaves out patterns it is told to exclude", () => {
    const motifs = discoverMotifs(plantedScore(), {}, { exclude: [motifTokens] });
    expect(motifs.some((m) => tokenSimilarity(m.tokens, motifTokens) >= 0.8)).toBe(false);
  });

  it("does not suggest scales, trills or oom-pah accompaniment", () => {
    const repeatEvery = (figure: Array<[number, number]>, root: number, times: number, gap: number): N[] =>
      Array.from({ length: times }, (_, k) => place(figure, root + (k % 2) * 2, k * gap)).flat();
    const scale: Array<[number, number]> = [[0, 1], [2, 1], [4, 1], [5, 1], [7, 1], [9, 1]];
    const trill: Array<[number, number]> = [[0, 0.25], [2, 0.25], [0, 0.25], [2, 0.25], [0, 0.25], [2, 0.25], [0, 1]];
    const oomPah: Array<[number, number]> = [[0, 1], [7, 1], [0, 1], [7, 1], [-5, 1], [7, 1]];
    const im = makeInfoMap([
      { id: "Vn", notes: repeatEvery(scale, 72, 5, 10) },
      { id: "Fl", notes: repeatEvery(trill, 84, 5, 10) },
      { id: "Cb", notes: repeatEvery(oomPah, 36, 5, 10) },
    ]);
    expect(discoverMotifs(im)).toEqual([]);
  });

  it("counts a doubling once toward the statement minimum", () => {
    // stated twice, but doubled in three parts each time: still only two statements
    const im = makeInfoMap(
      ["A", "B", "C"].map((id, i) => ({ id, notes: [...place(MOTIF, 60 + 12 * i, 0), ...place(MOTIF, 62 + 12 * i, 20)] })),
    );
    expect(discoverMotifs(im, { minStatements: 3 })).toEqual([]);
    expect(discoverMotifs(im, { minStatements: 2 })).toHaveLength(1);
  });
});
