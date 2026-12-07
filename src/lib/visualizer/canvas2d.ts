import { hexToRgb } from "@/lib/utils/color";
import { CONDUCTOR } from "./seating";
import { easeOutCubic, edgePoints, unitPoint } from "./motif-rings";
import type { MotifParticle } from "./motif-particles";
import type { GlowRenderer, GlowSprite, MotifRingSprite, RenderScene } from "./renderer";
import type { SpotlightFrame } from "./effect-layers";

/**
 * Canvas 2D implementation: additive radial gradients drawn at quarter
 * resolution with a blur pass, composited over a vignetted stage.
 * Brightness is applied as luminance (color → warm white) so overlapping
 * glows don't wash out, and the budget holds 64 parts at 60 fps.
 */
export interface Canvas2DGlowRendererOptions {
  /**
   * Upper bound on the device-pixel ratio. Preview keeps the default 2;
   * MP4 export renders a 1280×720 logical stage at up to 3× (4K).
   */
  maxDpr?: number;
}

/** Stage colors the renderer paints with, resolved from the design tokens. */
export interface StagePalette {
  /** lit floor near the conductor, center of the background gradient (--stage-3) */
  floor: string;
  /** middle of the background gradient (--stage-2) */
  mid: string;
  /** outer edge of the background gradient (--stage) */
  edge: string;
  /** seating-plan arcs and spokes (--stage-line) */
  line: string;
  /** vignette color at the corners (--stage-vignette, when the stylesheet defines it) */
  vignette: string;
}

/**
 * Used when there is no DOM or the stylesheet lacks a token (unit tests,
 * headless harnesses). These are the colors the renderer shipped with.
 */
export const FALLBACK_STAGE_PALETTE: StagePalette = {
  floor: "#161b22",
  mid: "#0e1217",
  edge: "#070a0d",
  line: "rgba(255, 255, 255, 0.08)",
  vignette: "rgba(0, 0, 0, 0.55)",
};

const STAGE_TOKENS: Record<keyof StagePalette, string> = {
  floor: "--stage-3",
  mid: "--stage-2",
  edge: "--stage",
  line: "--stage-line",
  vignette: "--stage-vignette",
};

/** Seating arcs and spokes as a fraction of --stage-line, so the default look is unchanged. */
const SEATING_ARC_ALPHA = 0.625;
const SEATING_SPOKE_ALPHA = 0.4375;

/**
 * Read the stage tokens from the document (Direction A or B, whichever is
 * applied). Empty or invalid values fall back per token.
 */
export function resolveStagePalette(root?: Element): StagePalette {
  if (typeof document === "undefined" || typeof getComputedStyle === "undefined") return FALLBACK_STAGE_PALETTE;
  const cs = getComputedStyle(root ?? document.documentElement);
  const out = { ...FALLBACK_STAGE_PALETTE };
  for (const key of Object.keys(STAGE_TOKENS) as Array<keyof StagePalette>) {
    const v = cs.getPropertyValue(STAGE_TOKENS[key]).trim();
    if (v && isCssColor(v)) out[key] = v;
  }
  return out;
}

function isCssColor(v: string): boolean {
  if (typeof CSS === "undefined" || typeof CSS.supports !== "function") return true;
  return CSS.supports("color", v);
}

/** Motif ring line widths in CSS px at a 1280 px stage; they scale with the stage. */
const MOTIF_TRACK_WIDTH = 1.6;
const MOTIF_FILL_WIDTH = 2.4;
const MOTIF_TRACK_ALPHA = 0.15;

function hexRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const rgbaOf = (rgb: [number, number, number], a: number) => `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
const WHITE: [number, number, number] = [255, 255, 255];

/** The same color with alpha 0 (canvas gradients interpolate unpremultiplied, so the clear stop must share its RGB). */
function clearOf(ctx: CanvasRenderingContext2D, color: string): string {
  ctx.fillStyle = color;
  const c = String(ctx.fillStyle);
  const hex = /^#([0-9a-f]{6})$/i.exec(c);
  if (hex) {
    const n = parseInt(hex[1], 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, 0)`;
  }
  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(c);
  return rgb ? `rgba(${rgb[1]}, ${rgb[2]}, ${rgb[3]}, 0)` : "rgba(0, 0, 0, 0)";
}

