import { afterEach, describe, expect, it, vi } from "vitest";
import { Canvas2DGlowRenderer, FALLBACK_STAGE_PALETTE, resolveStagePalette } from "@/lib/visualizer/canvas2d";
import type { MotifRingSprite, RenderScene } from "@/lib/visualizer/renderer";

/** Minimal 2D context: records gradient stops and normalizes fillStyle like a browser does for the colors used here. */
function fakeContext() {
  const gradients: Array<Array<[number, string]>> = [];
  const strokes: Array<{ style: unknown; alpha: number }> = [];
  const ctx: Record<string, unknown> = {
    globalAlpha: 1,
    globalCompositeOperation: "source-over",
    filter: "none",
    lineWidth: 1,
    strokeStyle: "#000",
    _fill: "#000000" as unknown,
    get fillStyle() {
      return this._fill;
    },
    set fillStyle(v: unknown) {
      this._fill = typeof v === "string" ? v.replace(/\s+/g, "").replace(/,/g, ", ") : v;
    },
    createRadialGradient() {
      const stops: Array<[number, string]> = [];
      gradients.push(stops);
      return { addColorStop: (o: number, c: string) => stops.push([o, c]) };
    },
    stroke() {
      strokes.push({ style: ctx.strokeStyle, alpha: ctx.globalAlpha as number });
    },
  };
  const noop = () => {};
  for (const m of ["setTransform", "fillRect", "clearRect", "drawImage", "save", "restore", "beginPath", "ellipse", "moveTo", "lineTo", "arc", "fill", "setLineDash", "translate", "rotate", "scale", "closePath"]) ctx[m] = noop;
  // save/restore must bring globalAlpha back for the seating test
  const stack: number[] = [];
  ctx.save = () => stack.push(ctx.globalAlpha as number);
  ctx.restore = () => (ctx.globalAlpha = stack.pop() ?? 1);
  return { ctx, gradients, strokes };
}

function stubDom(tokens: Record<string, string>) {
  const made: Array<ReturnType<typeof fakeContext>> = [];
  const canvas = () => {
    const c = fakeContext();
    made.push(c);
    return { width: 0, height: 0, getContext: () => c.ctx };
  };
  vi.stubGlobal("document", { documentElement: {}, createElement: canvas });
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: (name: string) => tokens[name] ?? "" }));
  vi.stubGlobal("CSS", { supports: (_p: string, v: string) => !v.includes("nonsense") });
  return { canvas, made };
}

const scene = { sprites: [], showSeating: true, showConductor: false, glowScale: 1 };

afterEach(() => vi.unstubAllGlobals());

describe("stage palette", () => {
  it("falls back to the built-in colors without a DOM", () => {
    expect(resolveStagePalette()).toEqual(FALLBACK_STAGE_PALETTE);
  });

  it("reads --stage, --stage-2, --stage-3 and --stage-line, ignoring empty or invalid values", () => {
    stubDom({ "--stage": " #0b0e12 ", "--stage-2": "#12161c", "--stage-3": "nonsense", "--stage-line": "rgba(255, 255, 255, 0.08)" });
    expect(resolveStagePalette()).toEqual({
      ...FALLBACK_STAGE_PALETTE,
      edge: "#0b0e12",
      mid: "#12161c",
      line: "rgba(255, 255, 255, 0.08)",
    });
  });

  it("paints the background, vignette and seating from the tokens and re-reads them on resize", () => {
    const tokens: Record<string, string> = { "--stage": "#0b0e12", "--stage-2": "#12161c", "--stage-3": "#1a1f27", "--stage-line": "rgba(255, 255, 255, 0.08)" };
    const { canvas, made } = stubDom(tokens);
    const r = new Canvas2DGlowRenderer();
    const el = canvas();
    r.mount(el as never);
    r.resize(1280, 720, 1);
    r.render(scene);
    const main = made[0];
    const [bg, vignette] = main.gradients;
    expect(bg).toEqual([
      [0, "#1a1f27"],
      [0.55, "#12161c"],
      [1, "#0b0e12"],
    ]);
    // no token for the vignette yet: the shipped black at 55 %, faded from the same color at 0
    expect(vignette).toEqual([
      [0, "rgba(0, 0, 0, 0)"],
      [1, FALLBACK_STAGE_PALETTE.vignette],
    ]);
    // arcs at 0.05 and spokes at 0.035 effective alpha, as before
    const alphas = [...new Set(main.strokes.map((s) => +(s.alpha * 0.08).toFixed(4)))];
    expect(alphas).toEqual([0.05, 0.035]);
    expect(main.strokes.every((s) => s.style === tokens["--stage-line"])).toBe(true);

    // gradients are cached between frames…
    r.render(scene);
    expect(main.gradients).toHaveLength(2);
    // …and rebuilt from fresh tokens on resize (Direction B, or a token change)
    tokens["--stage"] = "#000000";
    tokens["--stage-vignette"] = "rgba(10, 20, 30, 0.4)";
    r.resize(1280, 720, 1);
    r.render(scene);
    expect(main.gradients[2].at(-1)).toEqual([1, "#000000"]);
    expect(main.gradients[3]).toEqual([
      [0, "rgba(10, 20, 30, 0)"],
      [1, "rgba(10, 20, 30, 0.4)"],
    ]);
  });
});

