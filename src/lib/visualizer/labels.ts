import type { InfoMap } from "@/shared/info-map";
import { hexToUnitRgb } from "./guides";
import type { DisplaySettings } from "@/shared/project-file";
import { BRAVURA_DYNAMICS, DYNAMICS, louder, type Dynamic } from "@/shared/dynamics";
import { SECTION_ORDER, type Section } from "@/shared/sections";
import { rgbToHex } from "@/lib/utils/color";
import type { MotifKeyItem } from "./motif-rings";
import type { MotifParticlePreset } from "@/shared/motif-effects";
import { MIXED_COLOR, membersColor, partColor } from "./scene";

/**
 * Part / section labels beside each glow, with leader lines. The same layout
 * feeds the DOM overlay in Preview (Stage.tsx) and the canvas drawing used by
 * MP4 export (drawLabels), so exported frames match what the user previewed.
 * All coordinates are logical (CSS) pixels of the stage.
 */

export interface StageLabel {
  key: string;
  text: string;
  /**
   * Loudest written dynamic among the group's playing parts; null when none
   * of them is playing (the name stays, dimmed, without a glyph).
   */
  dynamic: Dynamic | null;
  color: string;
  /** normalized anchor on the stage */
  x: number;
  y: number;
  side: "left" | "right" | "top";
  level: number;
  partIds: string[];
}

export interface PlacedLabel extends StageLabel {
  /** label anchor in px: left edge (left side), right edge (right side) or center (top) */
  lx: number;
  /** vertical center (left/right) or top edge (top) in px */
  ly: number;
  /** leader line points in px, from the label toward the glow */
  line: Array<[number, number]>;
  /**
   * name and dynamic on one line (glyph after the name, COMPACT_BLOCK_HEIGHT
   * tall), for a side column too crowded for two-line blocks
   */
  compact?: boolean;
  /** widest the name may draw, px; longer names end in an ellipsis */
  maxWidth: number;
}

export interface LabelPart {
  id: string;
  playing: boolean;
  dynamic: Dynamic;
  level: number;
}

export type LabelMode = DisplaySettings["labelMode"];

/** Minimum vertical distance between two label centers on the same side, px. */
export const LABEL_MIN_GAP = 46;
/** Minimum horizontal distance between neighboring top (percussion) label centers, px. */
export const LABEL_TOP_SPACING = 110;
/** Free space between the stage's top edge and the highest label block, px. */
export const LABEL_TOP_INSET = 12;
/** Height of a label block (10 px name + 4 px gap + 19 px dynamic, rounded up for the DOM line box), px. */
export const LABEL_BLOCK_HEIGHT = 34;
/** Horizontal padding kept between a top label and its neighbors or the side columns, px. */
const TOP_LABEL_PAD = 16;
/** Height of a compact label (name and dynamic on one line), px. */
export const COMPACT_BLOCK_HEIGHT = 16;
/** Preferred distance between compact label centers, px. */
export const COMPACT_MIN_GAP = 22;
/** A label is at most this wide, px, and never more than LABEL_MAX_FRACTION of the stage width. */
export const LABEL_MAX_WIDTH = 150;
export const LABEL_MAX_FRACTION = 0.22;

/** Widest a label block may be on a stage `w` px wide. */
export function labelMaxWidth(w: number): number {
  return Math.min(LABEL_MAX_WIDTH, w * LABEL_MAX_FRACTION);
}

/** Typography of a label block, in logical px. Mirrors the DOM overlay classes in Stage.tsx. */
export const LABEL_METRICS = {
  textSize: 10,
  /** 0.18em tracking */
  tracking: 1.8,
  dynSize: 19,
  /** gap between the name and the dynamic (mt-1) */
  dynGap: 4,
  conductorSize: 9,
  /** 0.2em tracking */
  conductorTracking: 1.8,
  /** compact labels: the dynamic after the name, in a fixed slot so the name doesn't move as it changes */
  compactDynSize: 15,
  compactDynGap: 5,
  compactDynSlot: 22,
} as const;

/**
 * Scripts whose letters join (Arabic, Syriac, Thaana, N'Ko) or that have no
 * case and read right to left (Hebrew). Letter-spacing breaks the joins and
 * uppercasing does nothing useful, so labels in them are drawn as written.
 */
export function isJoiningScript(text: string): boolean {
  return JOINING.test(text);
}
const JOINING = /[\u0590-\u05FF\u0600-\u06FF\u0700-\u074F\u0750-\u077F\u0780-\u07BF\u07C0-\u07FF\u0860-\u086F\u0870-\u089F\u08A0-\u08FF\uFB1D-\uFB4F\uFB50-\uFDFF\uFE70-\uFEFF]/;

/** The name as a label shows it: uppercase, except in joining scripts. */
export function labelText(text: string): string {
  return isJoiningScript(text) ? text : text.toUpperCase();
}

