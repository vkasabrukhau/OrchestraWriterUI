import { easeOutCubic, edgePoints, unitPoint } from "./motif-rings";
import type { MotifParticle } from "./motif-particles";
import type { EffectSprites, MotifRingSprite } from "./effects-frame";

/**
 * The effects overlay (ADR 0039): motif rings, motif particles, the rhythm
 * line and pitch trails, drawn additively ('lighter') with Canvas 2D over the
 * WebGL glow frame. Stage and MP4 export both call this, so preview and video
 * match. The spotlight is not drawn here: it is the renderer's shade pass.
 *
 * Kept behind this one function so a WebGL version can replace it without
 * touching the effect models. Known differences from the glows: no tone
 * mapping, so strong effects over a loud tutti clip to white sooner.
 */

/** Motif ring line widths in CSS px at a 1280 px stage; they scale with the stage. */
export const MOTIF_TRACK_WIDTH = 1.6;
export const MOTIF_FILL_WIDTH = 2.4;
export const MOTIF_TRACK_ALPHA = 0.15;

type Rgb = [number, number, number];

function hexRgb(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const rgbaOf = (rgb: Rgb, a: number) => `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
const WHITE: Rgb = [255, 255, 255];

/**
 * Draw `sprites` onto `ctx` over a `w` × `h` stage (in the context's current
 * units). The caller clears the overlay, or draws over the frame it composes.
 */
export function drawEffects(ctx: CanvasRenderingContext2D, sprites: EffectSprites, size: { w: number; h: number }): void {
  if (sprites.rings.length === 0 && sprites.particles.length === 0) return;
  for (const ring of sprites.rings) drawMotifRing(ctx, ring, size);
  if (sprites.particles.length > 0) drawParticles(ctx, sprites.particles, size);
}

/**
 * A motif ring: a faint track of every note, the played part in neon, a
 * marker at each note's start (diamonds on corner rings), the beam head with
 * a tail that stretches as it speeds up, the hit at the corner it just
 * reached, and afterimages of strong hits. Clockwise from 12 o'clock.
 */
export function drawMotifRing(ctx: CanvasRenderingContext2D, ring: MotifRingSprite, { w, h }: { w: number; h: number }): void {
  if (ring.opacity <= 0 || ring.segments.length === 0) return;
  const k = w / 1280;
  const op = ring.opacity;
  const rgb = hexRgb(ring.color);
  const cx = ring.x * w;
  const cy = ring.y * h;
  const R0 = ring.r * w;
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

/** Particles, additive so they read as light; positions are 0–1 of the stage, sizes a share of its width. */
export function drawParticles(ctx: CanvasRenderingContext2D, particles: MotifParticle[], { w, h }: { w: number; h: number }): void {
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.lineCap = "round";
  let color = "";
  let rgb: Rgb = WHITE;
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
