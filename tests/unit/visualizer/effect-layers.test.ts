import { describe, expect, it } from "vitest";
import { newEffectClip, type EffectClip, type PitchTrailClip, type RhythmLineClip, type SpotlightClip } from "@/shared/effect-clips";
import type { DisplaySettings } from "@/shared/project-file";
import {
  RHYTHM_LINE,
  TRAIL_PARTICLE_CAP,
  beatStrength,
  buildEffectLayers,
  effectSprites,
  shadeOf,
  pitchTrailsAt,
  rhythmLineAt,
  spotlightAt,
  trailHead,
  trailKeyItems,
  type EffectStage,
} from "@/lib/visualizer";
import { makeInfoMap, type N } from "../motifs/helpers";
import { fakeComposed } from "./composed";

// 4/4 at 60 bpm: one beat = 1 s, one bar = 4 s
const scale = (start: number, pitches: number[], step = 1): N[] => pitches.map((p, i) => [p, start + i * step, step]);
const infoMap = makeInfoMap([
  { id: "vln", section: "Strings", notes: scale(0, [60, 62, 64, 65, 67, 69, 71, 72, 74, 76, 77, 79, 81, 83, 84, 86]) },
  { id: "hn", section: "Brass", notes: [...scale(0, [53, 65], 2), [74, 4, 0.5], [77, 4.5, 0.5], [53, 6, 2]] },
  { id: "cb", section: "Strings", notes: scale(0, [40, 40, 40, 40], 4) },
]);

const SEATS: Record<string, { x: number; y: number }> = { vln: { x: 0.3, y: 0.6 }, hn: { x: 0.2, y: 0.3 }, cb: { x: 0.8, y: 0.6 } };
const stage: EffectStage = {
  aspect: 16 / 9,
  position: (id) => SEATS[id],
  color: (id) => (id === "hn" ? "#e8705e" : "#e2b04c"),
  sectionColor: (s) => ({ Strings: "#e2b04c", Woodwinds: "#5cba9a", Brass: "#e8705e", Percussion: "#9298e0", Other: "#c98bc9" })[s],
};

const fields = (id: string, parts: string[], bars: [number, number] = [1, 5]) => ({ id, name: id, start: { bar: bars[0], beat: 1 }, end: { bar: bars[1], beat: 1 }, parts });
const spot = (id: string, parts: string[], extra: Partial<SpotlightClip> = {}, bars?: [number, number]) => ({ ...(newEffectClip("spotlight", fields(id, parts, bars)) as SpotlightClip), fadeIn: 0, fadeOut: 0, ...extra });
const line = (id: string, extra: Partial<RhythmLineClip> = {}, bars?: [number, number]) => ({ ...(newEffectClip("rhythm-line", fields(id, [], bars)) as RhythmLineClip), ...extra });
const trail = (id: string, parts: string[], extra: Partial<PitchTrailClip> = {}) => ({ ...(newEffectClip("pitch-trail", fields(id, parts)) as PitchTrailClip), ...extra });

const display = (clips: EffectClip[]) => ({ motifMode: "clips" as const, effectClips: clips, visibleParts: ["vln", "hn", "cb"], sections: {} });
const layersOf = (clips: EffectClip[]) => buildEffectLayers(infoMap, display(clips));

describe("buildEffectLayers", () => {
  it("is empty in automatic mode and ignores note-rings clips", () => {
    expect(buildEffectLayers(infoMap, { ...display([spot("s", ["hn"])]), motifMode: "auto" }).spotlights).toEqual([]);
    const layers = layersOf([{ ...(newEffectClip("note-rings", fields("r", ["vln"])) as EffectClip) }]);
    expect(layers.spotlights.length + layers.rhythm.length + layers.trails.length).toBe(0);
  });
});

describe("hidden effect types (ADR 0040)", () => {
  it("drops clips of a hidden type and keeps the others", () => {
    const clips = [spot("s", ["hn"]), line("l"), trail("t", ["vln"])];
    const layers = buildEffectLayers(infoMap, { ...display(clips), hiddenEffects: ["spotlight"] });
    expect(layers.spotlights).toEqual([]);
    expect(layers.rhythm.length).toBeGreaterThan(0);
    expect(layers.trails.length).toBeGreaterThan(0);
  });
});

