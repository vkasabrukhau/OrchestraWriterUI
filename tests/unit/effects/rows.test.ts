import { describe, expect, it } from "vitest";
import { packClipRows } from "@/lib/effects/rows";

describe("packClipRows", () => {
  it("puts clips that overlap on separate rows, later ones above", () => {
    const r = packClipRows([
      { id: "a", start: 0, end: 8 },
      { id: "b", start: 4, end: 12 },
      { id: "c", start: 8, end: 16 }, // touches a's end: shares row 0
      { id: "d", start: 5, end: 6 }, // overlaps a and b
    ]);
    expect(Object.fromEntries(r.rowOf)).toEqual({ a: 0, b: 1, c: 0, d: 2 });
    expect(r.count).toBe(3);
  });

  it("has one row when empty and shares the top row past the cap", () => {
    expect(packClipRows([]).count).toBe(1);
    const many = Array.from({ length: 5 }, (_, i) => ({ id: `c${i}`, start: 0, end: 4 }));
    const r = packClipRows(many, 3);
    expect([...r.rowOf.values()]).toEqual([0, 1, 2, 2, 2]);
    expect(r.count).toBe(3);
  });
});
