import { describe, expect, it } from "vitest";
import {
  EffectClipsShapeError,
  MAX_CLIPS,
  newClip,
  newEffectClip,
  type NoteRingsClip,
  type PitchTrailClip,
  parseEffectClips,
  parseMotifMode,
  partLook,
  pruneClipParts,
  scorePosAt,
  scoreTimeOf,
} from "@/shared/effect-clips";
import { makeInfoMap } from "./helpers";

// 4/4 at 60 bpm: 4 s bars, 3 bars
const infoMap = makeInfoMap([{ id: "p", notes: [[60, 0, 12]] }]);
const base = () => newClip({ id: "c1", name: "Effect 1", start: { bar: 1, beat: 1 }, end: { bar: 2, beat: 3 }, parts: ["p"] });

describe("score positions", () => {
  it("round-trips bar + beat and score seconds", () => {
    expect(scoreTimeOf(infoMap, { bar: 2, beat: 3 })).toBe(6);
    expect(scorePosAt(infoMap, 6)).toEqual({ bar: 2, beat: 3 });
    expect(scorePosAt(infoMap, 6.4)).toEqual({ bar: 2, beat: 3 });
    expect(scorePosAt(infoMap, 6.4, 0.5)).toEqual({ bar: 2, beat: 3.5 });
    expect(scorePosAt(infoMap, 6.4, 0)).toEqual({ bar: 2, beat: 3.4 });
  });

  it("rolls the last beat over to the next bar, and the end past the last bar", () => {
    expect(scorePosAt(infoMap, 3.8)).toEqual({ bar: 2, beat: 1 });
    expect(scorePosAt(infoMap, 12)).toEqual({ bar: 4, beat: 1 });
    expect(scoreTimeOf(infoMap, { bar: 4, beat: 1 })).toBe(12);
  });

  it("follows bars of different lengths (repeats, tempo changes)", () => {
    const uneven = { ...infoMap, measures: [{ number: 1, startTime: 0, duration: 4 }, { number: 2, startTime: 4, duration: 2 }, { number: 3, startTime: 6, duration: 6 }] };
    expect(scoreTimeOf(uneven, { bar: 2, beat: 3 })).toBe(5);
    expect(scorePosAt(uneven, 5)).toEqual({ bar: 2, beat: 3 });
    expect(scorePosAt(uneven, 7.5)).toEqual({ bar: 3, beat: 2 });
  });
});

describe("parseEffectClips", () => {
  it("accepts a clip and drops unknown keys", () => {
    const parsed = parseEffectClips([{ ...base(), extra: 1, look: { color: "rose", junk: true } }]);
    expect(parsed).toEqual([{ ...base(), look: { color: "rose" } }]);
  });

  it("clamps ranges", () => {
    const [c] = parseEffectClips([{ ...base(), fadeIn: 99, fadeOut: -1, phrasing: { gap: 0, maxNotes: 500 }, look: { intensity: 9 } }]) as NoteRingsClip[];
    expect(c.fadeIn).toBe(4);
    expect(c.fadeOut).toBe(0);
    expect(c.phrasing).toEqual({ gap: 0.1, maxNotes: 32 });
    expect(c.look.intensity).toBe(1.5);
  });

  it("rejects wrong shapes with a readable message", () => {
    expect(() => parseEffectClips({})).toThrow(EffectClipsShapeError);
    expect(() => parseEffectClips([{ ...base(), effect: "explode" }])).toThrow(/effect must be one of/);
    expect(() => parseEffectClips([{ ...base(), look: { color: "#ff0000" } }])).toThrow(/color must be one of/);
    expect(() => parseEffectClips([{ ...base(), start: { bar: 0, beat: 1 } }])).toThrow(/bar must be 1 or more/);
    expect(() => parseEffectClips([base(), base()])).toThrow(/two clips with id/);
    expect(() => parseEffectClips(Array.from({ length: MAX_CLIPS + 1 }, (_, i) => ({ ...base(), id: `c${i}` })))).toThrow(/at most/);
    expect(() => parseMotifMode("sometimes")).toThrow(EffectClipsShapeError);
  });
});

