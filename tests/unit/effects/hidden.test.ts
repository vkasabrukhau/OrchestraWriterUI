import { describe, expect, it } from "vitest";
import { parseHiddenEffects, withEffectHidden } from "@/shared/effect-clips";
import { readEffectExtras } from "@/shared/display";

describe("hidden effect types (ADR 0040)", () => {
  it("toggles one type, keeps effect order, and clears to undefined", () => {
    expect(withEffectHidden(undefined, "pitch-trail", true)).toEqual(["pitch-trail"]);
    expect(withEffectHidden(["pitch-trail"], "spotlight", true)).toEqual(["spotlight", "pitch-trail"]);
    expect(withEffectHidden(["spotlight"], "spotlight", true)).toEqual(["spotlight"]);
    expect(withEffectHidden(["spotlight"], "spotlight", false)).toBeUndefined();
  });

  it("parses strictly for the API and leniently for .ovproj import", () => {
    expect(readEffectExtras({ hiddenEffects: ["pitch-trail", "spotlight", "spotlight"] }).hiddenEffects).toEqual(["spotlight", "pitch-trail"]);
    expect(readEffectExtras({}).hiddenEffects).toBeUndefined();
    expect(() => readEffectExtras({ hiddenEffects: ["glitter"] })).toThrow();
    expect(() => readEffectExtras({ hiddenEffects: "spotlight" })).toThrow();
    expect(parseHiddenEffects(["glitter", "rhythm-line", 3], { lenient: true })).toEqual(["rhythm-line"]);
    expect(parseHiddenEffects("nope", { lenient: true })).toEqual([]);
  });
});
