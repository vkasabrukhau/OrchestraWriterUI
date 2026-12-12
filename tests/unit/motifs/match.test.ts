import { describe, expect, it } from "vitest";
import { findSimilar, selectionFromMeasures, tokenSimilarity, tokenize } from "@/shared/motifs";
import { costBudget, intervalCost } from "@/shared/motifs/match";
import { MOTIF, filler, makeInfoMap, place } from "./helpers";

const motifLen = MOTIF.reduce((s, [, d]) => s + d, 0); // 6 s

describe("findSimilar", () => {
  it("finds exact, transposed and augmented returns in other parts", () => {
    const im = makeInfoMap([
      { id: "Vn", notes: [...place(MOTIF, 67, 0), ...filler(1, 67, 8, 12), ...place(MOTIF, 67, 40, 2)] },
      { id: "Vc", section: "Strings", notes: [...filler(2, 48, 0, 20), ...place(MOTIF, 53, 24)] },
    ]);
    const motif = findSimilar(im, { partId: "Vn", startTime: 0, endTime: motifLen })!;
    expect(motif.source).toBe("user");
    expect(motif.tokens).toHaveLength(MOTIF.length - 1);
    const found = motif.occurrences.map((o) => [o.partId, o.startTime, o.transposition, o.similarity, o.status]);
    expect(found).toEqual([
      ["Vn", 0, 0, 1, "accepted"],
      ["Vc", 24, -14, 1, "suggested"],
      ["Vn", 40, 0, 1, "suggested"],
    ]);
    expect(motif.occurrences[2].endTime).toBe(40 + 2 * motifLen);
  });

  it("accepts a varied interval but not a changed contour", () => {
    const varied: Array<[number, number]> = MOTIF.map(([p, d], i) => [i === 4 ? p - 1 : p, d]); // 9 → 8
    const flipped: Array<[number, number]> = MOTIF.map(([p, d], i) => [i === 1 ? -7 : p, d]); // up a fifth → down
    const im = makeInfoMap([
      { id: "Fl", notes: place(MOTIF, 72, 0) },
      { id: "Ob", notes: place(varied, 72, 12) },
      { id: "Cl", notes: place(flipped, 72, 24) },
    ]);
    const motif = findSimilar(im, { partId: "Fl", startTime: 0, endTime: motifLen })!;
    const ob = motif.occurrences.find((o) => o.partId === "Ob");
    expect(ob?.similarity).toBeCloseTo(1 - 0.5 / 5, 3); // two intervals each off by one
    expect(motif.occurrences.some((o) => o.partId === "Cl")).toBe(false);
  });

  it("groups a doubling into one statement", () => {
    const im = makeInfoMap([
      { id: "Vn1", notes: place(MOTIF, 72, 0) },
      { id: "Vn2", notes: place(MOTIF, 60, 0) },
      { id: "Va", notes: [...filler(3, 55, 0, 10), ...place(MOTIF, 55, 12)] },
    ]);
    const motif = findSimilar(im, { partId: "Vn1", startTime: 0, endTime: motifLen })!;
    expect(motif.occurrences.map((o) => [o.partId, o.statementId, o.transposition])).toEqual([
      ["Vn1", "s1", 0],
      ["Vn2", "s1", -12],
      ["Va", "s2", -17],
    ]);
  });

  it("selects bars and needs at least three notes", () => {
    const im = makeInfoMap([{ id: "P1", notes: [[60, 0, 4], [62, 4, 2], [64, 6, 2], [65, 8, 4]] }]);
    expect(findSimilar(im, selectionFromMeasures(im, "P1", 1, 1)!)).toBeNull();
    expect(findSimilar(im, selectionFromMeasures(im, "P1", 1, 2)!)?.tokens.map((t) => t.interval)).toEqual([2, 2]);
    expect(selectionFromMeasures(im, "P1", 2, 1)).toBeNull();
  });
});

describe("costs", () => {
  it("prices a semitone off as small and a direction change as a full step", () => {
    expect(intervalCost(4, 4)).toBe(0);
    expect(intervalCost(4, 3)).toBe(0.25);
    expect(intervalCost(4, 7)).toBe(0.75);
    expect(intervalCost(2, -2)).toBe(1);
  });

  it("gives short patterns a smaller error budget", () => {
    expect(costBudget(3, 0.8)).toBeCloseTo(0.3, 6);
    expect(costBudget(6, 0.8)).toBeCloseTo(1.2, 6);
    expect(costBudget(12, 0.8)).toBeCloseTo(2.4, 6);
  });

  it("scores identical patterns 1 and unrelated ones low", () => {
    const a = tokenize(place(MOTIF, 60, 0).map(([pitch, time]) => ({ pitch, time })));
    const b = tokenize(place(MOTIF, 65, 3, 2).map(([pitch, time]) => ({ pitch, time })));
    expect(tokenSimilarity(a, b)).toBe(1);
    expect(tokenSimilarity(a, a.map((t) => ({ ...t, interval: -t.interval })))).toBeLessThan(0.3);
  });
});

describe("stored patterns", () => {
  it("zero the first rhythm ratio, which points outside the pattern", () => {
    // a long note before the selection makes the first in-pattern ratio 1/4
    const im = makeInfoMap([{ id: "P1", notes: [[55, 0, 4], ...place(MOTIF, 60, 4)] }]);
    const motif = findSimilar(im, { partId: "P1", startTime: 4, endTime: 4 + motifLen })!;
    expect(motif.tokens[0]).toEqual({ interval: 7, rhythm: 0 });
  });
});
