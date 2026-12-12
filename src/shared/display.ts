/**
 * Color groups, movement and transforms in the display settings (ADR 0030),
 * and the one strict reader of `DisplaySettings` shared by the server, the
 * mock API and `.ovproj` import.
 *
 * Everything here is optional on `DisplaySettings`: a display without these
 * fields gets one color group per section (the section's color, a flat rule),
 * no movement change and no transforms, so it looks exactly as before.
 */
import type { DisplaySettings, StageText } from "./project-file";
import { DEFAULT_SECTION_COLORS, SECTIONS, type Section } from "./sections";
import { ARRANGEMENT_PRESET_IDS } from "./arrangement";
import { MotifEffectsShapeError, parseMotifEffects } from "./motif-effects";
import { EffectClipsShapeError, parseEffectClips, parseHiddenEffects, parseMotifMode } from "./effect-clips";

/** What a color channel follows. */
export type By = "none" | "pitch" | "instrument" | "dynamic";
export const BY_VALUES: readonly By[] = ["none", "pitch", "instrument", "dynamic"];

export interface HueRow {
  /** the group's base color (hex); its hue is the center of the spread */
  base: string;
  by: By;
  /** ± degrees around the base hue, 0–180 (with `low`/`high`: half the hue distance, kept for checks) */
  spread: number;
  /**
   * the range's two ends (ADR 0034): when both are set and `by` isn't none,
   * the color goes from `low` to `high` in OKLCH (lightness, chroma and hue),
   * by the shorter way round the hue circle unless `long`
   */
  low?: string;
  high?: string;
  long?: boolean;
}
export interface SaturationRow {
  /** multiplier of the base color's chroma when `by` is none (1 = as picked), 0–1.5 */
  base: number;
  by: By;
  from: number;
  to: number;
}
export interface BrightnessRow {
  /** "dynamic" with from 0 → to 1 is the product's rule: brightness = written dynamic, pp → fff */
  by: By;
  /** 0 (as bright as pp) – 1 (as bright as fff); from ≤ to */
  from: number;
  to: number;
}
export interface ColorRule {
  hue: HueRow;
  saturation: SaturationRow;
  brightness: BrightnessRow;
}

export interface ColorGroup {
  id: string;
  name: string;
  /** the section this group was made for (its parts return here when another group is deleted) */
  section?: Section;
  rule: ColorRule;
}

export interface Pull {
  /** the point, normalized stage coordinates 0–1 */
  x: number;
  y: number;
  /** 0–1; at 1 a part travels PULL_MAX of the way to the point */
  strength: number;
}

export type Target =
  | { kind: "all" }
  | { kind: "sections"; ids: Section[] }
  | { kind: "groups"; ids: string[] }
  | { kind: "parts"; ids: string[] };

export interface Movement {
  /** multiplier on the library's motion (sway, lift), 0–2; 1 = as drawn by the library */
  shake: number;
  /** multiplier on the harmony links' drift, 0–2 */
  together: number;
  pull: Pull | null;
  /** who the whole-piece pull moves; missing = all parts */
  pullTargets?: Target;
}

/** "Add to" offsets: applied on top of whatever the parts have below the clip. */
export interface ColorShift {
  /** degrees, −180–180 */
  hue: number;
  /** chroma multiplier change, −1–1 */
  saturation: number;
  /** brightness change in the 0–1 brightness scale, −1–1 */
  brightness: number;
}

export interface Transform {
  id: string;
  name: string;
  /** score seconds */
  start: number;
  end: number;
  fadeIn: number;
  fadeOut: number;
  /** add: on top of what's below; replace: what it changes replaces what's below */
  combine: "add" | "replace";
  targets: Target;
  /** replace: the rows it sets (missing rows pass through) */
  rule?: Partial<ColorRule>;
  /** add: offsets */
  shift?: ColorShift;
  movement?: Partial<Pick<Movement, "shake" | "together" | "pull">>;
  /** glow size multiplier, 0.3–3 */
  size?: number;
  /** the mask is everyone except `targets`; missing = false */
  invert?: boolean;
  /** the layer (track) it sits on (ADR 0033); missing or unknown → the bottom layer */
  layer?: string;
  /** text the user writes and places on the stage, shown while the transform is (ADR 0044) */
  label?: TransformLabel;
}