/** Strings get their own labels; other sections are labeled as a group with their loudest dynamic. */
export function computeLabels(
  infoMap: InfoMap,
  display: DisplaySettings,
  parts: LabelPart[],
  mode: LabelMode,
  previewAll?: boolean,
  /** parts whose brightness isn't the written dynamic right now (ADR 0030): their dynamic isn't shown */
  remapped?: ReadonlySet<string>,
  /** each glow's color this frame (sRGB 0–1), so a label matches its glow when color follows pitch (ADR 0032) */
  liveColors?: ReadonlyMap<string, readonly number[]>,
): StageLabel[] {
  const visible = new Set(display.visibleParts);
  const byId = new Map(parts.map((p) => [p.id, p]));
  const instById = new Map(infoMap.instruments.map((i) => [i.id, i]));
  const sectionOf = (id: string): Section => display.sections[id] ?? instById.get(id)?.section ?? "Other";
  const out: StageLabel[] = [];
  const groups = new Map<string, { section: Section; ids: string[] }>();

  for (const inst of infoMap.instruments) {
    if (!visible.has(inst.id)) continue;
    const section = sectionOf(inst.id);
    const key = mode === "parts" || section === "Strings" ? inst.id : section;
    const g = groups.get(key) ?? { section, ids: [] };
    g.ids.push(inst.id);
    groups.set(key, g);
  }

  for (const [key, g] of groups) {
    let sx = 0;
    let sy = 0;
    let level = 0;
    let dyn: Dynamic | null = null;
    for (const id of g.ids) {
      const pos = display.positions[id] ?? { x: 0.5, y: 0.5 };
      sx += pos.x;
      sy += pos.y;
      const pf = byId.get(id);
      const lv = previewAll ? 0.55 : (pf?.level ?? 0);
      level = Math.max(level, lv);
      if (pf && (pf.playing || previewAll) && !remapped?.has(id)) dyn = dyn ? louder(dyn, pf.dynamic) : pf.dynamic;
    }
    const n = g.ids.length;
    const x = sx / n;
    const y = sy / n;
    const inst = instById.get(g.ids[0])!;
    const text = g.ids.length === 1 && (mode === "parts" || g.section === "Strings") ? inst.name : g.section;
    const color = labelColor(infoMap, display, g.ids, liveColors);
    const side: StageLabel["side"] = g.section === "Percussion" && g.ids.length > 1 ? "top" : x < 0.5 ? "left" : "right";
    out.push({ key, text, dynamic: dyn, color, x, y, side, level, partIds: g.ids });
  }
  // stable order: sections then y
  out.sort((a, b) => SECTION_ORDER.indexOf(sectionOf(a.partIds[0])) - SECTION_ORDER.indexOf(sectionOf(b.partIds[0])) || a.y - b.y);
  return out;
}

export interface PlaceLabelsOptions {
  /** preferred distance between label centers on a side; default LABEL_MIN_GAP */
  minGap?: number;
  /** px kept free at the bottom (e.g. for an export caption) */
  bottomInset?: number;
  /** a box in the top-left corner (e.g. the export legend) that labels must stay out of, px */
  avoidTopLeft?: { right: number; bottom: number };
}

/**
 * Column placement with collision avoidance, and leader lines that bend once.
 *
 * Left and right columns keep every block between LABEL_TOP_INSET and the
 * bottom limit. A column with more labels than fit at `minGap` is squeezed to
 * the largest even spacing that fits (about 28 px for 24 labels on a 720-px
 * stage) rather than letting clamped labels stack at one edge. Top
 * labels sit LABEL_TOP_INSET below the edge, spread horizontally between the
 * two columns, with a leader from the bottom of the block to the glow.
 */
export function placeLabels(labels: StageLabel[], w: number, h: number, options: PlaceLabelsOptions = {}): PlacedLabel[] {
  if (!w || !h) return [];
  const minGap = options.minGap ?? LABEL_MIN_GAP;
  const top = LABEL_TOP_INSET + LABEL_BLOCK_HEIGHT / 2;
  const bottom = Math.max(top, h - 30 - (options.bottomInset ?? 0));
  const margin = w * 0.045;
  const cap = labelMaxWidth(w);
  const m = LABEL_METRICS;
  const compactName = Math.max(0, cap - m.compactDynGap - m.compactDynSlot);
  const out: PlacedLabel[] = [];
  const colWidth = { left: 0, right: 0 };
  const avoid = options.avoidTopLeft;
  const tops = labels.filter((l) => l.side === "top").sort((a, b) => a.x - b.x);
  // side columns start below the top (percussion) band when there is one
  const bandTop = tops.length > 0 ? LABEL_TOP_INSET + LABEL_BLOCK_HEIGHT + 8 : 0;
  for (const side of ["left", "right"] as const) {
    const col = labels.filter((l) => l.side === side).sort((a, b) => a.y - b.y);
    if (col.length === 0) continue;
    // the left column starts below a top-left box (it shares the column's x range)
    const edge = Math.max(bandTop, side === "left" && avoid && avoid.right > margin ? avoid.bottom + 8 : 0);
    // two-line blocks when they fit at full height; otherwise name and dynamic on one line
    const fullTop = Math.max(top, edge + LABEL_BLOCK_HEIGHT / 2);
    const compact = col.length > 1 && (bottom - fullTop) / (col.length - 1) < Math.min(minGap, LABEL_BLOCK_HEIGHT + 2);
    const blockH = compact ? COMPACT_BLOCK_HEIGHT : LABEL_BLOCK_HEIGHT;
    const colTop = Math.max(LABEL_TOP_INSET + blockH / 2, edge + blockH / 2);
    const nameMax = compact ? compactName : cap;
    const blockW = (l: StageLabel) => (compact ? Math.min(cap, labelWidthEstimate(l.text, nameMax) + m.compactDynGap + m.compactDynSlot) : labelWidthEstimate(l.text, nameMax));
    colWidth[side] = Math.max(...col.map(blockW));
    const ys = spread(
      col.map((l) => h * l.y),
      colTop,
      Math.max(colTop, bottom),
      col.map(() => (compact ? Math.min(minGap, COMPACT_MIN_GAP) : minGap)),
    );
    col.forEach((l, i) => {
      const ly = ys[i];
      const bx = w * l.x;
      const by = h * l.y;
      const lx = side === "left" ? margin : w - margin;
      const labelW = blockW(l);
      const start: [number, number] = side === "left" ? [lx + labelW + 8, ly] : [lx - labelW - 8, ly];
      const reach = side === "left" ? bx - w * 0.07 : bx + w * 0.07;
      const bend: [number, number] = [
        side === "left" ? Math.max(start[0] + 8, reach - Math.abs(by - ly) * 0.9) : Math.min(start[0] - 8, reach + Math.abs(by - ly) * 0.9),
        ly,
      ];
      out.push({ ...l, lx, ly, line: [start, bend, [reach, by]], compact, maxWidth: nameMax });
    });
  }

  if (tops.length > 0) {
    const widths = tops.map((l) => labelWidthEstimate(l.text, cap));
    // keep clear of the side columns' whole x range, not just the labels at the same height
    let left = colWidth.left ? margin + colWidth.left + TOP_LABEL_PAD : margin;
    if (avoid && avoid.bottom > LABEL_TOP_INSET) left = Math.max(left, avoid.right + TOP_LABEL_PAD);
    const right = colWidth.right ? w - margin - colWidth.right - TOP_LABEL_PAD : w - margin;
    const gaps = widths.map((wd, i) => (i === 0 ? 0 : Math.max(LABEL_TOP_SPACING, (widths[i - 1] + wd) / 2 + TOP_LABEL_PAD)));
    const xs = spread(
      tops.map((l) => w * l.x),
      left + widths[0] / 2,
      right - widths[widths.length - 1] / 2,
      gaps,
    );
    const ly = LABEL_TOP_INSET;
    const lineTop = ly + LABEL_BLOCK_HEIGHT + 4;
    tops.forEach((l, i) => {
      const lx = xs[i];
      // aim just above the glow center, but never back up into the label
      const end: [number, number] = [w * l.x, Math.max(lineTop + 6, h * l.y - h * 0.05)];
      out.push({ ...l, lx, ly, line: [[lx, lineTop], end], maxWidth: cap });
    });
  }
  return out;
}

