import { describe, expect, it } from "vitest";
import { newClip, type NoteRingsClip } from "@/shared/effect-clips";
import { emptyMotifMap } from "@/shared/motifs";
import { MOTIF_COLORS } from "@/shared/motif-effects";
import {
  buildClipRingIndex,
  buildEffectFx,
  effectSprites,
  envelopeAt,
  motifKeyAt,
  motifParticlesAt,
  motifRingsAt,
  partLine,
  phrasesIn,
  type ParticleStage,
} from "@/lib/visualizer";
import { defaultDisplay } from "@/lib/store/display-defaults";
import { fakeComposed } from "./composed";
import { makeInfoMap, type N } from "../motifs/helpers";

// 4/4 at 60 bpm: one beat = 1 s, one bar = 4 s
const run = (start: number, count: number, step = 0.5, root = 60): N[] => Array.from({ length: count }, (_, i) => [root + (i % 5), start + i * step, step]);
const infoMap = makeInfoMap([
  // bar 1–2: 8 eighth notes, a 1 s rest, 4 more; bars 3–4: another run
  { id: "vln", notes: [...run(0, 8), ...run(5, 4), ...run(8, 8)] },
  { id: "vla", notes: run(0, 8, 0.5, 55) },
  { id: "vc", notes: run(8, 8, 0.5, 48) },
]);

function clip(fields: Partial<NoteRingsClip> & { id: string }): NoteRingsClip {
  return {
    ...newClip({ id: fields.id, name: fields.name ?? fields.id, start: { bar: 1, beat: 1 }, end: { bar: 5, beat: 1 }, parts: ["vln"] }),
    ...fields,
  };
}

const stage: ParticleStage = {
  aspect: 16 / 9,
  position: (id) => ({ vln: { x: 0.3, y: 0.6 }, vla: { x: 0.5, y: 0.6 }, vc: { x: 0.7, y: 0.6 } })[id],
  ringRadius: () => 0.03,
  glows: [],
};

describe("partLine and phrasesIn", () => {
  it("keeps the top note of each chord and splits at rests and at maxNotes", () => {
    const im = makeInfoMap([{ id: "p", notes: [[60, 0, 1], [64, 0, 1], [62, 1, 1], [65, 4, 1], [67, 5, 1]] }]);
    const line = partLine(im.instruments[0]);
    expect(line.map((n) => n.pitch)).toEqual([64, 62, 65, 67]);
    expect(phrasesIn(line, 0, 16, { gap: 0.5, maxNotes: 12 }).map((p) => p.length)).toEqual([2, 2]);
    expect(phrasesIn(line, 0, 16, { gap: 3, maxNotes: 3 }).map((p) => p.length)).toEqual([3, 1]);
  });

  it("only takes notes that start inside the span", () => {
    const line = partLine(infoMap.instruments[0]);
    const phrases = phrasesIn(line, 1, 4, { gap: 0.5, maxNotes: 12 });
    expect(phrases.flat().map((n) => n.time)).toEqual([1, 1.5, 2, 2.5, 3, 3.5]);
  });
});

describe("buildClipRingIndex", () => {
  it("makes one ring per phrase for the clip's parts only, inside its bars", () => {
    const index = buildClipRingIndex(infoMap, [clip({ id: "a", end: { bar: 3, beat: 1 } })]);
    expect(index.entries.map((e) => [e.partId, e.onsets.length, e.startTime])).toEqual([
      ["vln", 8, 0],
      ["vln", 4, 5],
    ]);
    expect(index.entries.every((e) => e.envelope && e.envelope.start === 0 && e.envelope.end === 8)).toBe(true);
  });

  it("skips muted clips and clips without parts", () => {
    expect(buildClipRingIndex(infoMap, [clip({ id: "a", enabled: false })]).entries).toHaveLength(0);
    expect(buildClipRingIndex(infoMap, [clip({ id: "a", parts: [] })]).entries).toHaveLength(0);
  });

  it("lets the later clip win where two cover the same part", () => {
    const low = clip({ id: "low", parts: ["vln", "vla"] });
    const high = clip({ id: "high", start: { bar: 1, beat: 1 }, end: { bar: 2, beat: 1 }, parts: ["vln"] });
    const index = buildClipRingIndex(infoMap, [low, high]);
    const vln = index.parts.get("vln")!;
    // bar 1 of the violin belongs to `high`; `low` picks up after it
    expect(vln.filter((e) => e.startTime < 4).every((e) => e.motifId === "high")).toBe(true);
    expect(vln.some((e) => e.motifId === "low" && e.startTime >= 4)).toBe(true);
    // the viola isn't in `high`, so `low` keeps it
    expect(index.parts.get("vla")!.every((e) => e.motifId === "low")).toBe(true);
  });

  it("gives two clips different auto colors, and honors explicit looks", () => {
    const a = clip({ id: "a", end: { bar: 3, beat: 1 } });
    const b = clip({ id: "b", start: { bar: 3, beat: 1 }, end: { bar: 5, beat: 1 }, look: { color: "rose", preset: "petals", ring: "corners", reach: "close", intensity: 0.5 } });
    const index = buildClipRingIndex(infoMap, [a, b]);
    const sa = index.styles.get("a")!;
    const sb = index.styles.get("b")!;
    expect(sa.colorId).not.toBe(sb.colorId);
    expect(sb).toMatchObject({ colorId: "rose", preset: "petals", ring: "corners", reach: "close", intensity: 0.5 });
  });

  it("applies a part override on top of the clip look, with its own key row when it looks different", () => {
    const c = clip({ id: "a", parts: ["vln", "vla"], end: { bar: 3, beat: 1 }, look: { color: "ice" }, partLooks: { vla: { color: "rose" } } });
    const index = buildClipRingIndex(infoMap, [c]);
    const vla = index.parts.get("vla")![0].style;
    const vln = index.parts.get("vln")![0].style;
    expect(vln.colorId).toBe("ice");
    expect(vla.colorId).toBe("rose");
    expect(vla.keyId).toBe("a::vla");
    const key = motifKeyAt(index, 1);
    expect(key.map((k) => k.motifId).sort()).toEqual(["a", "a::vla"]);
    expect(key.every((k) => k.active)).toBe(true);
  });

  it("counts phrases that start together across parts as doublings", () => {
    const index = buildClipRingIndex(infoMap, [clip({ id: "a", parts: ["vln", "vla"], end: { bar: 2, beat: 1 } })]);
    const first = index.entries.filter((e) => e.startTime === 0);
    expect(first).toHaveLength(2);
    expect(first.every((e) => e.doublings === 2)).toBe(true);
    expect(first.filter((e) => e.lead)).toHaveLength(1);
  });
});