/**
 * A transform's on-screen label (ADR 0044): free text placed on the stage,
 * drawn on the stage and in the video while its transform is, fading with it.
 */
export interface TransformLabel {
  /** 1–200 characters; new lines break it */
  text: string;
  /** anchor, normalized to the stage: x is the left, center or right edge (by `align`), y the vertical center */
  x: number;
  y: number;
  /** px on a 1280-wide stage, scaled with it */
  size: number;
  font: "serif" | "sans";
  bold: boolean;
  italic: boolean;
  /** #rrggbb */
  color: string;
  align: "left" | "center" | "right";
  /** a dark rounded box behind the text */
  box: boolean;
}

export const LABEL_TEXT_MAX = 200;
export const LABEL_SIZE_RANGE = { min: 12, max: 96 } as const;
export const DEFAULT_TRANSFORM_LABEL: TransformLabel = { text: "", x: 0.5, y: 0.12, size: 28, font: "serif", bold: false, italic: false, color: "#f3ead8", align: "center", box: false };

/**
 * A Timeline layer (ADR 0033): a track of transforms that don't overlap.
 * Layers stack bottom to top above the whole piece; a higher one applies on
 * top of the ones below.
 */
export interface TransformLayer {
  id: string;
  name: string;
  /** off: its transforms are kept but skipped everywhere; missing = on */
  enabled?: boolean;
  /** how much of its transforms' change is mixed in, 0–1; missing = 1 */
  opacity?: number;
}

/** a layer that is on and mixes in something */
export const layerActive = (l: Pick<TransformLayer, "enabled" | "opacity">) => l.enabled !== false && (l.opacity ?? 1) > 0;

export const MAX_LAYERS = 16;
/** the layer that holds transforms saved before layers existed */
export const FIRST_LAYER: TransformLayer = { id: "layer-1", name: "Layer 1" };

/** The layers bottom to top, each with its transforms in time order. */
export function layerStack(display: { layers?: TransformLayer[]; transforms?: Transform[] }): Array<{ layer: TransformLayer; transforms: Transform[] }> {
  const transforms = display.transforms ?? [];
  const layers = display.layers?.length ? display.layers : transforms.length ? [FIRST_LAYER] : [];
  const known = new Set(layers.map((l) => l.id));
  const bottom = layers[0]?.id;
  const of = (t: Transform) => (t.layer && known.has(t.layer) ? t.layer : bottom);
  return layers.map((layer) => ({ layer, transforms: transforms.filter((t) => of(t) === layer.id).sort((a, b) => a.start - b.start) }));
}

/** The layer a transform is on (see `layerStack`). */
export function layerOf(display: { layers?: TransformLayer[] }, t: Pick<Transform, "layer">): string {
  const layers = display.layers?.length ? display.layers : [FIRST_LAYER];
  return t.layer && layers.some((l) => l.id === t.layer) ? t.layer : layers[0].id;
}

/** Is [start, end) free on a layer, apart from `except`? */
export function layerFree(display: { layers?: TransformLayer[]; transforms?: Transform[] }, layer: string, start: number, end: number, except?: string): boolean {
  return !(display.transforms ?? []).some((t) => t.id !== except && layerOf(display, t) === layer && t.start < end - 1e-6 && start < t.end - 1e-6);
}

export const MAX_GROUPS = 32;
export const MAX_TRANSFORMS = 64;
/** at full strength a part travels this share of the way to the point, so parts never pile up */
export const PULL_MAX = 0.6;
export const DEFAULT_MOVEMENT: Movement = { shake: 1, together: 1, pull: null };

export const sectionGroupId = (section: Section) => `sec-${section.toLowerCase()}`;

/** The product's default rule: one hue, saturation as picked, brightness = written dynamic. */
export function flatRule(color: string): ColorRule {
  return {
    hue: { base: color, by: "none", spread: 0 },
    saturation: { base: 1, by: "none", from: 1, to: 1 },
    brightness: { by: "dynamic", from: 0, to: 1 },
  };
}

