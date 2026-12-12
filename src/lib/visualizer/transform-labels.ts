import { layerActive, layerStack, type Transform, type TransformLabel, type TransformLayer } from "@/shared/display";
import { envelope } from "./glow/display-rules";
import { FALLBACK_LABEL_STYLE, type LabelStyle } from "./labels";

/**
 * Transform labels (ADR 0044): text the user writes on a transform and places
 * on the stage. Shown while the transform is, fading with its envelope; a
 * layer that is off hides its labels. One draw function serves the stage's
 * overlay canvas and the MP4 export, so the two match.
 */

/** the stage width label sizes are given at; other widths scale */
export const LABEL_BASE_WIDTH = 1280;

export interface ShownLabel {
  transformId: string;
  label: TransformLabel;
  /** 0–1 */
  alpha: number;
}

/** The labels to draw at score time `ts`, bottom layer first (a higher layer's label draws on top). */
export function transformLabelsAt(display: { layers?: TransformLayer[]; transforms?: Transform[] }, ts: number, reducedMotion: boolean): ShownLabel[] {
  const out: ShownLabel[] = [];
  for (const { layer, transforms } of layerStack(display)) {
    if (!layerActive(layer)) continue;
    for (const t of transforms) {
      if (!t.label?.text) continue;
      const alpha = envelope(t, ts, reducedMotion);
      if (alpha > 0.001) out.push({ transformId: t.id, label: t.label, alpha });
    }
  }
  return out;
}

type LabelCtx = Pick<
  CanvasRenderingContext2D,
  "save" | "restore" | "fillText" | "measureText" | "font" | "fillStyle" | "globalAlpha" | "textAlign" | "textBaseline" | "beginPath" | "moveTo" | "arcTo" | "closePath" | "fill"
>;

/** The text's font string at a stage `width`. */
export function labelFont(label: TransformLabel, width: number, style: LabelStyle = FALLBACK_LABEL_STYLE): string {
  const px = (label.size * width) / LABEL_BASE_WIDTH;
  return `${label.italic ? "italic " : ""}${label.bold ? 700 : 500} ${px.toFixed(2)}px ${label.font === "serif" ? style.serif : style.sans}`;
}

/** Where a label's box lands, px, for a stage of `width` × `height`. */
export function labelBox(ctx: Pick<LabelCtx, "save" | "restore" | "font" | "measureText">, label: TransformLabel, width: number, height: number, style: LabelStyle = FALLBACK_LABEL_STYLE) {
  const px = (label.size * width) / LABEL_BASE_WIDTH;
  const lines = label.text.split("\n");
  ctx.save();
  ctx.font = labelFont(label, width, style);
  const textW = Math.max(0, ...lines.map((l) => ctx.measureText(l).width));
  ctx.restore();
  const lineH = px * 1.2;
  const pad = label.box ? px * 0.45 : 0;
  const w = textW + pad * 2;
  const h = lineH * lines.length + pad * 2;
  const ax = label.x * width;
  const x = label.align === "left" ? ax : label.align === "right" ? ax - w : ax - w / 2;
  const y = label.y * height - h / 2;
  return { x, y, w, h, pad, lineH, lines };
}

/** Draw the shown labels onto a 2D canvas whose transform maps logical px (the caller sets device pixels). */
export function drawTransformLabels(ctx: LabelCtx, labels: ShownLabel[], options: { width: number; height: number; style?: LabelStyle }): void {
  const style = options.style ?? FALLBACK_LABEL_STYLE;
  for (const { label, alpha } of labels) {
    const b = labelBox(ctx, label, options.width, options.height, style);
    ctx.save();
    if (label.box) {
      ctx.globalAlpha = alpha * 0.62;
      ctx.fillStyle = "#0a0d11";
      roundRect(ctx, b.x, b.y, b.w, b.h, Math.min(b.h / 2, b.pad * 1.2));
      ctx.fill();
    }
    ctx.globalAlpha = alpha;
    ctx.font = labelFont(label, options.width, style);
    ctx.fillStyle = label.color;
    ctx.textBaseline = "middle";
    ctx.textAlign = label.align;
    const tx = label.align === "left" ? b.x + b.pad : label.align === "right" ? b.x + b.w - b.pad : b.x + b.w / 2;
    b.lines.forEach((line, i) => ctx.fillText(line, tx, b.y + b.pad + b.lineH * (i + 0.5)));
    ctx.restore();
  }
}

function roundRect(ctx: LabelCtx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