/**
 * 1-D collision avoidance: move sorted positions apart by at least gaps[i]
 * (distance from item i-1 to item i; gaps[0] is ignored) while keeping them
 * within [lo, hi]. When the gaps don't fit, they shrink proportionally until
 * they do, so a crowded run is spaced evenly instead of piling up at an edge.
 */
function spread(desired: number[], lo: number, hi: number, gaps: number[]): number[] {
  const n = desired.length;
  if (n === 0) return [];
  const hiC = Math.max(lo, hi);
  const room = hiC - lo;
  let g = gaps.map((v, i) => (i === 0 ? 0 : v));
  const need = g.reduce((a, b) => a + b, 0);
  if (need > room) g = g.map((v) => (v * room) / need);
  const out = desired.map((v) => Math.max(lo, Math.min(hiC, v)));
  for (let i = 1; i < n; i++) out[i] = Math.max(out[i], out[i - 1] + g[i]);
  let limit = hiC;
  for (let i = n - 1; i >= 0; i--) {
    out[i] = Math.min(out[i], limit);
    limit = out[i] - g[i];
  }
  return out;
}

/**
 * Width of a label name in px: uppercase, 10 px semibold, 0.18em tracking.
 * Per-character classes because wide capitals (W, M) and narrow ones (I)
 * differ by 2× at this size; within ~10 % of measureText for orchestra names.
 * Capped at `maxWidth` (default LABEL_MAX_WIDTH), where drawing ellipsizes.
 */