/** True when the rule draws brightness exactly as the written dynamic (the renderer's untouched path). */
export function brightnessIsDefault(row: BrightnessRow): boolean {
  return row.by === "dynamic" && row.from === 0 && row.to === 1;
}

export interface ResolvedGroups {
  groups: ColorGroup[];
  /** part id → group id, for every part */
  groupOf: Record<string, string>;
}

interface PartLike {
  id: string;
  section: Section;
}

/**
 * The groups in effect. Without saved groups: one per section that has parts,
 * with the section's color. With saved groups: those, plus a recreated
 * section group for any part whose group is missing.
 */
export function resolveGroups(parts: readonly PartLike[], display: Pick<DisplaySettings, "groups" | "groupOf" | "sections" | "sectionColors">): ResolvedGroups {
  const sectionOf = (p: PartLike) => display.sections?.[p.id] ?? p.section;
  const color = (s: Section) => display.sectionColors?.[s] ?? DEFAULT_SECTION_COLORS[s];
  const groups: ColorGroup[] = display.groups ? display.groups.map((g) => g) : [];
  const byId = new Map(groups.map((g) => [g.id, g]));
  const groupOf: Record<string, string> = {};
  const sectionGroup = (s: Section): string => {
    const own = groups.find((g) => g.section === s && g.id === sectionGroupId(s)) ?? groups.find((g) => g.section === s);
    if (own) return own.id;
    const g: ColorGroup = { id: sectionGroupId(s), name: s, section: s, rule: flatRule(color(s)) };
    groups.push(g);
    byId.set(g.id, g);
    return g.id;
  };
  if (!display.groups) {
    // the section order, so the panel lists them like the seating
    for (const s of SECTIONS) if (parts.some((p) => sectionOf(p) === s)) sectionGroup(s);
  }
  for (const p of parts) {
    const saved = display.groupOf?.[p.id];
    groupOf[p.id] = saved && byId.has(saved) ? saved : sectionGroup(sectionOf(p));
  }
  return { groups, groupOf };
}

// ---------------------------------------------------------------------------
// reading

export class DisplayShapeError extends Error {}

const HEX = /^#[0-9a-f]{6}$/i;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function fail(msg: string): never {
  throw new DisplayShapeError(msg);
}
function num(v: unknown, name: string, min: number, max: number): number {
  if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) fail(`${name} must be a number from ${min} to ${max}`);
  return v;
}
function str(v: unknown, name: string, max = 80): string {
  if (typeof v !== "string" || v.length === 0 || v.length > max) fail(`${name} must be text of 1–${max} characters`);
  return v;
}
function hex(v: unknown, name: string): string {
  if (typeof v !== "string" || !HEX.test(v)) fail(`${name} must be a hex color like #e2b04c`);
  return v;
}
function by(v: unknown, name: string): By {
  if (!BY_VALUES.includes(v as By)) fail(`${name} must be one of ${BY_VALUES.join(", ")}`);
  return v as By;
}
function ids(v: unknown, name: string): string[] {
  if (!Array.isArray(v) || v.length > 256 || !v.every((x) => typeof x === "string" && x.length > 0 && x.length <= 120)) fail(`${name} must be a list of ids`);
  return [...(v as string[])];
}