export class Canvas2DGlowRenderer implements GlowRenderer {
  private readonly maxDpr: number;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private low: HTMLCanvasElement | null = null;
  private lowCtx: CanvasRenderingContext2D | null = null;
  /** spotlight mask, same low resolution as the glows (its edges are soft anyway) */
  private shade: HTMLCanvasElement | null = null;
  private shadeCtx: CanvasRenderingContext2D | null = null;
  private w = 1;
  private h = 1;
  private dpr = 1;
  private bg: CanvasGradient | null = null;
  private vignette: CanvasGradient | null = null;
  private palette: StagePalette = FALLBACK_STAGE_PALETTE;
  private readonly downscale = 0.3;

  constructor(options: Canvas2DGlowRendererOptions = {}) {
    this.maxDpr = options.maxDpr ?? 2;
  }

  mount(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d", { alpha: false });
    this.low = document.createElement("canvas");
    this.lowCtx = this.low.getContext("2d");
    this.shade = document.createElement("canvas");
    this.shadeCtx = this.shade.getContext("2d");
    this.palette = resolveStagePalette();
  }

  resize(width: number, height: number, dpr: number) {
    if (!this.canvas || !this.low) return;
    this.w = Math.max(1, Math.floor(width));
    this.h = Math.max(1, Math.floor(height));
    this.dpr = Math.min(this.maxDpr, dpr);
    this.canvas.width = Math.floor(this.w * this.dpr);
    this.canvas.height = Math.floor(this.h * this.dpr);
    this.low.width = Math.max(1, Math.floor(this.w * this.downscale));
    this.low.height = Math.max(1, Math.floor(this.h * this.downscale));
    if (this.shade) {
      this.shade.width = this.low.width;
      this.shade.height = this.low.height;
    }
    // tokens can change with the theme; Stage calls resize when html[data-theme] flips
    this.palette = resolveStagePalette();
    this.bg = null;
    this.vignette = null;
  }

