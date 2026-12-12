import { describe, expect, it } from "vitest";
import { buildSegments, tokenize } from "@/shared/motifs";
import { makeInfoMap } from "./helpers";

describe("buildSegments", () => {
  it("keeps the top note of each chord", () => {
    const im = makeInfoMap([{ id: "P1", notes: [[60, 0, 1], [64, 0, 1], [67, 0, 1], [62, 1, 1], [65, 2, 1]] }]);
    const [seg] = buildSegments(im);
    expect(seg.notes.map((n) => n.pitch)).toEqual([67, 62, 65]);
    expect(seg.notes.map((n) => n.index)).toEqual([2, 3, 4]);
  });

  it("leaves out grace notes and unpitched notes", () => {
    const im = makeInfoMap([{ id: "P1", notes: [[60, 0, 1], [61, 1, 0], [62, 1, 1], [60, 2, 1], [64, 3, 1]], unpitched: [3] }]);
    expect(buildSegments(im)[0].notes.map((n) => n.pitch)).toEqual([60, 62, 64]);
  });

  it("uses sounding pitch", () => {
    const im = makeInfoMap([{ id: "Cl", transpose: -2, notes: [[62, 0, 1], [64, 1, 1]] }]);
    expect(buildSegments(im)[0].notes.map((n) => n.pitch)).toEqual([60, 62]);
  });

  it("keeps staves apart and splits a line at long rests", () => {
    const im = makeInfoMap([
      {
        id: "Pno",
        notes: [[72, 0, 1, 1], [74, 1, 1, 1], [48, 0, 1, 2], [50, 1, 1, 2], [76, 10, 1, 1], [77, 11, 1, 1]],
      },
    ]);
    const segs = buildSegments(im);
    expect(segs.map((s) => [s.staff, s.notes.map((n) => n.pitch)])).toEqual([
      [1, [72, 74]],
      [1, [76, 77]],
      [2, [48, 50]],
    ]);
  });
});

describe("tokenize", () => {
  it("records intervals and IOI ratios between neighbouring steps", () => {
    // quarter, quarter, half, quarter: IOIs 1, 1, 2 → ratios –, 1, 2
    const t = tokenize([
      { time: 0, pitch: 60 },
      { time: 1, pitch: 64 },
      { time: 2, pitch: 62 },
      { time: 4, pitch: 67 },
    ]);
    expect(t).toEqual([
      { interval: 4, rhythm: 0 },
      { interval: -2, rhythm: 0 },
      { interval: 5, rhythm: 1 },
    ]);
  });

  it("snaps near-musical ratios (triplets, dotted) to exact ones", () => {
    const t = tokenize([
      { time: 0, pitch: 60 },
      { time: 1.5, pitch: 62 },
      { time: 2.0001, pitch: 64 },
      { time: 2.3334, pitch: 65 },
    ]);
    expect(t.map((x) => x.rhythm)).toEqual([0, Math.round(Math.log2(1 / 3) * 1000) / 1000, Math.round(Math.log2(2 / 3) * 1000) / 1000]);
  });
});