function readHue(v: unknown, name: string): HueRow {
  if (!isObj(v)) fail(`${name} must be an object`);
  const out: HueRow = { base: hex(v.base, `${name}.base`), by: by(v.by, `${name}.by`), spread: num(v.spread, `${name}.spread`, 0, 180) };
  if (v.low !== undefined || v.high !== undefined) {
    out.low = hex(v.low, `${name}.low`);
    out.high = hex(v.high, `${name}.high`);
    if (v.long !== undefined) {
      if (typeof v.long !== "boolean") fail(`${name}.long must be true or false`);
      if (v.long) out.long = true;
    }
  }
  return out;
}
function readSaturation(v: unknown, name: string): SaturationRow {
  if (!isObj(v)) fail(`${name} must be an object`);
  return { base: num(v.base, `${name}.base`, 0, 1.5), by: by(v.by, `${name}.by`), from: num(v.from, `${name}.from`, 0, 1.5), to: num(v.to, `${name}.to`, 0, 1.5) };
}
function readBrightness(v: unknown, name: string): BrightnessRow {
  if (!isObj(v)) fail(`${name} must be an object`);
  const from = num(v.from, `${name}.from`, 0, 1);
  const to = num(v.to, `${name}.to`, 0, 1);
  if (from > to) fail(`${name}: from must not be above to`);
  return { by: by(v.by, `${name}.by`), from, to };
}
function readRule(v: unknown, name: string): ColorRule {
  if (!isObj(v)) fail(`${name} must be an object`);
  return { hue: readHue(v.hue, `${name}.hue`), saturation: readSaturation(v.saturation, `${name}.saturation`), brightness: readBrightness(v.brightness, `${name}.brightness`) };
}
function readPull(v: unknown, name: string): Pull | null {
  if (v === null) return null;
  if (!isObj(v)) fail(`${name} must be an object or null`);
  return { x: num(v.x, `${name}.x`, 0, 1), y: num(v.y, `${name}.y`, 0, 1), strength: num(v.strength, `${name}.strength`, 0, 1) };
}
function readTarget(v: unknown, name: string): Target {
  if (!isObj(v)) fail(`${name} must be an object`);
  switch (v.kind) {
    case "all":
      return { kind: "all" };
    case "sections": {
      const list = ids(v.ids, `${name}.ids`);
      if (!list.every((s) => (SECTIONS as readonly string[]).includes(s))) fail(`${name}.ids must be section names`);
      return { kind: "sections", ids: list as Section[] };
    }
    case "groups":
      return { kind: "groups", ids: ids(v.ids, `${name}.ids`) };
    case "parts":
      return { kind: "parts", ids: ids(v.ids, `${name}.ids`) };
    default:
      fail(`${name}.kind must be all, sections, groups or parts`);
  }
}
function readMovement(v: unknown, name: string): Movement {
  if (!isObj(v)) fail(`${name} must be an object`);
  return {
    shake: num(v.shake, `${name}.shake`, 0, 2),
    together: num(v.together, `${name}.together`, 0, 2),
    pull: readPull(v.pull ?? null, `${name}.pull`),
    ...(v.pullTargets !== undefined ? { pullTargets: readTarget(v.pullTargets, `${name}.pullTargets`) } : {}),
  };
}
function readTransform(v: unknown, name: string): Transform {
  if (!isObj(v)) fail(`${name} must be an object`);
  const start = num(v.start, `${name}.start`, 0, 86_400);
  const end = num(v.end, `${name}.end`, 0, 86_400);
  if (end <= start) fail(`${name}: end must be after start`);
  if (v.combine !== "add" && v.combine !== "replace") fail(`${name}.combine must be add or replace`);
  const out: Transform = {
    id: str(v.id, `${name}.id`, 120),
    name: str(v.name, `${name}.name`),
    start,
    end,
    fadeIn: num(v.fadeIn, `${name}.fadeIn`, 0, 600),
    fadeOut: num(v.fadeOut, `${name}.fadeOut`, 0, 600),
    combine: v.combine,
    targets: readTarget(v.targets, `${name}.targets`),
  };
  if (v.rule !== undefined) {
    if (!isObj(v.rule)) fail(`${name}.rule must be an object`);
    const r = v.rule;
    out.rule = {
      ...(r.hue !== undefined ? { hue: readHue(r.hue, `${name}.rule.hue`) } : {}),
      ...(r.saturation !== undefined ? { saturation: readSaturation(r.saturation, `${name}.rule.saturation`) } : {}),
      ...(r.brightness !== undefined ? { brightness: readBrightness(r.brightness, `${name}.rule.brightness`) } : {}),
    };
  }
  if (v.shift !== undefined) {
    if (!isObj(v.shift)) fail(`${name}.shift must be an object`);
    out.shift = { hue: num(v.shift.hue, `${name}.shift.hue`, -180, 180), saturation: num(v.shift.saturation, `${name}.shift.saturation`, -1, 1), brightness: num(v.shift.brightness, `${name}.shift.brightness`, -1, 1) };
  }
  if (v.movement !== undefined) {
    if (!isObj(v.movement)) fail(`${name}.movement must be an object`);
    const m = v.movement;
    out.movement = {
      ...(m.shake !== undefined ? { shake: num(m.shake, `${name}.movement.shake`, 0, 2) } : {}),
      ...(m.together !== undefined ? { together: num(m.together, `${name}.movement.together`, 0, 2) } : {}),
      ...(m.pull !== undefined ? { pull: readPull(m.pull, `${name}.movement.pull`) } : {}),
    };
  }
  if (v.size !== undefined) out.size = num(v.size, `${name}.size`, 0.3, 3);
  if (v.layer !== undefined) out.layer = str(v.layer, `${name}.layer`, 120);
  // (a draft's per-transform enabled / opacity from before layers are dropped: they live on the layer now)
  if (v.invert !== undefined) {
    if (typeof v.invert !== "boolean") fail(`${name}.invert must be true or false`);
    if (v.invert) out.invert = true;
  }
  if (v.label !== undefined) out.label = readLabel(v.label, `${name}.label`);
  return out;
}

