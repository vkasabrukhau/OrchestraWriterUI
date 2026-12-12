import { describe, expect, it } from "vitest";
import { drawEffects, EFFECTS_BLEND, effectInk } from "@/lib/visualizer/effects-draw";
import { NO_EFFECTS, type MotifRingSprite } from "@/lib/visualizer/effects-frame";
import type { BandSprite } from "@/lib/visualizer/doubling-bands";

/** Minimal 2D context that records strokes and fills (ADR 0039: the effects overlay). */
function fakeContext() {
  const strokes: string[] = [];
  const fills: string[] = [];
  const ops: string[] = [];
  const gradients: Array<{ from: number[]; to: number[]; stops: string[] }> = [];
  const ctx: Record<string, unknown> = {
    globalAlpha: 1,
    globalCompositeOperation: "source-over",
    lineWidth: 1,
    strokeStyle: "#000",
    fillStyle: "#000",
    createRadialGradient: () => ({ addColorStop: () => {} }),
    createLinearGradient: (x0: number, y0: number, x1: number, y1: number) => {
      const stops: string[] = [];
      gradients.push({ from: [x0, y0], to: [x1, y1], stops });
      return { addColorStop: (_: number, c: string) => stops.push(c), toString: () => `gradient(${stops.join(" → ")})` };
    },
    stroke() {
      strokes.push(String(ctx.strokeStyle));
      ops.push(String(ctx.globalCompositeOperation));
    },
    fill() {
      fills.push(String(ctx.fillStyle));
      ops.push(String(ctx.globalCompositeOperation));
    },
  };
  const noop = () => {};
  for (const m of ["save", "restore", "beginPath", "ellipse", "moveTo", "lineTo", "arc", "closePath", "quadraticCurveTo", "setLineDash"]) ctx[m] = noop;
  const stack: string[] = [];
  ctx.save = () => stack.push(String(ctx.globalCompositeOperation));
  ctx.restore = () => (ctx.globalCompositeOperation = stack.pop() ?? "source-over");
  return { ctx: ctx as unknown as CanvasRenderingContext2D, strokes, fills, ops, gradients, raw: ctx };
}

const size = { w: 1280, h: 720 };

const ring: MotifRingSprite = {
  partId: "vln",
  motifId: "m",
  occurrenceId: "o",
  color: "#6fe0ff",
  energy: 0.8,
  shape: "corners",
  segments: [
    { from: 0.01, to: 0.3 },
    { from: 0.32, to: 0.6 },
    { from: 0.62, to: 0.99 },
  ],
  corners: [0, 0.31, 0.61, 1],
  fill: [1, 0.5, 0],
  reached: 2,
  head: { segment: 1, s: 0.5, speed: 1.4, trail: [0.4, 0.3] },
  scale: 1.05,
  impact: { segment: 0, phase: 0.3, size: 1, final: false },
  ghosts: [{ scale: 1.2, alpha: 0.3 }],
  opacity: 1,
  x: 0.3,
  y: 0.6,
  r: 0.07,
} as MotifRingSprite;

describe("effects overlay (ADR 0039)", () => {
  it("turns effect colors into ink for the paper stage (ADR 0048)", () => {
    // deepened: every channel falls or holds, the strongest channel holds, so the hue reads darker on paper
    expect(effectInk("#6fe0ff")).toEqual([76, 211, 255]);
    // the models' white-hot color is the stage's ink
    expect(effectInk("#ffffff")).toEqual([22, 23, 26]);
    expect(EFFECTS_BLEND).toBe("multiply");
  });

  it("draws the ring in the motif color as ink, with an ink core on energetic motifs, multiplied on", () => {
    const f = fakeContext();
    drawEffects(f.ctx, { ...NO_EFFECTS, rings: [ring] }, size);
    expect(f.strokes.length).toBeGreaterThan(5);
    // every stroke is the motif color (deepened for paper) or the stage ink: nothing in a section color, nothing that changes the glow
    const motif = `rgba(${effectInk("#6fe0ff").join(",")},`;
    const hot = `rgba(${effectInk("#ffffff").join(",")},`;
    expect(f.strokes.every((c) => c.startsWith(motif) || c.startsWith(hot))).toBe(true);
    expect(f.strokes.some((c) => c.startsWith(hot))).toBe(true);
    expect(f.ops.every((op) => op === EFFECTS_BLEND)).toBe(true);
    // the context comes back as it was
    expect(f.raw.globalCompositeOperation).toBe("source-over");
  });

  it("draws particles, and nothing without rings or particles", () => {
    const f = fakeContext();
    drawEffects(f.ctx, { ...NO_EFFECTS, particles: [{ shape: "streak", x: 0.5, y: 0.5, x0: 0.48, y0: 0.5, size: 0.002, rotation: 0, alpha: 0.8, color: "#c6f24e" }] }, size);
    expect(f.strokes).toEqual([`rgba(${effectInk("#c6f24e").join(",")},0.800)`]);
    const empty = fakeContext();
    drawEffects(empty.ctx, NO_EFFECTS, size);
    expect(empty.strokes).toHaveLength(0);
    expect(empty.fills).toHaveLength(0);
  });

  it("does not draw the spotlight: that is the renderer's shade pass", () => {
    const f = fakeContext();
    drawEffects(f.ctx, { ...NO_EFFECTS, spotlights: [{ alpha: 0.6, holes: [{ x: 0.3, y: 0.6, r: 0.1 }] }] }, size);
    expect(f.strokes).toHaveLength(0);
    expect(f.fills).toHaveLength(0);
  });
});

