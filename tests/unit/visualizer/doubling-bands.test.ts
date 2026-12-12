import { describe, expect, it } from "vitest";
import { buildEffectLayers, effectSprites, bandKeyItems, bendFor, partColor, BAND_ALPHA, BAND_GROW, BAND_KEY_COLOR } from "@/lib/visualizer";
import { newEffectClip, parseEffectClips, type DoublingBandsClip } from "@/shared/effect-clips";
import { defaultDisplay } from "@/lib/store/display-defaults";
import { fakeComposed } from "./composed";
import { makeInfoMap, place } from "../motifs/helpers";

const LINE: Array<[number, number]> = [
  [0, 1],
  [2, 0.5],
  [4, 0.5],
  [5, 1],
  [7, 1],
];
// vln and fl double from 0 to 8 (fl an octave up); ob joins in unison at 4
const infoMap = makeInfoMap([
  { id: "vln", notes: [...place(LINE, 67, 0), ...place(LINE, 67, 4)] },
  { id: "fl", section: "Woodwinds", notes: [...place(LINE, 79, 0), ...place(LINE, 79, 4)] },
  { id: "ob", section: "Woodwinds", notes: place(LINE, 67, 4) },
  { id: "vc", notes: [[48, 0, 8]] },
]);

const clip = (over: Partial<DoublingBandsClip> = {}): DoublingBandsClip => ({
  ...(newEffectClip("doubling-bands", { id: "b", name: "Together", start: { bar: 1, beat: 1 }, end: { bar: 3, beat: 1 }, parts: [] }) as DoublingBandsClip),
  fadeIn: 0,
  fadeOut: 0,
  ...over,
});

function setup(c: DoublingBandsClip = clip()) {
  const display = { ...defaultDisplay(infoMap), motifMode: "clips" as const, effectClips: [c] };
  // seats far enough apart that rims never touch
  display.positions = { vln: { x: 0.2, y: 0.7 }, fl: { x: 0.5, y: 0.3 }, ob: { x: 0.3, y: 0.45 }, vc: { x: 0.5, y: 0.7 } };
  const layers = buildEffectLayers(infoMap, display);
  const at = (time: number, reducedMotion = false, offset?: { x: number; y: number }) =>
    effectSprites(infoMap, display, { fx: null, layers }, fakeComposed(infoMap, display, { offset }), { time, reducedMotion });
  return { display, layers, at };
}

describe("doubling bands (ADR 0041)", () => {
  it("parses and clamps a stored clip", () => {
    const [parsed] = parseEffectClips([{ ...clip(), minNotes: 40 }]);
    expect(parsed).toMatchObject({ effect: "doubling-bands", match: "unison", minNotes: 8, pulses: true });
    // the old palette setting is dropped: bands take their parts' colors
    expect(parseEffectClips([{ ...clip(), color: "lime" }])[0]).not.toHaveProperty("color");
  });

  it("builds one layer with the kinds of band it holds", () => {
    const { layers } = setup();
    expect(layers.bands).toHaveLength(1);
    expect(layers.bands[0].relations).toEqual(["unison", "octave"]);
  });

  it("draws one ribbon per tree edge, rim to rim, at a fixed brightness", () => {
    const { at, display } = setup();
    const early = at(1);
    expect(early.bands).toHaveLength(1);
    const b = early.bands[0];
    expect(b.kind).toBe("octave");
    expect(b.alpha).toBeCloseTo(BAND_ALPHA);
    // each end takes its own glow's color (strings at the violin end, woodwinds at the flute end)
    expect(new Set([b.colorA, b.colorB])).toEqual(new Set([partColor(infoMap, display, "vln"), partColor(infoMap, display, "fl")]));
    // starts outside the violin's glow, not at its center
    const seat = display.positions.vln;
    expect(Math.hypot(b.x0 - seat.x, b.y0 - seat.y)).toBeGreaterThan(0.01);
    // three members later: two ribbons
    expect(at(5).bands).toHaveLength(2);
  });

  it("follows the glows as drawn", () => {
    const { at } = setup();
    const a = at(1).bands[0];
    const moved = at(1, false, { x: 0.05, y: 0 }).bands[0];
    expect(moved.x0).toBeCloseTo(a.x0 + 0.05);
    expect(moved.x1).toBeCloseTo(a.x1 + 0.05);
  });

  it("grows toward a joining part, and pulses on shared notes", () => {
    const { at } = setup();
    const joining = at(4 + BAND_GROW / 2).bands.find((b) => b.kind === "unison")!;
    expect(joining.reach).toBeCloseTo(0.5);
    expect(at(1.05).bands[0].pulses.length).toBeGreaterThan(0);
  });

  it("reduced motion: no pulses, no growing", () => {
    const { at } = setup();
    const b = at(4.02, true).bands.find((x) => x.kind === "unison")!;
    expect(b.reach).toBe(1);
    expect(b.pulses).toHaveLength(0);
  });

  it("is the same frame for the same time", () => {
    const { at } = setup();
    expect(at(5.3)).toEqual(at(5.3));
  });

  it("shows nothing for hidden parts or a hidden effect type", () => {
    const { display } = setup();
    const hidden = buildEffectLayers(infoMap, { ...display, visibleParts: ["vln", "vc"] });
    expect(hidden.bands).toHaveLength(0);
    expect(buildEffectLayers(infoMap, { ...display, hiddenEffects: ["doubling-bands"] }).bands).toHaveLength(0);
  });

  it("has key rows per kind, lit while they show", () => {
    const { layers } = setup();
    expect(bandKeyItems(layers.bands, null).map((r) => r.bandKind)).toEqual(["unison", "octave"]);
    expect(bandKeyItems(layers.bands, 1).map((r) => r.bandKind)).toEqual(["octave"]);
    expect(bandKeyItems(layers.bands, 5).every((r) => r.active)).toBe(true);
    // neutral glyphs: the colors on stage are the parts' own
    expect(bandKeyItems(layers.bands, null).every((r) => r.color === BAND_KEY_COLOR)).toBe(true);
  });

  it("bends away from a seat in the way, and arcs gently otherwise", () => {
    const p = { x: 0.2, y: 0.5 };
    const q = { x: 0.8, y: 0.5 };
    const free = bendFor(p, q, [], 16 / 9);
    expect(Math.abs(free)).toBeGreaterThan(0);
    const above = bendFor(p, q, [{ x: 0.5, y: 0.49 }], 16 / 9);
    const below = bendFor(p, q, [{ x: 0.5, y: 0.51 }], 16 / 9);
    expect(Math.sign(above)).toBe(-Math.sign(below));
  });
});