describe("motif rings and particles", () => {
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
  };

  function render(extra: Partial<RenderScene>) {
    const { canvas, made } = stubDom({});
    const r = new Canvas2DGlowRenderer();
    r.mount(canvas() as never);
    r.resize(1280, 720, 1);
    r.render({ ...scene, showSeating: false, ...extra });
    return made[0].strokes.map((s) => String(s.style));
  }

  it("draws the ring in the motif color, with a white-hot core on energetic motifs", () => {
    const strokes = render({ motifRings: [ring] });
    expect(strokes.length).toBeGreaterThan(5);
    // every stroke is the motif color or white: nothing in a section color, nothing that changes the glow
    expect(strokes.every((c) => c.startsWith("rgba(111,224,255,") || c.startsWith("rgba(255,255,255,"))).toBe(true);
    expect(strokes.some((c) => c.startsWith("rgba(255,255,255,"))).toBe(true);
  });

  it("draws particles, and nothing without rings or particles", () => {
    const strokes = render({ motifParticles: [{ shape: "streak", x: 0.5, y: 0.5, x0: 0.48, y0: 0.5, size: 0.002, rotation: 0, alpha: 0.8, color: "#c6f24e" }] });
    expect(strokes).toEqual(["rgba(198,242,78,0.800)"]);
    expect(render({})).toHaveLength(0);
  });
});

describe("effect layers (ADR 0030)", () => {
  function renderLogged(extra: Partial<RenderScene>) {
    const { canvas, made } = stubDom({});
    const r = new Canvas2DGlowRenderer();
    r.mount(canvas() as never);
    r.resize(1280, 720, 1);
    const main = made[0];
    const draws: Array<{ op: unknown; alpha: unknown }> = [];
    main.ctx.drawImage = () => draws.push({ op: main.ctx.globalCompositeOperation, alpha: main.ctx.globalAlpha });
    r.render({ ...scene, showSeating: false, ...extra });
    return { draws, strokes: main.strokes, shade: made[2] };
  }

  it("darkens the background before the glows are composited", () => {
    const { draws, shade } = renderLogged({ spotlights: [{ alpha: 0.6, holes: [{ x: 0.3, y: 0.6, r: 0.1 }] }] });
    expect(draws[0]).toEqual({ op: "source-over", alpha: 0.6 });
    expect(draws.slice(1).some((d) => d.op === "screen")).toBe(true);
    // one feathered opening cut from the shade
    expect(shade.gradients).toHaveLength(1);
  });

  it("fades the conductor point out under a rhythm line", () => {
    const shown = renderLogged({ showConductor: true });
    const replaced = renderLogged({ showConductor: true, conductorFade: 1 });
    expect(shown.strokes.length).toBe(1);
    expect(replaced.strokes.length).toBe(0);
  });
});