describe("spotlight", () => {
  it("opens a hole at each chosen part and follows the clip envelope", () => {
    const layers = layersOf([spot("s", ["hn", "vln"], { darkness: 0.6, fadeIn: 2 })]);
    const [mid] = spotlightAt(layers, 1, false, stage);
    expect(mid.alpha).toBeCloseTo(0.3);
    expect(mid.holes).toEqual([
      { x: 0.2, y: 0.3, r: 0.1 },
      { x: 0.3, y: 0.6, r: 0.1 },
    ]);
    expect(spotlightAt(layers, 3, false, stage)[0].alpha).toBeCloseTo(0.6);
    expect(spotlightAt(layers, 1, true, stage)[0].alpha).toBeCloseTo(0.6); // reduced motion cuts
    expect(spotlightAt(layers, 17, false, stage)).toEqual([]);
  });

  it("cross-fades into a later spotlight; a rhythm line draws alongside", () => {
    const layers = layersOf([spot("a", ["vln"], { darkness: 0.8 }), spot("b", ["hn"], { darkness: 0.8, fadeIn: 2 }, [2, 4]), line("l")]);
    const frames = spotlightAt(layers, 5, false, stage); // halfway through b's fade-in
    expect(frames.map((f) => f.alpha)).toEqual([expect.closeTo(0.4), expect.closeTo(0.4)]);
    expect(spotlightAt(layers, 7, false, stage).map((f) => f.holes[0].x)).toEqual([0.2]); // b alone at full strength
    expect(rhythmLineAt(layers, 5, false, stage).particles.length).toBeGreaterThan(0);
  });

  it("never touches the glows", () => {
    const d = {
      ...display([spot("s", ["hn"]), line("l"), trail("t", ["vln"])]),
      positions: SEATS,
      sectionColors: { Strings: "#e2b04c", Woodwinds: "#5cba9a", Brass: "#e8705e", Percussion: "#9298e0", Other: "#c98bc9" },
      colors: {},
      glowScale: 1,
      showMotifs: true,
    } as unknown as DisplaySettings;
    const composed = fakeComposed(infoMap, d, { level: 0.6 });
    const before = structuredClone(composed);
    const withFx = effectSprites(infoMap, d, { fx: null, layers: buildEffectLayers(infoMap, d) }, composed, { time: 2.1, reducedMotion: false });
    // the composed glow frame is read, never changed; the spotlight goes to the renderer as a shade pass
    expect(composed).toEqual(before);
    expect(withFx.spotlights).toHaveLength(1);
    expect(withFx.particles.length).toBeGreaterThan(0);
    expect(withFx.conductorFade).toBe(1);
    const shade = shadeOf(withFx.spotlights)!;
    expect(shade).toHaveLength(1);
    expect(shade[0].alpha).toBe(withFx.spotlights[0].alpha);
    // x, y, radius in the renderer's 1920 × 1080 design pixels
    const hole = withFx.spotlights[0].holes[0];
    expect(shade[0].holes.slice(0, 3)).toEqual([hole.x * 1920, hole.y * 1080, hole.r * 1920]);
    expect(shadeOf([])).toBeUndefined();
  });
});

