import { describe, expect, it } from "vitest";
import { cleanRecentEffects, newClip } from "@/shared/effect-clips";
import type { EffectDef } from "@/lib/effects/registry";
import { EFFECTS, effectDef, isEffectType } from "@/lib/effects/registry";
import { flatEffects, matchScore, searchEffects } from "@/lib/effects/search";

// a made-up catalog so ranking can be tested beyond the one real effect
const fake = (type: string, name: string, category: EffectDef["category"], keywords: string[] = [], description = ""): EffectDef =>
  ({ type, name, category, keywords, description, target: "parts", defaultBars: 4, create: newClip }) as unknown as EffectDef;
const CATALOG = [
  fake("note-rings", "Note rings", "Parts", ["motif", "particles"], "A ring fills note by note."),
  fake("ripple", "Entrance ripple", "Parts", ["entry"], "A ring spreads when a part comes in."),
  fake("callout", "Callout", "Text", ["label", "caption"], "Your words pinned to a part."),
  fake("spotlight", "Spotlight", "Stage", ["focus", "dim"], "Darkens the stage around chosen parts."),
];
const types = (q: string, recents: string[] = []) => flatEffects(searchEffects(q, recents as never, { effects: CATALOG })).map((d) => d.type);

describe("effect registry", () => {
  it("has one entry per effect type and finds them", () => {
    for (const def of EFFECTS) expect(effectDef(def.type)).toBe(def);
    expect(isEffectType("note-rings")).toBe(true);
    expect(isEffectType("fireworks")).toBe(false);
    expect(EFFECTS.map((d) => d.type)).toEqual(["note-rings", "spotlight", "rhythm-line", "pitch-trail", "doubling-bands"]);
  });

  it("finds the real effects by their words", () => {
    const real = (q: string) => flatEffects(searchEffects(q, [])).map((d) => d.type);
    expect(real("beat")[0]).toBe("rhythm-line");
    expect(real("melody")[0]).toBe("pitch-trail");
    expect(real("dim")[0]).toBe("spotlight");
    expect(real("unison")[0]).toBe("doubling-bands");
  });
});

describe("searchEffects", () => {
  it("ranks name prefix, then word prefix, then keyword, then description", () => {
    const ripple = CATALOG[1];
    const scores = ["entr", "ripp", "entry", "nce rip", "comes in"].map((q) => matchScore(ripple, q));
    expect(scores).toEqual([5, 4, 3, 2, 1]);
    expect(types("ri")).toEqual(["note-rings", "ripple"]); // word prefix "rings" and "ripple" tie: registry order
    expect(types("caption")).toEqual(["callout"]);
    expect(types("darkens")).toEqual(["spotlight"]);
    expect(types("zzz")).toEqual([]);
  });

  it("breaks ties by recent use", () => {
    expect(types("ri", ["ripple"])).toEqual(["ripple", "note-rings"]);
  });

  it("lists recents first and then categories when the query is empty", () => {
    const groups = searchEffects("", ["callout"] as never, { effects: CATALOG });
    expect(groups.map((g) => g.label)).toEqual(["Recent", "Parts", "Stage"]); // Text held only the recent one
    expect(types("", ["callout"])).toEqual(["callout", "note-rings", "ripple", "spotlight"]);
    const library = searchEffects("", ["callout"] as never, { effects: CATALOG, repeatRecents: true });
    expect(library.map((g) => g.label)).toEqual(["Recent", "Parts", "Stage", "Text"]);
  });

  it("ignores recents that are not in the catalog", () => {
    expect(searchEffects("", ["gone"] as never, { effects: CATALOG })[0].label).toBe("Parts");
  });
});

describe("cleanRecentEffects", () => {
  it("drops unknown types and repeats and keeps five", () => {
    expect(cleanRecentEffects(["note-rings", "bogus", 3, "note-rings"])).toEqual(["note-rings"]);
    expect(cleanRecentEffects(Array(9).fill("note-rings")).length).toBe(1);
  });
});