  render(scene: RenderScene) {
    const ctx = this.ctx;
    const low = this.lowCtx;
    if (!ctx || !low || !this.canvas || !this.low) return;
    const { w, h, dpr } = this;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    ctx.filter = "none";

    // stage background
    const pal = this.palette;
    if (!this.bg) {
      const g = ctx.createRadialGradient(w * 0.5, h * 0.95, h * 0.1, w * 0.5, h * 0.6, Math.max(w, h) * 0.85);
      g.addColorStop(0, pal.floor);
      g.addColorStop(0.55, pal.mid);
      g.addColorStop(1, pal.edge);
      this.bg = g;
    }
    ctx.fillStyle = this.bg;
    ctx.fillRect(0, 0, w, h);

    if (scene.showSeating) this.drawSeating(ctx);

    // spotlight clips darken the background only; the glows draw on top unchanged
    if (scene.spotlights) for (const spot of scene.spotlights) this.drawSpotlight(ctx, spot);

    // glows at low resolution, additive
    const lw = this.low.width;
    const lh = this.low.height;
    low.setTransform(1, 0, 0, 1, 0, 0);
    low.globalCompositeOperation = "source-over";
    low.clearRect(0, 0, lw, lh);
    low.globalCompositeOperation = "lighter";
    for (const s of scene.sprites) {
      if (s.level <= 0.002) continue;
      this.drawGlow(low, s, lw, lh, scene.glowScale);
    }

    ctx.globalCompositeOperation = "screen";
    const blurPx = Math.max(10, Math.min(w, h) * 0.035);
    ctx.filter = `blur(${blurPx}px)`;
    ctx.drawImage(this.low, -blurPx, -blurPx, w + blurPx * 2, h + blurPx * 2);
    ctx.filter = "none";
    // a crisper second pass gives the cores some body
    ctx.globalAlpha = 0.55;
    ctx.drawImage(this.low, 0, 0, w, h);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";

    // selection rings (Customize)
    for (const s of scene.sprites) {
      if (!s.selected) continue;
      ctx.beginPath();
      ctx.ellipse(s.x * w, s.y * h, s.rx * w * scene.glowScale * 0.9, s.ry * w * scene.glowScale * 0.6, 0, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(255,255,255,0.55)";
      ctx.setLineDash([4, 6]);
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (scene.motifRings) {
      for (const ring of scene.motifRings) this.drawMotifRing(ctx, ring, scene.glowScale);
    }
    if (scene.motifParticles) this.drawMotifParticles(ctx, scene.motifParticles);
    if (scene.effectParticles) this.drawMotifParticles(ctx, scene.effectParticles);

    // vignette
    if (!this.vignette) {
      const v = ctx.createRadialGradient(w * 0.5, h * 0.55, Math.min(w, h) * 0.35, w * 0.5, h * 0.55, Math.max(w, h) * 0.78);
      v.addColorStop(0, clearOf(ctx, pal.vignette));
      v.addColorStop(1, pal.vignette);
      this.vignette = v;
    }
    ctx.fillStyle = this.vignette;
    ctx.fillRect(0, 0, w, h);

    const conductor = 1 - Math.max(0, Math.min(1, scene.conductorFade ?? 0));
    if (scene.showConductor && conductor > 0.01) this.drawConductor(ctx, conductor);
  }

  /** One spotlight layer: the stage darkened by `alpha`, with feathered openings at its parts. */
  private drawSpotlight(ctx: CanvasRenderingContext2D, spot: SpotlightFrame) {
    const shade = this.shadeCtx;
    if (!shade || !this.shade || spot.alpha <= 0) return;
    const sw = this.shade.width;
    const sh = this.shade.height;
    shade.setTransform(1, 0, 0, 1, 0, 0);
    shade.globalCompositeOperation = "source-over";
    shade.clearRect(0, 0, sw, sh);
    shade.fillStyle = "#020305";
    shade.fillRect(0, 0, sw, sh);
    shade.globalCompositeOperation = "destination-out";
    for (const hole of spot.holes) {
      const x = hole.x * sw;
      const y = hole.y * sh;
      const r = Math.max(1, hole.r * sw);
      const g = shade.createRadialGradient(x, y, r * 0.25, x, y, r);
      g.addColorStop(0, "rgba(0,0,0,1)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      shade.fillStyle = g;
      shade.beginPath();
      shade.arc(x, y, r, 0, Math.PI * 2);
      shade.fill();
    }
    shade.globalCompositeOperation = "source-over";
    ctx.save();
    ctx.globalAlpha = spot.alpha;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.shade, 0, 0, this.w, this.h);
    ctx.restore();
  }

  destroy() {
    this.shade = null;
    this.shadeCtx = null;
    this.canvas = null;
    this.ctx = null;
    this.low = null;
    this.lowCtx = null;
  }

  private drawSeating(ctx: CanvasRenderingContext2D) {
    const { w, h } = this;
    const cx = CONDUCTOR.x * w;
    const cy = CONDUCTOR.y * h;
    ctx.save();
    ctx.strokeStyle = this.palette.line;
    ctx.globalAlpha = SEATING_ARC_ALPHA;
    ctx.lineWidth = 1;
    for (const r of [0.3, 0.46, 0.58, 0.72]) {
      ctx.beginPath();
      ctx.ellipse(cx, cy, r * w, r * w * (16 / 9) * 0.78, 0, Math.PI * 1.08, Math.PI * 1.92);
      ctx.stroke();
    }
    // radial spokes
    ctx.globalAlpha = SEATING_SPOKE_ALPHA;
    for (const a of [-1.1, -0.55, 0, 0.55, 1.1]) {
      ctx.beginPath();
      ctx.moveTo(cx + Math.sin(a) * 0.12 * w, cy - Math.cos(a) * 0.12 * w * 1.38);
      ctx.lineTo(cx + Math.sin(a) * 0.8 * w, cy - Math.cos(a) * 0.8 * w * 1.38);
      ctx.stroke();
    }
    ctx.restore();
  }

  /**
   * A motif ring: a faint track of every note, the played part in neon, a
   * marker at each note's start (diamonds on corner rings), the beam head with
   * a tail that stretches as it speeds up, the hit at the corner it just
   * reached, and afterimages of strong hits. Clockwise from 12 o'clock.
   */
  private drawMotifRing(ctx: CanvasRenderingContext2D, ring: MotifRingSprite, glowScale: number) {
    if (ring.opacity <= 0 || ring.segments.length === 0) return;
    const { w, h } = this;
    const k = w / 1280;
    const op = ring.opacity;
    const rgb = hexRgb(ring.color);
    const cx = ring.x * w;
    const cy = ring.y * h;
    const R0 = ring.r * w * glowScale;
    const R = R0 * ring.scale;
    const n = ring.segments.length;
    const trace = (i: number, s0: number, s1: number, r: number) => {
      if (s1 <= s0) return;
      if (ring.shape === "round") {
        const g = ring.segments[i];
        const a0 = -Math.PI / 2 + (g.from + (g.to - g.from) * s0) * Math.PI * 2;
        const a1 = -Math.PI / 2 + (g.from + (g.to - g.from) * s1) * Math.PI * 2;
        ctx.moveTo(cx + Math.cos(a0) * r, cy + Math.sin(a0) * r);
        ctx.arc(cx, cy, r, a0, a1);
        return;
      }
      const pts = edgePoints(ring, i);
      const pieces = pts.length - 1;
      const st = unitPoint(ring, i, s0);
      ctx.moveTo(cx + st[0] * r, cy + st[1] * r);
      for (let j = 1; j < pieces; j++) {
        const sj = j / pieces;
        if (sj > s0 && sj < s1) ctx.lineTo(cx + pts[j][0] * r, cy + pts[j][1] * r);
      }
      const en = unitPoint(ring, i, s1);
      ctx.lineTo(cx + en[0] * r, cy + en[1] * r);
    };
    // neon: a wide soft glow, the line, and a white-hot core on energetic motifs
    const neon = (build: () => void, alpha: number, width: number, hot: number) => {
      if (alpha <= 0.005) return;
      ctx.beginPath();
      build();
      ctx.strokeStyle = rgbaOf(rgb, alpha * 0.2);
      ctx.lineWidth = width * 3.4;
      ctx.stroke();
      ctx.strokeStyle = rgbaOf(rgb, alpha);
      ctx.lineWidth = width;
      ctx.stroke();
      if (hot > 0) {
        ctx.strokeStyle = rgbaOf(WHITE, alpha * hot);
        ctx.lineWidth = Math.max(0.6, width * 0.4);
        ctx.stroke();
      }
    };
    const whole = (r: number) => () => {
      for (let i = 0; i < n; i++) trace(i, 0, 1, r);
    };

    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const g of ring.ghosts) neon(whole(R0 * g.scale), g.alpha * op, 1.3 * k, 0);
    neon(whole(R), MOTIF_TRACK_ALPHA * op, MOTIF_TRACK_WIDTH * k, 0);
    neon(
      () => {
        for (let i = 0; i < n; i++) if (ring.fill[i] > 0) trace(i, 0, ring.fill[i], R);
      },
      0.95 * op,
      MOTIF_FILL_WIDTH * k,
      ring.energy >= 0.45 ? 0.65 : 0.3,
    );

    // a marker at each note's start: dim ahead, white once reached
    for (let i = 0; i < n; i++) {
      const [ux, uy] = unitPoint(ring, i, 0);
      const x = cx + ux * R;
      const y = cy + uy * R;
      const sz = (ring.shape === "corners" ? 3.4 : 2.4) * k;
      ctx.fillStyle = i < ring.reached ? rgbaOf(WHITE, 0.9 * op) : rgbaOf(rgb, 0.4 * op);
      ctx.beginPath();
      if (ring.shape === "corners") {
        ctx.moveTo(x, y - sz);
        ctx.lineTo(x + sz, y);
        ctx.lineTo(x, y + sz);
        ctx.lineTo(x - sz, y);
        ctx.closePath();
      } else ctx.arc(x, y, sz, 0, Math.PI * 2);
      ctx.fill();
    }

    // beam head: a comet whose tail stretches as it speeds up
    if (ring.head) {
      const { segment, s, speed, trail } = ring.head;
      trail.forEach((ts, j) => {
        const [ux, uy] = unitPoint(ring, segment, ts);
        const f = 1 - (j + 1) / (trail.length + 1);
        ctx.fillStyle = rgbaOf(rgb, f * 0.75 * op);
        ctx.beginPath();
        ctx.arc(cx + ux * R, cy + uy * R, (1.2 + 2.8 * f) * k, 0, Math.PI * 2);
        ctx.fill();
      });
      const [ux, uy] = unitPoint(ring, segment, s);
      const hx = cx + ux * R;
      const hy = cy + uy * R;
      const hr = (6 + 5 * Math.min(2, speed) * (0.4 + ring.energy)) * k;
      const g = ctx.createRadialGradient(hx, hy, 0, hx, hy, hr);
      g.addColorStop(0, rgbaOf(WHITE, 0.95 * op));
      g.addColorStop(0.35, rgbaOf(rgb, 0.75 * op));
      g.addColorStop(1, rgbaOf(rgb, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(hx, hy, hr, 0, Math.PI * 2);
      ctx.fill();
    }

    // the hit: a spike out of the corner (corner rings) and a flash ring
    if (ring.impact) {
      const { segment, phase, size, final } = ring.impact;
      const [ux, uy] = unitPoint(ring, segment, 1);
      const x = cx + ux * R;
      const y = cy + uy * R;
      const dir = Math.atan2(uy, ux);
      if (ring.shape === "corners") {
        const len = (8 + 18 * ring.energy) * k * size * (1 - easeOutCubic(phase));
        const half = 4 * k * size;
        ctx.fillStyle = rgbaOf(WHITE, (1 - phase) * op);
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(dir) * len, y + Math.sin(dir) * len);
        ctx.lineTo(x + Math.cos(dir + Math.PI / 2) * half, y + Math.sin(dir + Math.PI / 2) * half);
        ctx.lineTo(x + Math.cos(dir - Math.PI / 2) * half, y + Math.sin(dir - Math.PI / 2) * half);
        ctx.closePath();
        ctx.fill();
      }
      ctx.strokeStyle = rgbaOf(rgb, (1 - phase) * 0.9 * op);
      ctx.lineWidth = (final ? 2.4 : 1.6) * k;
      ctx.beginPath();
      ctx.arc(x, y, (3 + easeOutCubic(phase) * (8 + 14 * ring.energy) * size) * k, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** Motif particles, additive so they read as light; positions are 0–1 of the stage. */
  private drawMotifParticles(ctx: CanvasRenderingContext2D, particles: MotifParticle[]) {
    const { w, h } = this;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.lineCap = "round";
    let color = "";
    let rgb: [number, number, number] = WHITE;
    for (const p of particles) {
      if (p.color !== color) {
        color = p.color;
        rgb = hexRgb(p.color);
      }
      const x = p.x * w;
      const y = p.y * h;
      const size = Math.max(0.6, p.size * w);
      if (p.shape === "streak") {
        ctx.strokeStyle = rgbaOf(rgb, p.alpha);
        ctx.lineWidth = size;
        ctx.beginPath();
        ctx.moveTo((p.x0 ?? p.x) * w, (p.y0 ?? p.y) * h);
        ctx.lineTo(x, y);
        ctx.stroke();
        continue;
      }
      ctx.fillStyle = rgbaOf(rgb, p.alpha);
      ctx.beginPath();
      if (p.shape === "dot") {
        ctx.arc(x, y, size / 2, 0, Math.PI * 2);
      } else if (p.shape === "petal") {
        ctx.ellipse(x, y, size * 0.55, size * 0.24, p.rotation, 0, Math.PI * 2);
      } else {
        const c = Math.cos(p.rotation);
        const s = Math.sin(p.rotation);
        const pt = (px: number, py: number) => [x + px * c - py * s, y + px * s + py * c] as const;
        ctx.moveTo(...pt(0, -size * 0.6));
        ctx.lineTo(...pt(size * 0.45, size * 0.4));
        ctx.lineTo(...pt(-size * 0.35, size * 0.3));
        ctx.closePath();
      }
      ctx.fill();
    }
    ctx.restore();
  }

  private drawConductor(ctx: CanvasRenderingContext2D, opacity = 1) {
    const { w, h } = this;
    const x = CONDUCTOR.x * w;
    const y = CONDUCTOR.y * h;
    const r = Math.max(6, Math.min(w, h) * 0.018);
    ctx.save();
    ctx.globalAlpha = opacity;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255,255,255,0.08)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.28)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  }

  private drawGlow(ctx: CanvasRenderingContext2D, s: GlowSprite, lw: number, lh: number, glowScale: number) {
    const [r, g, b] = hexToRgb(s.color);
    const lvl = Math.max(0, Math.min(1, s.level));
    // luminance ramp: color stays saturated at pp and warms toward white at fff
    const whiten = lvl * lvl * 0.55;
    const rr = r + (255 - r) * whiten;
    const gg = g + (255 - g) * whiten;
    const bb = b + (255 - b) * whiten;
    const alpha = 0.18 + lvl * 0.82;
    const size = (0.78 + lvl * 0.42) * glowScale;
    const rx = Math.max(2, s.rx * lw * size);
    const ry = Math.max(2, s.ry * lw * size * 0.62);

    ctx.save();
    ctx.translate(s.x * lw, s.y * lh);
    ctx.rotate(s.angle);
    ctx.scale(rx, ry);
    const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    grad.addColorStop(0, `rgba(${rr | 0},${gg | 0},${bb | 0},${alpha})`);
    grad.addColorStop(0.42, `rgba(${r},${g},${b},${alpha * 0.55})`);
    grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}