function readLabel(v: unknown, name: string): TransformLabel {
  if (!isObj(v)) fail(`${name} must be an object`);
  const bool = (x: unknown, field: string) => {
    if (typeof x !== "boolean") fail(`${name}.${field} must be true or false`);
    return x;
  };
  const oneOf = <T extends string>(x: unknown, options: readonly T[], field: string): T => {
    if (typeof x !== "string" || !(options as readonly string[]).includes(x)) fail(`${name}.${field} must be one of ${options.join(", ")}`);
    return x as T;
  };
  return {
    text: str(v.text, `${name}.text`, LABEL_TEXT_MAX),
    x: num(v.x, `${name}.x`, 0, 1),
    y: num(v.y, `${name}.y`, 0, 1),
    size: num(v.size, `${name}.size`, LABEL_SIZE_RANGE.min, LABEL_SIZE_RANGE.max),
    font: oneOf(v.font, ["serif", "sans"] as const, "font"),
    bold: bool(v.bold, "bold"),
    italic: bool(v.italic, "italic"),
    color: hex(v.color, `${name}.color`),
    align: oneOf(v.align, ["left", "center", "right"] as const, "align"),
    box: bool(v.box, "box"),
  };
}

/** The ADR 0030 fields, strictly; unknown keys are dropped. */
function readLayer(v: unknown, name: string): TransformLayer {
  if (!isObj(v)) fail(`${name} must be an object`);
  const out: TransformLayer = { id: str(v.id, `${name}.id`, 120), name: str(v.name, `${name}.name`) };
  // written only when they differ from the default
  if (v.enabled !== undefined) {
    if (typeof v.enabled !== "boolean") fail(`${name}.enabled must be true or false`);
    if (!v.enabled) out.enabled = false;
  }
  if (v.opacity !== undefined) {
    const o = num(v.opacity, `${name}.opacity`, 0, 1);
    if (o !== 1) out.opacity = o;
  }
  return out;
}

