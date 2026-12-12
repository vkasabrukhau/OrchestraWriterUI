import { describe, expect, it } from "vitest";
import { DEFAULT_MOTIF_EFFECTS, MotifEffectsShapeError, parseMotifEffects } from "@/shared/motif-effects";

describe("parseMotifEffects", () => {
  it("accepts the defaults and per-motif styles, dropping unknown keys", () => {
    expect(parseMotifEffects(DEFAULT_MOTIF_EFFECTS)).toEqual(DEFAULT_MOTIF_EFFECTS);
    const parsed = parseMotifEffects({ ...DEFAULT_MOTIF_EFFECTS, extra: 1, styles: { m1: { preset: "sparks", color: "ice", effect: "trail", ring: "corners", beam: "accelerate", junk: true } } });
    expect(parsed).toEqual({ ...DEFAULT_MOTIF_EFFECTS, styles: { m1: { preset: "sparks", color: "ice", effect: "trail", ring: "corners", beam: "accelerate" } } });
  });

  it("refuses wrong values with a readable message", () => {
    const bad: unknown[] = [
      null,
      [],
      { ...DEFAULT_MOTIF_EFFECTS, reach: "far" },
      { ...DEFAULT_MOTIF_EFFECTS, fadeOverGlows: "yes" },
      { ...DEFAULT_MOTIF_EFFECTS, styles: [] },
      { ...DEFAULT_MOTIF_EFFECTS, styles: { m: { color: "#ff0000" } } },
      { ...DEFAULT_MOTIF_EFFECTS, styles: { m: { preset: "confetti" } } },
      { ...DEFAULT_MOTIF_EFFECTS, styles: Object.fromEntries(Array.from({ length: 201 }, (_, i) => [`m${i}`, {}])) },
    ];
    for (const value of bad) expect(() => parseMotifEffects(value)).toThrow(MotifEffectsShapeError);
  });
});