describe("clip envelope", () => {
  it("is a hard cut with no fades and a linear ramp with them", () => {
    const cut = { start: 2, end: 6, fadeIn: 0, fadeOut: 0 };
    expect([1.99, 2, 5.99, 6].map((t) => envelopeAt(cut, t))).toEqual([0, 1, 1, 0]);
    const fade = { start: 2, end: 6, fadeIn: 1, fadeOut: 2 };
    expect(envelopeAt(fade, 2.5)).toBeCloseTo(0.5);
    expect(envelopeAt(fade, 4)).toBeCloseTo(1);
    expect(envelopeAt(fade, 5)).toBeCloseTo(0.5);
    // reduced motion cuts instead of fading
    expect(envelopeAt(fade, 2.5, true)).toBe(1);
  });

  it("fades the ring and hides it after a hard cut, even while the note still sounds", () => {
    // the clip ends at bar 1 beat 3 (2 s), mid-phrase
    const cutIndex = buildClipRingIndex(infoMap, [clip({ id: "a", end: { bar: 1, beat: 3 } })]);
    expect(motifRingsAt(cutIndex, 1.9)).toHaveLength(1);
    expect(motifRingsAt(cutIndex, 2.1)).toHaveLength(0);
    const fadeIndex = buildClipRingIndex(infoMap, [clip({ id: "a", end: { bar: 3, beat: 1 }, fadeIn: 2 })]);
    const early = motifRingsAt(fadeIndex, 1)[0].opacity;
    const later = motifRingsAt(fadeIndex, 3)[0].opacity;
    expect(early).toBeGreaterThan(0);
    expect(early).toBeLessThan(later);
  });

  it("cross-fades into a later clip over its fade-in, and back over its fade-out", () => {
    const earlier = { start: 0, end: 16, fadeIn: 0, fadeOut: 0 };
    const later = { start: 4, end: 12, fadeIn: 2, fadeOut: 1 };
    const yielding = { ...earlier, yieldTo: [later] };
    for (const t of [3, 4, 4.5, 5, 6, 10, 11.25, 11.5, 12, 13]) {
      // the two always add up to the earlier clip's full strength
      expect(envelopeAt(yielding, t) + envelopeAt(later, t)).toBeCloseTo(1);
    }
    expect(envelopeAt(yielding, 5)).toBeCloseTo(0.5);
    expect(envelopeAt(yielding, 8)).toBe(0);
    // reduced motion cuts: none of the earlier clip inside the later one
    expect([3.9, 4, 11.9, 12].map((t) => envelopeAt(yielding, t, true))).toEqual([1, 0, 0, 1]);
  });

  it("keeps the earlier clip's notes through the later clip's fade-in, and cross-fades its rings", () => {
    // low covers bars 1–4 on the violin; high takes over from bar 2 with a 2 s fade-in
    const low = clip({ id: "low" });
    const high = clip({ id: "high", start: { bar: 2, beat: 1 }, end: { bar: 5, beat: 1 }, fadeIn: 2 });
    const index = buildClipRingIndex(infoMap, [low, high]);
    const vln = index.parts.get("vln")!;
    // the violin's bar-2 phrase (5–6.5 s) starts inside the fade: both clips draw it
    expect(vln.filter((e) => e.startTime === 5).map((e) => e.motifId).sort()).toEqual(["high", "low"]);
    // past the fade (6 s on) only `high` has notes
    expect(vln.filter((e) => e.motifId === "low").every((e) => e.startTime < 6)).toBe(true);
    // mid-fade the two rings share the strength instead of `high` rising from darkness
    const at = (t: number) => Object.fromEntries(motifRingsAt(index, t).map((r) => [r.motifId, r.opacity]));
    const mid = at(5.5);
    expect(mid.low).toBeGreaterThan(0);
    expect(mid.high).toBeGreaterThan(0);
    expect(at(7).low).toBeUndefined();
    // the hand-off is per part: the viola isn't in `high`, so `low` keeps its full envelope there
    const vla = buildClipRingIndex(infoMap, [clip({ id: "low", parts: ["vln", "vla"] }), high]).parts.get("vla")!;
    expect(vla.every((e) => !e.envelope?.yieldTo)).toBe(true);
  });

  it("cross-fades particles too: both clips throw them during the hand-off, only the later one after", () => {
    const clips = [
      clip({ id: "low", look: { color: "lime", effect: "trail" } }),
      clip({ id: "high", start: { bar: 2, beat: 1 }, end: { bar: 5, beat: 1 }, fadeIn: 2, look: { color: "rose", effect: "trail" } }),
    ];
    const fx = buildEffectFx(infoMap, { motifMode: "clips", effectClips: clips }, null);
    const colors = (t: number) => new Set(motifParticlesAt(fx.index, fx.events, t, stage).map((p) => p.color));
    expect([...colors(5.6)]).toEqual(expect.arrayContaining([MOTIF_COLORS.lime, MOTIF_COLORS.rose]));
    expect(colors(7.5).has(MOTIF_COLORS.lime)).toBe(false);
  });

  it("is today's hard cut when the later clip has no fade-in", () => {
    const index = buildClipRingIndex(infoMap, [clip({ id: "low" }), clip({ id: "high", start: { bar: 2, beat: 1 }, end: { bar: 5, beat: 1 } })]);
    expect(index.parts.get("vln")!.filter((e) => e.motifId === "low").every((e) => e.startTime < 4)).toBe(true);
  });

  it("stops particles at a hard cut", () => {
    const index = buildClipRingIndex(infoMap, [clip({ id: "a", end: { bar: 1, beat: 3 }, look: { effect: "burst" } })]);
    const fx = buildEffectFx(infoMap, { motifMode: "clips", effectClips: [clip({ id: "a", end: { bar: 1, beat: 3 }, look: { effect: "burst" } })] }, null);
    expect(motifParticlesAt(fx.index, fx.events, 1.8, stage).length).toBeGreaterThan(0);
    expect(motifParticlesAt(fx.index, fx.events, 2.2, stage)).toHaveLength(0);
    expect(index.entries.length).toBeGreaterThan(0);
  });
});