export function readDisplayExtras(body: Record<string, unknown>): Pick<DisplaySettings, "groups" | "groupOf" | "movement" | "transforms" | "layers"> {
  const out: Pick<DisplaySettings, "groups" | "groupOf" | "movement" | "transforms" | "layers"> = {};
  if (body.layers !== undefined) {
    if (!Array.isArray(body.layers) || body.layers.length > MAX_LAYERS) fail(`layers must be a list of at most ${MAX_LAYERS}`);
    out.layers = body.layers.map((l, i) => readLayer(l, `layers[${i}]`));
    const ids = new Set<string>();
    out.layers.forEach((l, i) => {
      if (ids.has(l.id)) fail(`layers[${i}].id is repeated`);
      ids.add(l.id);
    });
  }
  if (body.groups !== undefined) {
    if (!Array.isArray(body.groups) || body.groups.length > MAX_GROUPS) fail(`groups must be a list of at most ${MAX_GROUPS}`);
    const seen = new Set<string>();
    out.groups = body.groups.map((g, i) => {
      if (!isObj(g)) fail(`groups[${i}] must be an object`);
      const id = str(g.id, `groups[${i}].id`, 120);
      if (seen.has(id)) fail(`groups[${i}].id is repeated`);
      seen.add(id);
      const section = g.section;
      if (section !== undefined && !(SECTIONS as readonly unknown[]).includes(section)) fail(`groups[${i}].section must be a section name`);
      return { id, name: str(g.name, `groups[${i}].name`), ...(section !== undefined ? { section: section as Section } : {}), rule: readRule(g.rule, `groups[${i}].rule`) };
    });
  }
  if (body.groupOf !== undefined) {
    if (!isObj(body.groupOf) || Object.keys(body.groupOf).length > 256) fail("groupOf must be an object of at most 256 parts");
    out.groupOf = {};
    for (const [k, v] of Object.entries(body.groupOf)) out.groupOf[k] = str(v, `groupOf.${k}`, 120);
  }
  if (body.movement !== undefined) out.movement = readMovement(body.movement, "movement");
  if (body.transforms !== undefined) {
    if (!Array.isArray(body.transforms) || body.transforms.length > MAX_TRANSFORMS) fail(`transforms must be a list of at most ${MAX_TRANSFORMS}`);
    out.transforms = body.transforms.map((t, i) => readTransform(t, `transforms[${i}]`));
    const ids = new Set<string>();
    out.transforms.forEach((t, i) => {
      if (ids.has(t.id)) fail(`transforms[${i}].id is repeated`);
      ids.add(t.id);
    });
  }
  return out;
}

/** Strict reader of a whole `DisplaySettings` (the server and the mock API); unknown keys are dropped. */
export function parseDisplay(body: unknown): DisplaySettings {
  if (!isObj(body)) fail("display must be an object");
  if (!Array.isArray(body.visibleParts) || !body.visibleParts.every((p) => typeof p === "string")) fail("visibleParts must be an array of part ids");
  for (const field of ["positions", "colors", "sectionColors", "sections"] as const) {
    if (!isObj(body[field])) fail(`${field} must be an object`);
  }
  if (typeof body.showLabels !== "boolean") fail("showLabels must be true or false");
  if (typeof body.reducedMotion !== "boolean") fail("reducedMotion must be true or false");
  if (body.labelMode !== "sections" && body.labelMode !== "parts") fail("labelMode must be sections or parts");
  const glowScale = num(body.glowScale, "glowScale", 0.6, 1.4);
  const sections = body.sections as Record<string, unknown>;
  for (const s of Object.values(sections)) if (!(SECTIONS as readonly unknown[]).includes(s)) fail("sections[*] must be a section name");
  // colors go into inline styles and canvas fills: hex only
  for (const field of ["colors", "sectionColors"] as const) {
    for (const [key, value] of Object.entries(body[field] as Record<string, unknown>)) hex(value, `${field}.${key}`);
  }
  const positions = body.positions as Record<string, unknown>;
  for (const [key, value] of Object.entries(positions)) {
    if (!isObj(value)) fail(`positions.${key} must be an object`);
    num(value.x, `positions.${key}.x`, -1, 2);
    num(value.y, `positions.${key}.y`, -1, 2);
  }
  let layout: DisplaySettings["layout"];
  if (body.layout !== undefined) {
    if (!isObj(body.layout)) fail("layout must be an object");
    const l = body.layout;
    if (l.style !== "standard" && l.style !== "abstract") fail("layout.style must be standard or abstract");
    if (!(ARRANGEMENT_PRESET_IDS as readonly unknown[]).includes(l.preset)) fail("layout.preset is not a known arrangement");
    if (typeof l.confirmed !== "boolean") fail("layout.confirmed must be true or false");
    layout = { style: l.style, preset: l.preset as NonNullable<DisplaySettings["layout"]>["preset"], confirmed: l.confirmed };
  }
  return {
    visibleParts: [...(body.visibleParts as string[])],
    positions: positions as DisplaySettings["positions"],
    colors: body.colors as Record<string, string>,
    sectionColors: body.sectionColors as Record<Section, string>,
    sections: sections as Record<string, Section>,
    showLabels: body.showLabels,
    labelMode: body.labelMode,
    reducedMotion: body.reducedMotion,
    glowScale,
    ...(layout ? { layout } : {}),
    ...readDisplayExtras(body),
    ...readEffectExtras(body),
    ...(body.stageText !== undefined ? { stageText: readStageText(body.stageText) } : {}),
  };
}