export function labelWidthEstimate(text: string, maxWidth: number = LABEL_MAX_WIDTH): number {
  let px = 0;
  // joining scripts: no tracking, no uppercase
  if (isJoiningScript(text)) px = [...text].length * 6.5;
  else for (const ch of text.toUpperCase()) px += NARROW.test(ch) ? 5 : WIDE.test(ch) ? 11.5 : 9;
  return Math.min(maxWidth, Math.max(Math.min(60, maxWidth), px));
}
const NARROW = /[I1.,:;'’()\-/ ]/;
const WIDE = /[MW]/;

/* ------------------------------------------------------------------ */
/* Canvas drawing (export)                                              */
/* ------------------------------------------------------------------ */

/** Fonts and colors for canvas labels, resolved from the app's CSS tokens. */
export interface LabelStyle {
  /** font-family list for UI text (Inter) */
  sans: string;
  /** font-family list for serif text (Lora) */
  serif: string;
  /** true when "Bravura Text" has loaded; otherwise dynamics are drawn as Lora italic letters */
  bravura: boolean;
  /** label text color (--stage-text-2) */
  text: string;
  /** strong caption text (--stage-text) */
  textStrong: string;
  /** conductor caption color (--stage-text-3) */
  textMuted: string;
  /** legend ladder ink (--stage-text) */
  accent: string;
}

/**
 * Used only when no app stylesheet is present (tests, headless harnesses).
 * Mirrors the stage tokens in src/app/globals.css.
 */
export const FALLBACK_LABEL_STYLE: LabelStyle = {
  sans: "Inter, ui-sans-serif, system-ui, sans-serif",
  serif: "Lora, 'Iowan Old Style', Georgia, serif",
  bravura: false,
  text: "rgba(22, 23, 26, 0.66)",
  textStrong: "#16171a",
  textMuted: "rgba(22, 23, 26, 0.42)",
  accent: "#16171a",
};

/** Read the stage tokens (--stage-text*, --font-inter, --font-lora) and whether Bravura Text is loaded. */
export function resolveLabelStyle(root?: Element): LabelStyle {
  if (typeof document === "undefined" || typeof getComputedStyle === "undefined") return FALLBACK_LABEL_STYLE;
  const el = root ?? document.documentElement;
  const cs = getComputedStyle(el);
  const v = (name: string) => cs.getPropertyValue(name).trim();
  const inter = v("--font-inter");
  const lora = v("--font-lora");
  return {
    sans: inter ? `${inter}, ui-sans-serif, system-ui, sans-serif` : FALLBACK_LABEL_STYLE.sans,
    serif: lora ? `${lora}, 'Iowan Old Style', Georgia, serif` : FALLBACK_LABEL_STYLE.serif,
    bravura: isBravuraLoaded(),
    text: v("--stage-text-2") || FALLBACK_LABEL_STYLE.text,
    textStrong: v("--stage-text") || FALLBACK_LABEL_STYLE.textStrong,
    textMuted: v("--stage-text-3") || FALLBACK_LABEL_STYLE.textMuted,
    accent: v("--stage-text") || FALLBACK_LABEL_STYLE.accent,
  };
}

export function isBravuraLoaded(): boolean {
  if (typeof document === "undefined" || !document.fonts) return false;
  let loaded = false;
  document.fonts.forEach((f) => {
    if (f.family.replace(/["']/g, "") === "Bravura Text" && f.status === "loaded") loaded = true;
  });
  return loaded;
}

/** All dynamic glyphs, for document.fonts.load(…, text) so the unicode-range face is fetched. */
export const BRAVURA_SAMPLE = Object.values(BRAVURA_DYNAMICS).join("");

export interface DrawLabelsOptions {
  /** logical stage size in px; the caller sets the device-pixel transform */
  width: number;
  height: number;
  showConductor: boolean;
  style?: LabelStyle;
}

type LabelCtx = Pick<
  CanvasRenderingContext2D,
  | "save"
  | "restore"
  | "beginPath"
  | "moveTo"
  | "lineTo"
  | "stroke"
  | "fillText"
  | "measureText"
  | "font"
  | "fillStyle"
  | "strokeStyle"
  | "lineWidth"
  | "globalAlpha"
  | "textAlign"
  | "textBaseline"
>;

/**
 * Draw leader lines, uppercase names and the current dynamic for each placed
 * label, plus the "Conductor" caption, onto a 2D canvas. Geometry matches the
 * DOM overlay in Stage.tsx: name 10px semibold uppercase, dynamic 19px below.
 */
export function drawLabels(ctx: LabelCtx, layout: PlacedLabel[], options: DrawLabelsOptions): void {
  const style = options.style ?? FALLBACK_LABEL_STYLE;
  const m = LABEL_METRICS;
  const blockH = m.textSize + m.dynGap + m.dynSize;
  ctx.save();

  // leader lines
  ctx.lineWidth = 1;
  for (const l of layout) {
    if (l.line.length < 2) continue;
    ctx.globalAlpha = clamp01(0.25 + l.level * 0.5);
    ctx.strokeStyle = labelInk(l.color);
    ctx.beginPath();
    ctx.moveTo(l.line[0][0], l.line[0][1]);
    for (let i = 1; i < l.line.length; i++) ctx.lineTo(l.line[i][0], l.line[i][1]);
    ctx.stroke();
  }

  // text blocks
  for (const l of layout) {
    ctx.globalAlpha = clamp01(0.4 + l.level * 0.6);
    const font = `600 ${m.textSize}px ${style.sans}`;
    ctx.font = font;
    ctx.fillStyle = style.text;
    const joining = isJoiningScript(l.text);
    const tracking = joining ? 0 : m.tracking;
    const name = fitLabelText(ctx, labelText(l.text), l.maxWidth, tracking, font);
    const drawName = (x: number, y: number) => (tracking ? withTracking(ctx, tracking, () => ctx.fillText(name, x, y)) : ctx.fillText(name, x, y));

    if (l.compact) {
      // one line: name, then the dynamic in a fixed slot (right side: the slot at the edge)
      ctx.textBaseline = "middle";
      const slotX = l.side === "right" ? l.lx - m.compactDynSlot : 0;
      let glyphX: number;
      if (l.side === "right") {
        ctx.textAlign = "right";
        drawName(slotX - m.compactDynGap, l.ly);
        glyphX = slotX;
      } else {
        ctx.textAlign = "left";
        drawName(l.lx, l.ly);
        glyphX = l.lx + measureTracked(ctx, name, tracking) + m.compactDynGap;
      }
      if (!l.dynamic) continue;
      ctx.fillStyle = labelInk(l.color);
      ctx.textAlign = "left";
      // the glyph's baseline on the name's baseline (10 px caps, centered on ly)
      ctx.textBaseline = "alphabetic";
      setDynFont(ctx, style, m.compactDynSize);
      ctx.fillText(dynGlyph(style, l.dynamic), glyphX, l.ly + m.textSize * 0.36);
      continue;
    }

    ctx.textBaseline = "top";
    ctx.textAlign = l.side === "right" ? "right" : l.side === "top" ? "center" : "left";
    const top = l.side === "top" ? l.ly : l.ly - blockH / 2;
    drawName(l.lx, top);
    // a silent group keeps its name (dimmed by level) and draws no glyph
    if (!l.dynamic) continue;
    ctx.fillStyle = labelInk(l.color);
    const dynTop = top + m.textSize + m.dynGap;
    setDynFont(ctx, style, m.dynSize);
    ctx.fillText(dynGlyph(style, l.dynamic), l.lx, dynTop);
  }

  if (options.showConductor) {
    ctx.globalAlpha = 1;
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.font = `600 ${m.conductorSize}px ${style.sans}`;
    ctx.fillStyle = style.textMuted;
    withTracking(ctx, m.conductorTracking, () => ctx.fillText("CONDUCTOR", options.width / 2, options.height * 0.975));
  }
  ctx.restore();
}

/** Width of `text` as drawn with `tracking` px letter-spacing. */
function measureTracked(ctx: LabelCtx, text: string, tracking: number): number {
  let w = 0;
  if (tracking) withTracking(ctx, tracking, () => (w = ctx.measureText(text).width));
  else w = ctx.measureText(text).width;
  return w;
}

const fitCache = new Map<string, string>();

/** `text`, cut to fit `maxWidth` px with an ellipsis. Cached per font, width and text (labels repeat every frame). */
export function fitLabelText(ctx: LabelCtx, text: string, maxWidth: number, tracking: number, font: string): string {
  const key = `${font}|${tracking}|${Math.round(maxWidth)}|${text}`;
  const hit = fitCache.get(key);
  if (hit !== undefined) return hit;
  let out = text;
  if (measureTracked(ctx, text, tracking) > maxWidth) {
    const chars = [...text];
    let lo = 0;
    let hi = chars.length;
    // the longest prefix that fits with the ellipsis
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (measureTracked(ctx, chars.slice(0, mid).join("").trimEnd() + "…", tracking) <= maxWidth) lo = mid;
      else hi = mid - 1;
    }
    out = lo > 0 ? chars.slice(0, lo).join("").trimEnd() + "…" : "…";
  }
  if (fitCache.size > 1000) fitCache.clear();
  fitCache.set(key, out);
  return out;
}

/** Bottom-left caption for exported video: "Title · bar N of M". */
export function drawCaption(
  ctx: LabelCtx,
  caption: { title: string; detail: string },
  options: { width: number; height: number; style?: LabelStyle },
): void {
  const style = options.style ?? FALLBACK_LABEL_STYLE;
  const x = options.width * 0.045;
  const y = options.height - options.height * 0.025;
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.textAlign = "left";
  ctx.textBaseline = "bottom";
  ctx.font = `600 13px ${style.serif}`;
  ctx.fillStyle = style.textStrong;
  const title = caption.title.trim();
  ctx.fillText(title, x, y);
  const titleW = title ? ctx.measureText(title).width : 0;
  ctx.font = `500 12px ${style.sans}`;
  ctx.fillStyle = style.text;
  ctx.fillText(title ? `  ·  ${caption.detail}` : caption.detail, x + titleW, y);
  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* Legend (export)                                                      */
/* ------------------------------------------------------------------ */

/** Logical px. Mirrors LadderDots (src/components/music/DynamicLegend.tsx) at left-4 top-4. */
export const LEGEND_METRICS = {
  x: 16,
  y: 16,
  padX: 14,
  padY: 8,
  radius: 16,
  dot: 12,
  /** gap-3 between the seven columns */
  colGap: 12,
  /** gap-1.5 between a dot and its glyph */
  dotGap: 6,
  dynSize: 15,
  captionGap: 6,
  captionSize: 9.5,
  captionTracking: 1.71,
  /** the section color key below the ladder */
  keyGap: 8,
  keyPadX: 12,
  keyPadY: 9,
  keyDot: 8,
  keyRow: 18,
  keyTextSize: 10,
  keyTracking: 1.8,
} as const;

/** .stage-glass in globals.css has no token yet; these mirror it. */
const GLASS_FILL = "rgba(255, 255, 255, 0.78)";
const GLASS_LINE = "rgba(22, 23, 26, 0.08)";
/** The ladder's dots, pp → fff: the stage ink from a faint wash to full depth (LadderDots uses the same two numbers). */
export const LADDER_ALPHA = { from: 0.1, to: 0.92 } as const;
const LEGEND_CAPTION = "SOFTEST TO LOUDEST";

export interface DrawLegendOptions {
  /** logical stage size in px; the caller sets the device-pixel transform */
  width: number;
  height: number;
  sectionColors: Record<Section, string>;
  /** sections listed in the color key, in display order; empty draws the ladder only */
  sectionsPresent: Section[];
  /** color key entries; when given, replaces the per-section key (color groups, ADR 0030) */
  key?: { name: string; color: string }[];
  style?: LabelStyle;
}

export interface LegendBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

type LegendCtx = LabelCtx & Pick<CanvasRenderingContext2D, "arc" | "arcTo" | "closePath" | "fill" | "createRadialGradient">;

/** Sections that have at least one visible part, in seating order (for the export color key). */
export function visibleSections(infoMap: InfoMap, display: DisplaySettings): Section[] {
  const visible = new Set(display.visibleParts);
  const present = new Set<Section>();
  for (const inst of infoMap.instruments) if (visible.has(inst.id)) present.add(display.sections[inst.id] ?? inst.section);
  return SECTION_ORDER.filter((s) => present.has(s));
}

/** Where the legend (ladder plus optional key) lands, in logical px. Use it to keep labels clear. */
export function legendBounds(ctx: LegendCtx, options: DrawLegendOptions): LegendBox {
  return legendLayout(ctx, options).bounds;
}

/**
 * The pp → fff ladder in the top-left corner (seven dots, a faint wash to
 * full depth, the dynamic below each, "Softest to loudest"), plus a section
 * color key under it when `sectionsPresent` is non-empty. Matches the
 * on-stage LadderDots so exported video carries a visible legend.
 */
export function drawLegend(ctx: LegendCtx, options: DrawLegendOptions): LegendBox {
  const style = options.style ?? FALLBACK_LABEL_STYLE;
  const m = LEGEND_METRICS;
  const lay = legendLayout(ctx, options);
  if (lay.bounds.width + m.x * 2 > options.width || lay.bounds.height + m.y * 2 > options.height) return { x: m.x, y: m.y, width: 0, height: 0 };
  ctx.save();
  ctx.globalAlpha = 1;

  // ladder panel
  glassPanel(ctx, m.x, m.y, lay.ladder.width, lay.ladder.height, m.radius);
  const dotY = m.y + m.padY + m.dot / 2;
  let cx = m.x + (lay.ladder.width - lay.rowWidth) / 2;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  DYNAMICS.forEach((d, i) => {
    const t = i / (DYNAMICS.length - 1);
    const colW = lay.colWidths[i];
    const x = cx + colW / 2;
    // ink, a faint wash to full depth (as in LadderDots)
    ctx.fillStyle = withAlpha(style.accent, LADDER_ALPHA.from + t * (LADDER_ALPHA.to - LADDER_ALPHA.from));
    ctx.beginPath();
    ctx.arc(x, dotY, m.dot / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = style.textStrong;
    setDynFont(ctx, style, m.dynSize);
    ctx.fillText(dynGlyph(style, d), x, dotY + m.dot / 2 + m.dotGap);
    cx += colW + m.colGap;
  });
  ctx.font = `600 ${m.captionSize}px ${style.sans}`;
  ctx.fillStyle = style.textMuted;
  withTracking(ctx, m.captionTracking, () => ctx.fillText(LEGEND_CAPTION, m.x + lay.ladder.width / 2, lay.captionTop));

  // section color key
  if (lay.key) {
    const k = lay.key;
    glassPanel(ctx, m.x, k.y, k.width, k.height, 12);
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.font = `600 ${m.keyTextSize}px ${style.sans}`;
    keyEntries(options).forEach(({ name, color }, i) => {
      const y = k.y + m.keyPadY + m.keyRow * i + m.keyRow / 2;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(m.x + m.keyPadX + m.keyDot / 2, y, m.keyDot / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = style.text;
      withTracking(ctx, m.keyTracking, () => ctx.fillText(name.toUpperCase(), m.x + m.keyPadX + m.keyDot + 8, y));
    });
  }
  ctx.restore();
  return lay.bounds;
}

function legendLayout(ctx: LegendCtx, options: DrawLegendOptions) {
  const style = options.style ?? FALLBACK_LABEL_STYLE;
  const m = LEGEND_METRICS;
  ctx.save();
  setDynFont(ctx, style, m.dynSize);
  const colWidths = DYNAMICS.map((d) => Math.max(m.dot, ctx.measureText(dynGlyph(style, d)).width));
  ctx.font = `600 ${m.captionSize}px ${style.sans}`;
  const captionW = ctx.measureText(LEGEND_CAPTION).width + m.captionTracking * LEGEND_CAPTION.length;
  ctx.font = `600 ${m.keyTextSize}px ${style.sans}`;
  const keyTextW = Math.max(0, ...keyEntries(options).map(({ name }) => ctx.measureText(name.toUpperCase()).width + m.keyTracking * name.length));
  ctx.restore();

  const rowWidth = colWidths.reduce((a, b) => a + b, 0) + m.colGap * (DYNAMICS.length - 1);
  const ladder = {
    width: Math.max(rowWidth, captionW) + m.padX * 2,
    height: m.padY * 2 + m.dot + m.dotGap + m.dynSize + m.captionGap + m.captionSize,
  };
  const captionTop = m.y + m.padY + m.dot + m.dotGap + m.dynSize + m.captionGap;
  const n = keyEntries(options).length;
  const key = n
    ? { y: m.y + ladder.height + m.keyGap, width: m.keyPadX * 2 + m.keyDot + 8 + keyTextW, height: m.keyPadY * 2 + m.keyRow * n }
    : null;
  const bounds: LegendBox = {
    x: m.x,
    y: m.y,
    width: Math.max(ladder.width, key?.width ?? 0),
    height: key ? key.y + key.height - m.y : ladder.height,
  };
  return { colWidths, rowWidth, ladder, captionTop, key, bounds };
}

/* ------------------------------------------------------------------ */
/* Motif key (export)                                                   */
/* ------------------------------------------------------------------ */

/** Logical px. Mirrors MotifKey (src/components/visualizer/MotifKey.tsx). */
export const MOTIF_KEY_METRICS = { padX: 12, padY: 8, title: 9.5, titleGap: 4, row: 18, glyph: 12, glyphGap: 8, text: 11, countGap: 10 } as const;
const MOTIF_KEY_TITLE = "MOTIFS";

export interface DrawMotifKeyOptions {
  /** top-left corner, logical px */
  x: number;
  y: number;
  items: MotifKeyItem[];
  style?: LabelStyle;
}

function motifKeySize(ctx: LabelCtx, options: DrawMotifKeyOptions) {
  const style = options.style ?? FALLBACK_LABEL_STYLE;
  const m = MOTIF_KEY_METRICS;
  ctx.save();
  ctx.font = `600 ${m.text}px ${style.sans}`;
  const nameW = Math.max(0, ...options.items.map((i) => ctx.measureText(i.name).width));
  ctx.font = `500 ${m.text - 1}px ${style.sans}`;
  const countW = Math.max(0, ...options.items.map((i) => (i.count > 0 ? ctx.measureText(`×${i.count}`).width : 0)));
  ctx.restore();
  return {
    width: m.padX * 2 + m.glyph + m.glyphGap + nameW + (countW > 0 ? m.countGap + countW : 0),
    height: m.padY * 2 + m.title + m.titleGap + m.row * options.items.length,
  };
}

/** Where the motif key lands; zero size when there are no motifs. */
export function motifKeyBounds(ctx: LabelCtx, options: DrawMotifKeyOptions): LegendBox {
  if (options.items.length === 0) return { x: options.x, y: options.y, width: 0, height: 0 };
  const size = motifKeySize(ctx, options);
  return { x: options.x, y: options.y, ...size };
}

/** The key for motif colors: particle shape, color and name per kept motif, lit while it plays. */
export function drawMotifKey(ctx: CanvasRenderingContext2D, options: DrawMotifKeyOptions): LegendBox {
  const box = motifKeyBounds(ctx, options);
  if (box.width === 0) return box;
  const style = options.style ?? FALLBACK_LABEL_STYLE;
  const m = MOTIF_KEY_METRICS;
  ctx.save();
  glassPanel(ctx, box.x, box.y, box.width, box.height, 12);
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.font = `600 ${m.title}px ${style.sans}`;
  ctx.fillStyle = style.textMuted;
  withTracking(ctx, 1.71, () => ctx.fillText(MOTIF_KEY_TITLE, box.x + m.padX, box.y + m.padY));
  ctx.textBaseline = "middle";
  options.items.forEach((item, i) => {
    const y = box.y + m.padY + m.title + m.titleGap + m.row * i + m.row / 2;
    if (item.bandKind !== undefined) drawBandGlyph(ctx, item.bandKind, box.x + m.padX + m.glyph / 2, y, m.glyph / 2, item.color);
    else if (item.trailAngle !== undefined) drawTrailGlyph(ctx, item.trailAngle, box.x + m.padX + m.glyph / 2, y, m.glyph / 2, item.color);
    else drawMotifGlyph(ctx, item.preset, box.x + m.padX + m.glyph / 2, y, m.glyph / 2, item.color);
    ctx.font = `600 ${m.text}px ${style.sans}`;
    ctx.fillStyle = item.active ? style.textStrong : style.textMuted;
    ctx.fillText(item.name, box.x + m.padX + m.glyph + m.glyphGap, y);
    if (item.count > 0) {
      ctx.font = `500 ${m.text - 1}px ${style.sans}`;
      ctx.fillStyle = style.textMuted;
      ctx.textAlign = "right";
      ctx.fillText(`×${item.count}`, box.x + box.width - m.padX, y);
      ctx.textAlign = "left";
    }
  });
  ctx.restore();
  return box;
}

/** A motif's particle shape as a small icon (matches MotifGlyph in the DOM). */
/** A pitch trail's key glyph: dots from low (faint) to high (bright, arrowhead), at right angles to the drift. */
/** A doubling band's key glyph (matches BandGlyph): two dots joined solid, by two strands, or dashed. */
export function drawBandGlyph(ctx: CanvasRenderingContext2D, kind: "unison" | "octave" | "parallel", x: number, y: number, r: number, color: string) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineCap = "round";
  const line = (dy: number, width: number) => {
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x - r * 0.57, y + dy);
    ctx.lineTo(x + r * 0.57, y + dy);
    ctx.stroke();
  };
  if (kind === "octave") {
    line(-r * 0.14, Math.max(1, r * 0.14));
    line(r * 0.14, Math.max(1, r * 0.14));
  } else {
    if (kind === "parallel") ctx.setLineDash([r * 0.28, r * 0.23]);
    line(0, Math.max(1, r * 0.23));
    ctx.setLineDash([]);
  }
  for (const dx of [-0.71, 0.71]) {
    ctx.beginPath();
    ctx.arc(x + dx * r, y, r * 0.26, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export function drawTrailGlyph(ctx: CanvasRenderingContext2D, angle: number, x: number, y: number, r: number, color: string) {
  const a = ((angle + 90) * Math.PI) / 180;
  const ux = Math.cos(a);
  const uy = -Math.sin(a);
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  for (let i = 0; i < 3; i++) {
    const k = -0.8 + i * 0.6;
    ctx.globalAlpha = 0.35 + i * 0.3;
    ctx.beginPath();
    ctx.arc(x + ux * k * r, y + uy * k * r, r * 0.22, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  const tipX = x + ux * r;
  const tipY = y + uy * r;
  ctx.lineWidth = Math.max(1, r * 0.22);
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(tipX - ux * r * 0.45 - uy * r * 0.35, tipY - uy * r * 0.45 + ux * r * 0.35);
  ctx.lineTo(tipX, tipY);
  ctx.lineTo(tipX - ux * r * 0.45 + uy * r * 0.35, tipY - uy * r * 0.45 - ux * r * 0.35);
  ctx.stroke();
  ctx.restore();
}

export function drawMotifGlyph(ctx: CanvasRenderingContext2D, preset: MotifParticlePreset, x: number, y: number, r: number, color: string) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.beginPath();
  if (preset === "sparks") {
    ctx.lineWidth = r * 0.28;
    ctx.lineCap = "round";
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 4;
      ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      ctx.lineTo(-Math.cos(a) * r, -Math.sin(a) * r);
    }
    ctx.stroke();
  } else if (preset === "embers") {
    for (const [dx, dy, rr] of [[-0.43, 0.29, 0.34], [0.37, 0.23, 0.29], [0, -0.43, 0.3]]) {
      ctx.moveTo(dx * r + rr * r, dy * r);
      ctx.arc(dx * r, dy * r, rr * r, 0, Math.PI * 2);
    }
    ctx.fill();
  } else if (preset === "petals") {
    ctx.ellipse(0, 0, r * 0.86, r * 0.39, 0.49, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.moveTo(0, -r * 0.86);
    ctx.lineTo(r * 0.71, r * 0.64);
    ctx.lineTo(-r * 0.57, r * 0.43);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function glassPanel(ctx: LegendCtx, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
  ctx.fillStyle = GLASS_FILL;
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = GLASS_LINE;
  ctx.stroke();
}

function setDynFont(ctx: LabelCtx, style: LabelStyle, size: number) {
  ctx.font = style.bravura ? `${size}px "Bravura Text"` : `italic 600 ${size}px ${style.serif}`;
}

function dynGlyph(style: LabelStyle, d: Dynamic) {
  return style.bravura ? BRAVURA_DYNAMICS[d] : d;
}

/** Relative luminance a label's ink may have at most: about 4.2:1 against the stage's paper. */
const LABEL_INK_LUMINANCE = 0.19;

/**
 * A part's color as ink for text and hairlines on the paper stage: the same
 * hue, darkened until it reads against the paper. A glow may be pale (gold,
 * a tint); its name, dynamic and leader line must still be legible. Colors
 * that are dark enough, and anything that is not a hex color, pass through.
 */
export function labelInk(color: string): string {
  const rgb = hexToUnitRgb(color);
  if (!rgb) return color;
  const lin = rgb.map((c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
  const luminance = 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
  if (luminance <= LABEL_INK_LUMINANCE) return color;
  // scale the linear channels together: hue and saturation hold
  const f = LABEL_INK_LUMINANCE / luminance;
  const [r, g, b] = lin.map((c) => {
    const l = c * f;
    return (l <= 0.0031308 ? l * 12.92 : 1.055 * Math.pow(l, 1 / 2.4) - 0.055) * 255;
  });
  return rgbToHex(r, g, b);
}

function isHex(c: string) {
  return /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(c.trim());
}

/** The ladder ink at a given alpha; non-hex tokens fall back to the default ink. */
function withAlpha(c: string, a: number) {
  const hex = isHex(c) ? c.trim() : FALLBACK_LABEL_STYLE.accent;
  const full = hex.length === 4 ? `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}` : hex;
  const n = parseInt(full.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${Math.max(0, Math.min(1, a)).toFixed(3)})`;
}

function withTracking(ctx: LabelCtx, px: number, draw: () => void) {
  const c = ctx as LabelCtx & { letterSpacing?: string };
  if (typeof c.letterSpacing !== "string") {
    draw();
    return;
  }
  const prev = c.letterSpacing;
  c.letterSpacing = `${px}px`;
  draw();
  c.letterSpacing = prev;
}

function clamp01(v: number) {
  return Math.max(0, Math.min(1, v));
}

/**
 * Point each leader line at where its glow is drawn now. Label columns stay
 * where `placeLabels` put them (laid out from the saved base positions, so
 * they don't wander with the animation); only the line's last point follows
 * the rendered centers of the label's shown parts.
 */
export function retargetLeaders(layout: PlacedLabel[], rendered: ReadonlyMap<string, { x: number; y: number }>, w: number, h: number): PlacedLabel[] {
  return layout.map((l) => {
    let sx = 0;
    let sy = 0;
    let n = 0;
    for (const id of l.partIds) {
      const r = rendered.get(id);
      if (!r) continue;
      sx += r.x;
      sy += r.y;
      n++;
    }
    if (n === 0 || l.line.length === 0) return l;
    const dx = (sx / n - l.x) * w;
    const dy = (sy / n - l.y) * h;
    const line = l.line.slice();
    const last = line[line.length - 1];
    line[line.length - 1] = [last[0] + dx, last[1] + dy];
    return { ...l, line };
  });
}

/**
 * Legend lines for color rules and transforms that change what color or
 * brightness means (ADR 0030), drawn under the legend in a glass panel.
 * Returns the panel's box (zero-size when there are no lines).
 */
export function drawLegendNotes(ctx: LegendCtx, x: number, y: number, lines: string[], style: LabelStyle = FALLBACK_LABEL_STYLE, draw = true): LegendBox {
  if (lines.length === 0) return { x, y, width: 0, height: 0 };
  const size = 12;
  const row = 17;
  const padX = 10;
  const padY = 7;
  ctx.save();
  ctx.font = `500 ${size}px ${style.sans}`;
  const width = Math.min(360, Math.max(...lines.map((l) => ctx.measureText(l).width))) + padX * 2;
  const height = padY * 2 + row * lines.length;
  if (draw) {
    glassPanel(ctx, x, y, width, height, 10);
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = style.text;
    lines.forEach((l, i) => ctx.fillText(l, x + padX, y + padY + row * i + row / 2, width - padX * 2));
  }
  ctx.restore();
  return { x, y, width, height };
}

function keyEntries(options: DrawLegendOptions): { name: string; color: string }[] {
  return options.key ?? options.sectionsPresent.map((s) => ({ name: s, color: options.sectionColors[s] }));
}

const hex2 = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, "0");

/**
 * A label's color: its glow's color this frame. A label for several parts
 * shows the average of their glows (in linear light) when they share a base
 * color, and a neutral when they don't (never a color that's wrong for some).
 */
export function labelColor(infoMap: InfoMap, display: DisplaySettings, ids: readonly string[], live?: ReadonlyMap<string, readonly number[]>): string {
  const base = ids.length === 1 ? partColor(infoMap, display, ids[0]) : membersColor(infoMap, display, ids);
  if (!live || (ids.length > 1 && base === MIXED_COLOR)) return base;
  const got = ids.map((id) => live.get(id)).filter((c): c is readonly number[] => Boolean(c));
  if (got.length === 0) return base;
  const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const enc = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
  const mean = [0, 1, 2].map((k) => enc(got.reduce((a, c) => a + lin(c[k]), 0) / got.length));
  return `#${mean.map(hex2).join("")}`;
}
