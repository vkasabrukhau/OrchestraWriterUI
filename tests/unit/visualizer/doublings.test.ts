import { describe, expect, it } from "vitest";
import { findDoublingRuns, findDoublings } from "@/lib/visualizer/doublings";
import { makeInfoMap, place, type N } from "../motifs/helpers";

const LINE: Array<[number, number]> = [
  [0, 1],
  [2, 0.5],
  [4, 0.5],
  [5, 1],
  [7, 1],
];
const all = (ids: string[], extra: Partial<Parameters<typeof findDoublings>[1]> = {}) => ({
  parts: ids,
  start: 0,
  end: 100,
  match: "unison" as const,
  minNotes: 3,
  ...extra,
});

describe("doubling detection (ADR 0041)", () => {
  it("finds a unison and an octave doubling", () => {
    const im = makeInfoMap([
      { id: "vln", notes: place(LINE, 67, 0) },
      { id: "fl", notes: place(LINE, 79, 0) },
      { id: "ob", notes: place(LINE, 67, 0) },
    ]);
    const runs = findDoublingRuns(im, all(["vln", "fl", "ob"]));
    const rel = (a: string, b: string) => runs.find((r) => r.a === a && r.b === b)?.relation;
    expect(rel("vln", "fl")).toBe("octave");
    expect(rel("vln", "ob")).toBe("unison");
    expect(runs[0].onsets).toHaveLength(5);
  });

  it("compares sounding pitch, so a B-flat clarinet doubling the violins matches", () => {
    const im = makeInfoMap([
      { id: "vln", notes: place(LINE, 67, 0) },
      { id: "cl", transpose: -2, notes: place(LINE, 69, 0) },
    ]);
    expect(findDoublingRuns(im, all(["vln", "cl"]))).toHaveLength(1);
  });

  it("breaks the run where the rhythm differs", () => {
    const other: N[] = place(LINE, 67, 0).map(([p, t, d], i) => (i === 2 ? [p, t + 0.25, d - 0.25] : [p, t, d]));
    const im = makeInfoMap([
      { id: "vln", notes: place(LINE, 67, 0) },
      { id: "vla", notes: other },
    ]);
    // matches either side of the broken note are too short to count
    expect(findDoublingRuns(im, all(["vln", "vla"]))).toHaveLength(0);
  });

  it("ignores a shared chord stab", () => {
    const stabs: N[] = [
      [60, 0, 1],
      [60, 1, 1],
      [60, 2, 1],
    ];
    const im = makeInfoMap([
      { id: "a", notes: stabs },
      { id: "b", notes: stabs.map(([p, t, d]) => [p - 12, t, d] as N) },
    ]);
    expect(findDoublingRuns(im, all(["a", "b"]))).toHaveLength(0);
  });

  it("matches parallel thirds only in parallel mode", () => {
    // a diatonic third below: 4, 3, 3, 4, 4 semitones apart
    const thirds: N[] = [
      [63, 0, 1],
      [66, 1, 0.5],
      [68, 1.5, 0.5],
      [68, 2, 1],
      [70, 3, 1],
    ];
    const im = makeInfoMap([
      { id: "hn1", notes: place(LINE, 67, 0) },
      { id: "hn2", notes: thirds },
    ]);
    expect(findDoublingRuns(im, all(["hn1", "hn2"]))).toHaveLength(0);
    const runs = findDoublingRuns(im, all(["hn1", "hn2"], { match: "parallel" }));
    expect(runs).toHaveLength(1);
    expect(runs[0].relation).toBe("parallel");
  });

  it("only looks inside the span and among the chosen parts", () => {
    const im = makeInfoMap([
      { id: "vln", notes: place(LINE, 67, 0) },
      { id: "ob", notes: place(LINE, 67, 0) },
    ]);
    expect(findDoublings(im, all(["vln"]))).toHaveLength(0);
    expect(findDoublings(im, all(["vln", "ob"], { start: 10 }))).toHaveLength(0);
  });

  it("joins three parts along a spanning tree of matched pairs", () => {
    const im = makeInfoMap([
      { id: "vln1", notes: place(LINE, 67, 0) },
      { id: "vln2", notes: place(LINE, 67, 0) },
      { id: "fl", notes: place(LINE, 79, 0) },
    ]);
    const positions = { vln1: { x: 0.3, y: 0.7 }, vln2: { x: 0.4, y: 0.7 }, fl: { x: 0.45, y: 0.4 } };
    const slices = findDoublings(im, all(["vln1", "vln2", "fl"], { positions }));
    expect(slices).toHaveLength(1);
    expect(slices[0].parts).toEqual(["vln1", "vln2", "fl"]);
    expect(slices[0].edges).toHaveLength(2);
    // the two closest seats are joined, then the flute to its nearer violin
    const keys = slices[0].edges.map((e) => [e.a, e.b].sort().join("-")).sort();
    expect(keys).toEqual(["fl-vln2", "vln1-vln2"]);
  });

  it("lets a part join mid-group: old ribbons keep their start, the new one starts late", () => {
    const im = makeInfoMap([
      { id: "vln", notes: [...place(LINE, 67, 0), ...place(LINE, 67, 4)] },
      { id: "ob", notes: [...place(LINE, 67, 0), ...place(LINE, 67, 4)] },
      { id: "fl", notes: place(LINE, 79, 4) },
    ]);
    const slices = findDoublings(im, all(["vln", "ob", "fl"]));
    expect(slices.length).toBeGreaterThanOrEqual(2);
    expect(new Set(slices.map((s) => s.chain)).size).toBe(1);
    const last = slices[slices.length - 1];
    expect(last.parts).toContain("fl");
    const old = last.edges.find((e) => !(e.a === "fl" || e.b === "fl"))!;
    const joinedFl = last.edges.find((e) => e.a === "fl" || e.b === "fl")!;
    expect(old.since).toBe(0);
    expect(joinedFl.since).toBe(4);
    // the flute is the newcomer, so the pulse leaves from the part already there
    expect(joinedFl.b).toBe("fl");
  });
});