describe("buildEffectFx", () => {
  it("uses kept motifs in auto mode and clips in clips mode", () => {
    const clips = [clip({ id: "a" })];
    expect(buildEffectFx(infoMap, { motifMode: "auto", effectClips: clips }, emptyMotifMap()).index.entries).toHaveLength(0);
    expect(buildEffectFx(infoMap, { effectClips: clips }, emptyMotifMap()).index.entries).toHaveLength(0);
    expect(buildEffectFx(infoMap, { motifMode: "clips", effectClips: clips }, emptyMotifMap()).index.entries.length).toBeGreaterThan(0);
  });

  it("draws nothing when note rings are hidden, in either mode (ADR 0040)", () => {
    const clips = [clip({ id: "a" })];
    expect(buildEffectFx(infoMap, { motifMode: "clips", effectClips: clips, hiddenEffects: ["note-rings"] }, emptyMotifMap()).index.entries).toHaveLength(0);
    expect(buildEffectFx(infoMap, { motifMode: "clips", effectClips: clips, hiddenEffects: ["spotlight"] }, emptyMotifMap()).index.entries.length).toBeGreaterThan(0);
    expect(buildEffectFx(infoMap, { motifMode: "auto", effectClips: clips, hiddenEffects: ["note-rings"] }, emptyMotifMap()).events).toEqual([]);
  });

  it("draws rings only for visible parts, and never touches the glows", () => {
    const display = { ...defaultDisplay(infoMap), motifMode: "clips" as const, effectClips: [clip({ id: "a", parts: ["vln", "vla"] })] };
    const fx = buildEffectFx(infoMap, display, null);
    const composed = fakeComposed(infoMap, display);
    const before = structuredClone(composed);
    const withFx = effectSprites(infoMap, display, { fx, layers: null }, composed, { time: 1, reducedMotion: false });
    // the composed glow frame is read, never changed
    expect(composed).toEqual(before);
    expect(withFx.rings.map((r) => r.partId).sort()).toEqual(["vla", "vln"]);
    const hiddenDisplay = { ...display, visibleParts: ["vln"] };
    const hidden = effectSprites(infoMap, hiddenDisplay, { fx, layers: null }, fakeComposed(infoMap, hiddenDisplay), { time: 1, reducedMotion: false });
    expect(hidden.rings.map((r) => r.partId)).toEqual(["vln"]);
  });
});
