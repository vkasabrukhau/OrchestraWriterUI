import { ARC_RADIUS, CONDUCTOR } from "./seating";

/**
 * Stage guides drawn over the glow: the seating-plan arcs, the conductor's
 * podium and Customize's selection rings. The WebGL glow output is opaque,
 * so these always go on a layer above it (a 2D overlay canvas in Stage, the
 * export canvas after the glow is copied in), never under it.
 */

/** Stage colors read from the design tokens (Direction A or B). */
export interface StagePalette {
  /** lit floor near the conductor (--stage-3) */
  floor: string;
  /** middle of the stage (--stage-2) */
  mid: string;
  /** outer edge (--stage) */
  edge: string;
  /** seating-plan arcs and spokes (--stage-line) */
  line: string;
  /** vignette color (--stage-vignette, when defined) */
  vignette: string;
}

/** Used when there is no DOM or the stylesheet lacks a token (unit tests, headless harnesses). */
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

/** Seating arcs and spokes as a fraction of --stage-line. */
const SEATING_ARC_ALPHA = 0.625;
const SEATING_SPOKE_ALPHA = 0.4375;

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
    ctx.globalAlpha = conductorOpacity;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255,255,255,0.08)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.28)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  }
  for (const s of o.selection ?? []) {
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(s.x * w, s.y * h, s.r * w, s.r * w, 0, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(255,255,255,0.55)";
    ctx.setLineDash([4, 6]);
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }
}