const STAGE_TEXT_SWITCHES = ["colorKey", "notes", "effectsKey", "caption", "barNumber"] as const;
const STAGE_TEXT_WORDS = ["effectsKeyTitle", "captionTitle"] as const;
export const STAGE_TEXT_MAX = 120;

/** `display.stageText` (ADR 0045): switches and wording, each optional; unknown keys dropped. */
export function readStageText(v: unknown): StageText {
  if (!isObj(v)) fail("stageText must be an object");
  const out: StageText = {};
  for (const key of STAGE_TEXT_SWITCHES) {
    if (v[key] === undefined) continue;
    if (typeof v[key] !== "boolean") fail(`stageText.${key} must be true or false`);
    out[key] = v[key] as boolean;
  }
  for (const key of STAGE_TEXT_WORDS) {
    if (v[key] === undefined) continue;
    if (typeof v[key] !== "string" || (v[key] as string).length > STAGE_TEXT_MAX) fail(`stageText.${key} must be text of at most ${STAGE_TEXT_MAX} characters`);
    out[key] = v[key] as string;
  }
  return out;
}

/** Whether one piece of stage text shows (absent = shown). */
export function stageTextOn(display: { stageText?: StageText }, key: (typeof STAGE_TEXT_SWITCHES)[number]): boolean {
  return display.stageText?.[key] !== false;
}

/** Motif and effect-clip settings (ADR 0035, ADR 0036): each optional, each replaced by its checked copy. */
export function readEffectExtras(body: Record<string, unknown>): Pick<DisplaySettings, "showMotifs" | "hiddenEffects" | "motifEffects" | "motifMode" | "effectClips"> {
  const out: Pick<DisplaySettings, "showMotifs" | "hiddenEffects" | "motifEffects" | "motifMode" | "effectClips"> = {};
  try {
    if (body.showMotifs !== undefined) {
      if (typeof body.showMotifs !== "boolean") fail("showMotifs must be true or false");
      out.showMotifs = body.showMotifs as boolean;
    }
    if (body.hiddenEffects !== undefined) out.hiddenEffects = parseHiddenEffects(body.hiddenEffects);
    if (body.motifEffects !== undefined) out.motifEffects = parseMotifEffects(body.motifEffects);
    if (body.motifMode !== undefined) out.motifMode = parseMotifMode(body.motifMode);
    if (body.effectClips !== undefined) out.effectClips = parseEffectClips(body.effectClips);
  } catch (e) {
    if (e instanceof MotifEffectsShapeError || e instanceof EffectClipsShapeError) fail(e.message);
    throw e;
  }
  return out;
}

/** `.ovproj` import: keep the extras that read cleanly, drop the ones that don't (an old or hand-edited file still opens). */
export function sanitizeDisplayExtras<T extends Record<string, unknown>>(display: T): T {
  const out: Record<string, unknown> = { ...display };
  // transforms one by one: a bad layer is dropped, not every layer
  if (Array.isArray(out.transforms)) {
    const ids = new Set<string>();
    const kept = [];
    for (const t of out.transforms.slice(0, MAX_TRANSFORMS)) {
      try {
        const [read] = readDisplayExtras({ transforms: [t] }).transforms ?? [];
        if (read && !ids.has(read.id)) {
          ids.add(read.id);
          kept.push(read);
        }
      } catch {
        // dropped
      }
    }
    out.transforms = kept;
  } else if (out.transforms !== undefined) {
    delete out.transforms;
  }
  for (const key of ["groups", "groupOf", "movement", "layers"] as const) {
    if (out[key] === undefined) continue;
    try {
      Object.assign(out, readDisplayExtras({ [key]: out[key] }));
    } catch {
      delete out[key];
    }
  }
  if (out.stageText !== undefined) {
    try {
      out.stageText = readStageText(out.stageText);
    } catch {
      delete out.stageText;
    }
  }
  return out as T;
}