describe("partLook and pruneClipParts", () => {
  it("lets a part override win field by field", () => {
    const c = { ...base(), look: { color: "ice" as const, preset: "sparks" as const }, partLooks: { p: { color: "rose" as const } } };
    expect(partLook(c, "p")).toEqual({ color: "rose", preset: "sparks" });
    expect(partLook(c, "q")).toEqual({ color: "ice", preset: "sparks" });
  });

  it("drops parts the score no longer has", () => {
    const c = { ...base(), parts: ["p", "gone"], partLooks: { gone: { color: "rose" as const } } };
    const [pruned] = pruneClipParts([c], new Set(["p"])) as NoteRingsClip[];
    expect(pruned.parts).toEqual(["p"]);
    expect(pruned.partLooks).toEqual({});
  });
});

describe("spotlight, rhythm line and pitch trail clips", () => {
  const fields = { id: "c2", name: "Effect 2", start: { bar: 1, beat: 1 }, end: { bar: 2, beat: 1 }, parts: ["p"] };

  it("creates each type with its defaults and round-trips it", () => {
    const spot = newEffectClip("spotlight", fields);
    const line = newEffectClip("rhythm-line", { ...fields, id: "c3" });
    const trail = newEffectClip("pitch-trail", { ...fields, id: "c4" });
    expect(spot).toMatchObject({ effect: "spotlight", darkness: 0.6, feather: 0.1, parts: ["p"] });
    expect(line).toMatchObject({ effect: "rhythm-line", accent: "beat", hideResting: false, parts: [] });
    expect(trail).toMatchObject({ effect: "pitch-trail", angle: 0, head: { distance: 0.035, direction: 0 }, heads: {}, length: 2.5, range: "part" });
    expect(parseEffectClips([spot, line, trail])).toEqual([spot, line, trail]);
  });

  it("keeps a note-rings clip exactly as it was stored", () => {
    expect(parseEffectClips([base()])).toEqual([base()]);
  });

  it("clamps and wraps the new settings and drops keys of other types", () => {
    const [spot, line, trail] = parseEffectClips([
      { ...newEffectClip("spotlight", fields), darkness: 5, feather: 0, phrasing: { gap: 1, maxNotes: 4 } },
      { ...newEffectClip("rhythm-line", { ...fields, id: "c3" }), parts: ["p"] },
      { ...newEffectClip("pitch-trail", { ...fields, id: "c4" }), angle: -90, head: { distance: 9, direction: 450 }, heads: { p: { dx: 3, dy: -0.1 } }, length: 0 },
    ]);
    expect(spot).toMatchObject({ darkness: 0.9, feather: 0.04 });
    expect(spot).not.toHaveProperty("phrasing");
    expect(line.parts).toEqual([]);
    const t = trail as PitchTrailClip;
    expect(t.angle).toBe(270);
    expect(t.head).toEqual({ distance: 0.2, direction: 90 });
    expect(t.heads).toEqual({ p: { dx: 1, dy: -0.1 } });
    expect(t.length).toBe(1);
  });

  it("rejects a wrong accent or range with a readable message", () => {
    expect(() => parseEffectClips([{ ...newEffectClip("rhythm-line", fields), accent: "loud" }])).toThrow(/accent must be one of beat, even/);
    expect(() => parseEffectClips([{ ...newEffectClip("pitch-trail", fields), range: "wide" }])).toThrow(/range must be one of/);
    expect(() => parseEffectClips([{ ...newEffectClip("spotlight", fields), darkness: "dark" }])).toThrow(/darkness must be a number/);
  });

  it("prunes dragged heads of parts the score no longer has", () => {
    const trail = { ...(newEffectClip("pitch-trail", { ...fields, parts: ["p", "gone"] }) as PitchTrailClip), heads: { gone: { dx: 0.1, dy: 0 }, p: { dx: 0, dy: 0.1 } } };
    const [pruned] = pruneClipParts([trail], new Set(["p"])) as PitchTrailClip[];
    expect(pruned.parts).toEqual(["p"]);
    expect(pruned.heads).toEqual({ p: { dx: 0, dy: 0.1 } });
  });
});