describe("rhythm line", () => {
  const lit = (ps: ReturnType<typeof rhythmLineAt>["particles"]) => ps.filter((p) => p.color === "#ffffff");

  it("rates beats: downbeat, mid-bar, other beats, off-beats", () => {
    expect(beatStrength(0, 4)).toBe(1);
    expect(beatStrength(2, 4)).toBe(0.72);
    expect(beatStrength(1, 4)).toBe(0.55);
    expect(beatStrength(1.5, 4)).toBe(0.38);
    expect(beatStrength(1, 3)).toBe(0.55);
  });

  it("lights only the onset's section, under its seat", () => {
    // t = 4.55: the horn's off-beat note (4.5) is 0.05 s old; the strings' last starts are 0.55 s old
    const layers = layersOf([line("l")]);
    const cores = lit(rhythmLineAt(layers, 4.55, false, stage).particles);
    const brightest = cores.reduce((a, b) => (b.alpha > a.alpha ? b : a));
    expect(Math.abs(brightest.x - SEATS.hn.x)).toBeLessThan(0.03);
    expect(layers.rhythmSections).toEqual(["Strings", "Brass"]);
  });

  it("spreads a downbeat wider than an off-beat, at the same brightness", () => {
    const onlyHorn = layersOf([line("l")]);
    onlyHorn.rhythmParts = onlyHorn.rhythmParts.filter((p) => p.partId === "hn");
    const flash = (t: number) => {
      const cores = lit(rhythmLineAt(onlyHorn, t, false, stage).particles);
      const xs = cores.filter((p) => p.alpha > 0.1).map((p) => p.x);
      return { width: Math.max(...xs) - Math.min(...xs), peak: Math.max(...cores.map((p) => p.alpha)) };
    };
    const down = flash(4.02); // bar 2, beat 1
    const off = flash(4.52); // the "and" of beat 1
    expect(down.width).toBeGreaterThan(off.width);
    expect(down.peak).toBeCloseTo(off.peak, 5);
    const even = layersOf([line("l", { accent: "even" })]);
    even.rhythmParts = even.rhythmParts.filter((p) => p.partId === "hn");
    const evenWidth = (t: number) => {
      const xs = lit(rhythmLineAt(even, t, false, stage).particles).filter((p) => p.alpha > 0.1).map((p) => p.x);
      return Math.max(...xs) - Math.min(...xs);
    };
    expect(evenWidth(4.02)).toBeCloseTo(evenWidth(4.52), 5);
  });

  it("hides resting particles on request, and replaces the conductor point while it shows", () => {
    const shown = rhythmLineAt(layersOf([line("l")]), 3.9, false, stage);
    const hidden = rhythmLineAt(layersOf([line("l", { hideResting: true })]), 3.9, false, stage);
    expect(shown.particles.filter((p) => p.color !== "#ffffff" && p.size < 0.02).length).toBe(RHYTHM_LINE.points);
    expect(hidden.particles.length).toBeLessThan(shown.particles.length);
    expect(shown.conductorFade).toBe(1);
    expect(rhythmLineAt(layersOf([line("l", {}, [1, 2])]), 9, false, stage).conductorFade).toBe(0);
  });
});

describe("pitch trail", () => {
  it("puts a higher note further along the high side", () => {
    const layers = layersOf([trail("t", ["vln"], { angle: 0 })]);
    const head = trailHead(layers.trails[0], SEATS.vln, 16 / 9);
    const marker = (t: number) => pitchTrailsAt(layers, t, true, stage)[0];
    // angle 0: drifts right, higher notes sit higher (smaller y)
    expect(marker(15.5).y).toBeLessThan(marker(0.5).y);
    expect(marker(0.5).x).toBeCloseTo(head.x);
  });

  it("turns with the trail angle", () => {
    const up = layersOf([trail("t", ["vln"], { angle: 90 })]);
    const head = trailHead(up.trails[0], SEATS.vln, 16 / 9);
    const ps = pitchTrailsAt(up, 6, false, stage);
    // drifting up: older particles sit above the head
    expect(Math.min(...ps.map((p) => p.y))).toBeLessThan(head.y - 0.1);
    // angle 90: higher notes toward the left
    const lo = pitchTrailsAt(up, 0.5, true, stage)[0];
    const hi = pitchTrailsAt(up, 15.5, true, stage)[0];
    expect(hi.x).toBeLessThan(lo.x);
  });

  it("starts at the dragged head when there is one", () => {
    const layers = layersOf([trail("t", ["vln"], { heads: { vln: { dx: -0.1, dy: 0.2 } } })]);
    const [m] = pitchTrailsAt(layers, 0.5, true, stage);
    expect(trailHead(layers.trails[0], SEATS.vln, 16 / 9)).toEqual({ x: expect.closeTo(0.2), y: expect.closeTo(0.8) });
    expect(m.x).toBeCloseTo(0.2);
  });

  it("skips rests and stays under the particle cap", () => {
    const layers = layersOf([trail("t", ["hn"], { length: 4 })]);
    expect(pitchTrailsAt(layers, 5.6, true, stage)).toEqual([]); // the horn rests between 5 and 6
    const many = layersOf(Array.from({ length: 30 }, (_, i) => trail(`t${i}`, ["vln", "hn"], { length: 4 })));
    expect(pitchTrailsAt(many, 8, false, stage).length).toBeLessThanOrEqual(TRAIL_PARTICLE_CAP);
  });

  it("adds a key row per showing trail clip", () => {
    const layers = layersOf([trail("t", ["vln"], { angle: 45 })]);
    expect(trailKeyItems(layers, 2, stage.color)).toEqual([expect.objectContaining({ motifId: "trail:t", name: "t · pitch", active: true, trailAngle: 45 })]);
    expect(trailKeyItems(layers, 30, stage.color)).toEqual([]);
    expect(trailKeyItems(layers, null, stage.color)).toHaveLength(1);
  });
});
