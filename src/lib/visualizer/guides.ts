import { hexToRgb } from "@/lib/utils/color";
import { ARC_RADIUS, CONDUCTOR } from "./seating";

/**
 * Stage guides drawn over the glow: the seating-plan arcs, the conductor's
 * podium and Customize's selection rings. The WebGL glow output is opaque,
 * so these always go on a layer above it (a 2D overlay canvas in Stage, the
 * export canvas after the glow is copied in), never under it.
 */

/** Stage colors read from the design tokens (ADR 0048: the stage is paper, its marks are ink). */
export interface StagePalette {
  /** the stage's paper (--stage); the renderer lays the glows' ink on it */
  paper: string;
  /** seating-plan arcs and spokes (--stage-line) */
  line: string;
  /** the conductor's mark and Customize's selection ring (--stage-text) */
  ink: string;
}

/** Used when there is no DOM or the stylesheet lacks a token (unit tests, headless harnesses). Mirrors globals.css. */
export const FALLBACK_STAGE_PALETTE: StagePalette = {
  paper: "#fbfbfa",
  line: "rgba(22, 23, 26, 0.07)",
  ink: "#16171a",
};

const STAGE_TOKENS: Record<keyof StagePalette, string> = {
  paper: "--stage",
  line: "--stage-line",
  ink: "--stage-text",
};

/** Seating arcs and spokes as a fraction of --stage-line. */
const SEATING_ARC_ALPHA = 1;
const SEATING_SPOKE_ALPHA = 0.7;
/** The conductor's mark and the selection ring, as fractions of the stage ink. */
const CONDUCTOR_FILL_ALPHA = 0.05;
const CONDUCTOR_LINE_ALPHA = 0.3;
const SELECTION_ALPHA = 0.6;

/** `#rrggbb` (or `#rgb`) as 0–1 RGB; null for any other CSS color. */
export function hexToUnitRgb(color: string): [number, number, number] | null {
  const c = color.trim();
  if (!/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(c)) return null;
  const [r, g, b] = hexToRgb(c);
  return [r / 255, g / 255, b / 255];
}

/** Read the stage tokens from the document. Empty or invalid values fall back per token. */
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

type GuideCtx = Pick<
  CanvasRenderingContext2D,
  "save" | "restore" | "beginPath" | "ellipse" | "arc" | "moveTo" | "lineTo" | "stroke" | "fill" | "setLineDash" | "strokeStyle" | "fillStyle" | "lineWidth" | "globalAlpha"
>;

export interface SelectionRing {
  /** rendered center, normalized 0–1 */
  x: number;
  y: number;
  /** ring radius as a fraction of stage width */
  r: number;
}

export interface DrawGuidesOptions {
  /** logical size of the stage */
  width: number;
  height: number;
  palette: StagePalette;
  seating: boolean;
  conductor: boolean;
  /** 0–1; a rhythm line (ADR 0038) fades the conductor mark out (default 1) */
  conductorOpacity?: number;
  selection?: SelectionRing[];
}

export function drawGuides(ctx: GuideCtx, o: DrawGuidesOptions) {
  const { width: w, height: h } = o;
  const cx = CONDUCTOR.x * w;
  const cy = CONDUCTOR.y * h;
  if (o.seating) {
    ctx.save();
    ctx.strokeStyle = o.palette.line;
    ctx.globalAlpha = SEATING_ARC_ALPHA;
    ctx.lineWidth = 1;
    // the default plan's rings, so a seated part sits on its arc
    for (const r of [ARC_RADIUS.Strings, ARC_RADIUS.Woodwinds, ARC_RADIUS.Brass, ARC_RADIUS.Percussion]) {
      ctx.beginPath();
      ctx.ellipse(cx, cy, r * w, r * w * (16 / 9) * 0.78, 0, Math.PI * 1.08, Math.PI * 1.92);
      ctx.stroke();
    }
    ctx.globalAlpha = SEATING_SPOKE_ALPHA;
    for (const a of [-1.1, -0.55, 0, 0.55, 1.1]) {
      ctx.beginPath();
      ctx.moveTo(cx + Math.sin(a) * 0.12 * w, cy - Math.cos(a) * 0.12 * w * 1.38);
      ctx.lineTo(cx + Math.sin(a) * 0.8 * w, cy - Math.cos(a) * 0.8 * w * 1.38);
      ctx.stroke();
    }
    ctx.restore();
  }
  const conductorOpacity = Math.max(0, Math.min(1, o.conductorOpacity ?? 1));
  if (o.conductor && conductorOpacity > 0) {
    const r = Math.max(6, Math.min(w, h) * 0.018);
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = o.palette.ink;
    ctx.globalAlpha = conductorOpacity * CONDUCTOR_FILL_ALPHA;
    ctx.fill();
    ctx.strokeStyle = o.palette.ink;
    ctx.globalAlpha = conductorOpacity * CONDUCTOR_LINE_ALPHA;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  }
  for (const s of o.selection ?? []) {
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(s.x * w, s.y * h, s.r * w, s.r * w, 0, 0, Math.PI * 2);
    ctx.strokeStyle = o.palette.ink;
    ctx.globalAlpha = SELECTION_ALPHA;
    ctx.setLineDash([4, 6]);
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }
}