describe("effects budget (ADR 0039)", () => {
  it("the overlay draws 64 rings and every particle cap quickly", () => {
    // the most the models hand over: 64 rings, 700 motif particles, 900 trail particles, the rhythm line's 76 × 3 dots
    const rings = Array.from({ length: 64 }, (_, i) => ({ ...ring, partId: `p${i}`, x: (i % 8) / 8 + 0.06, y: Math.floor(i / 8) / 8 + 0.06, r: 0.03 }) as MotifRingSprite);
    const shapes = ["streak", "dot", "petal", "shard"] as const;
    const particles = Array.from({ length: 700 + 900 + 228 }, (_, i) => ({
      shape: shapes[i % 4],
      x: (i % 97) / 97,
      y: (i % 89) / 89,
      x0: (i % 97) / 97 - 0.01,
      y0: (i % 89) / 89,
      size: 0.003,
      rotation: i,
      alpha: 0.6,
      color: i % 2 ? "#c6f24e" : "#6fe0ff",
    }));
    const f = fakeContext();
    const sprites = { ...NO_EFFECTS, rings, particles };
    drawEffects(f.ctx, sprites, size);
    const t0 = performance.now();
    for (let i = 0; i < 20; i++) drawEffects(f.ctx, sprites, size);
    // a 60 fps frame is 16.7 ms; the overlay's own work must be a small part of it
    expect((performance.now() - t0) / 20).toBeLessThan(8);
  });

  it("places a tutti pitch trail and a rhythm line on 64 parts quickly", async () => {
    const { makeInfoMap } = await import("../motifs/helpers");
    const { defaultDisplay } = await import("@/lib/store/display-defaults");
    const { newEffectClip } = await import("@/shared/effect-clips");
    const { buildEffectFx, buildEffectLayers, effectSprites } = await import("@/lib/visualizer");
    const { fakeComposed } = await import("./composed");
    const infoMap = makeInfoMap(
      Array.from({ length: 64 }, (_, p) => ({
        id: `p${p}`,
        notes: Array.from({ length: 128 }, (_, i): [number, number, number] => [48 + ((p + i) % 24), i * 0.5, 0.5]),
      })),
    );
    const all = infoMap.instruments.map((i) => i.id);
    const span = { start: { bar: 1, beat: 1 }, end: { bar: 17, beat: 1 } };
    const display = {
      ...defaultDisplay(infoMap),
      motifMode: "clips" as const,
      effectClips: [newEffectClip("pitch-trail", { id: "trail", name: "Trail", ...span, parts: all }), newEffectClip("rhythm-line", { id: "line", name: "Line", ...span, parts: [] })],
    };
    const src = { fx: buildEffectFx(infoMap, display, null), layers: buildEffectLayers(infoMap, display) };
    const composed = fakeComposed(infoMap, display, { level: 0.7 });
    const at = (t: number) => effectSprites(infoMap, display, src, composed, { time: t, reducedMotion: false });
    at(8);
    const t0 = performance.now();
    for (let i = 0; i < 20; i++) at(8 + i / 60);
    expect((performance.now() - t0) / 20).toBeLessThan(8);
    expect(at(8).particles.length).toBeGreaterThan(0);
  });
});

describe("doubling bands on the overlay (ADR 0041)", () => {
  const band: BandSprite = { x0: 0.2, y0: 0.6, cx: 0.4, cy: 0.5, x1: 0.6, y1: 0.6, colorA: "#5cba9a", colorB: "#e2b04c", alpha: 0.55, kind: "unison", width: 0.01, reach: 1, pulses: [{ at: 0.5, strength: 1 }] };
  const draw = (b: BandSprite) => {
    const f = fakeContext();
    drawEffects(f.ctx, { ...NO_EFFECTS, bands: [b] }, size);
    return f;
  };

  it("draws a soft body and a core, multiplied on, plus a bead per pulse", () => {
    const f = draw(band);
    expect(f.strokes).toHaveLength(2);
    expect(f.fills).toHaveLength(2);
    expect(f.ops.every((o) => o === EFFECTS_BLEND)).toBe(true);
  });

  it("blends from one part's color to the other's, along the whole band even while it grows", () => {
    const f = draw({ ...band, reach: 0.4 });
    expect(f.gradients.length).toBeGreaterThan(0);
    for (const g of f.gradients) {
      expect(g.stops[0].startsWith(`rgba(${effectInk("#5cba9a").join(",")},`)).toBe(true);
      expect(g.stops[1].startsWith(`rgba(${effectInk("#e2b04c").join(",")},`)).toBe(true);
      expect(g.from).toEqual([0.2 * size.w, 0.6 * size.h]);
      expect(g.to).toEqual([0.6 * size.w, 0.6 * size.h]);
    }
  });

  it("draws octaves as two strands, and nothing before it reaches out", () => {
    expect(draw({ ...band, kind: "octave", pulses: [] }).strokes).toHaveLength(3);
    expect(draw({ ...band, reach: 0 }).strokes).toHaveLength(0);
  });
});
