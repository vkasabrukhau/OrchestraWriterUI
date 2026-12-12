/**
 * The display's color groups, movement and transforms (ADR 0030), resolved
 * once per display change, and evaluated per part per frame by `compose.ts`.
 *
 * Order per part, per frame:
 * 1. its color group's rule (with its own color override as the base hue);
 * 2. the whole-piece movement (shake, togetherness, pull);
 * 3. the Timeline's layers (ADR 0033), bottom to top, each on top of the
 *    result below it; inside a layer its transforms, which don't overlap, in
 *    time order. A layer that is off or at 0 % is skipped. A transform
 *    touches the parts in its mask (its targets, or everyone else when
 *    inverted) and is weighted by e = envelope (fades in score seconds) ×
 *    its layer's opacity:
 *    - replace: what the clip sets is mixed in by e (color, level, size,
 *      shake, togetherness; a pull moves toward the clip's own target seat);
 *    - add: offsets on top (hue degrees, chroma and brightness change, size
 *      and shake multiply, a pull applies after the ones below).
 * Reduced motion makes envelopes steps (fades become instant switches).
 *
 * Pulls keep the position an affine map of the seat, pos = a·seat + b, so a
 * drag can put the seat where the pointer wants the glow (`seatFor`). The
 * map is where full drift takes a part; compose mixes it in by how strongly
 * the part sounds (ADR 0033).
 */
import type { InfoMap } from "@/shared/info-map";
import type { DisplaySettings } from "@/shared/project-file";
import type { Section } from "@/shared/sections";
import { DEFAULT_MOVEMENT, PULL_MAX, brightnessIsDefault, layerActive, layerStack, type By, type ColorRule, type Movement, type Pull, type Target, type Transform } from "@/shared/display";
import { groupsOf } from "../scene";
import { dynamicLevel, hexToLch, lchToRgb, mixLch, ruleColorIsFlat, ruleColorIsStatic, ruleLch, ruleLevel, shiftLch, LEVEL_PP, type Drivers, type Lch } from "./color-rule";
import type { Vec3 } from "./frame";

export interface PartRules {
  groupId: string;
  rule: ColorRule;
  /** base color in OKLCH (the part's override, else the group's base) */
  base: Lch;
  /** place among its group's parts, 0–1 (hidden members count, so hiding never recolors the rest) */
  instrumentT: number;
  /** the rule's color when it doesn't move over time (sRGB 0–1), else null */
  staticColor: Vec3 | null;
}

export interface PreparedTransform {
  t: Transform;
  /** per part index: does it apply */
  mask: boolean[];
  /** its layer's opacity */
  opacity: number;
}

export interface DisplayRules {
  parts: PartRules[];
  movement: Movement;
  /** per part index: does the whole-piece pull apply */
  pullMask: boolean[];
  transforms: PreparedTransform[];
  /** nothing beyond flat colors, the written dynamic and the library's motion: the renderer's untouched path */
  plain: boolean;
}

function targetMask(infoMap: InfoMap, display: DisplaySettings, groupOf: Record<string, string>, target: Target | undefined): boolean[] {
  const ids = infoMap.instruments;
  if (!target || target.kind === "all") return ids.map(() => true);
  if (target.kind === "parts") {
    const set = new Set(target.ids);
    return ids.map((i) => set.has(i.id));
  }
  if (target.kind === "groups") {
    const set = new Set(target.ids);
    return ids.map((i) => set.has(groupOf[i.id]));
  }
  const set = new Set<Section>(target.ids);
  return ids.map((i) => set.has(display.sections[i.id] ?? i.section));
}

/** Which parts a layer touches: its targets, or everyone else when inverted. */
export function layerMask(infoMap: InfoMap, display: DisplaySettings, groupOf: Record<string, string>, t: Pick<Transform, "targets" | "invert">): boolean[] {
  const mask = targetMask(infoMap, display, groupOf, t.targets);
  return t.invert ? mask.map((m) => !m) : mask;
}

export function displayRules(infoMap: InfoMap, display: DisplaySettings): DisplayRules {
  const { groups, groupOf } = groupsOf(infoMap, display);
  const byId = new Map(groups.map((g) => [g.id, g]));
  const members = new Map<string, string[]>();
  for (const inst of infoMap.instruments) {
    const g = groupOf[inst.id];
    if (!members.has(g)) members.set(g, []);
    members.get(g)!.push(inst.id);
  }
  let plain = true;
  const parts = infoMap.instruments.map((inst): PartRules => {
    const gid = groupOf[inst.id];
    const rule = byId.get(gid)!.rule;
    const list = members.get(gid)!;
    const rank = list.indexOf(inst.id);
    const instrumentT = list.length > 1 ? rank / (list.length - 1) : 0.5;
    const base = hexToLch(display.colors[inst.id] ?? rule.hue.base);
    const flat = ruleColorIsFlat(rule);
    if (!flat || ruleLevel(rule, { pitch: 0, instrument: 0, dynamic: 0 }) !== null) plain = false;
    const staticColor = ruleColorIsStatic(rule) ? lchToRgb(ruleLch(rule, base, { pitch: 0.5, instrument: instrumentT, dynamic: 0.5 })) : null;
    return { groupId: gid, rule, base, instrumentT, staticColor: flat ? null : staticColor };
  });
  const movement = { ...DEFAULT_MOVEMENT, ...(display.movement ?? {}) };
  if (movement.shake !== 1 || movement.together !== 1 || (movement.pull && movement.pull.strength > 0)) plain = false;
  // the stack, bottom layer first; layers that are off or at 0 % don't exist for the renderer
  const transforms = layerStack(display)
    .filter(({ layer }) => layerActive(layer))
    .flatMap(({ layer, transforms: ts }) => ts.map((t) => ({ t, mask: layerMask(infoMap, display, groupOf, t), opacity: layer.opacity ?? 1 })));
  if (transforms.length) plain = false;
  return { parts, movement, pullMask: targetMask(infoMap, display, groupOf, movement.pullTargets), transforms, plain };
}

/** A clip's weight at score time ts: 0 outside, ramps over its fades. Steps under reduced motion. */
export function envelope(t: Transform, ts: number, reduced: boolean): number {
  if (ts < t.start || ts >= t.end) return 0;
  if (reduced) return 1;
  const up = t.fadeIn > 0 ? Math.min(1, (ts - t.start) / t.fadeIn) : 1;
  const down = t.fadeOut > 0 ? Math.min(1, (t.end - ts) / t.fadeOut) : 1;
  return Math.max(0, Math.min(up, down));
}

/** What one part looks like at this moment, beyond the track's own values. */
export interface PartLook {
  /** sRGB 0–1, or null for the layer's flat color */
  color: Vec3 | null;
  /** brightness level (0.21–1), or null for the untouched written dynamic */
  level: number | null;
  size: number;
  shake: number;
  together: number;
  /** pos = a·seat + b (design px) */
  a: number;
  bx: number;
  by: number;
}

const applyPull = (look: PartLook, pull: Pull, px: number, py: number, k: number) => {
  // pos' = pos + k·(P − pos) = (1 − k)·pos + k·P
  look.a *= 1 - k;
  look.bx = look.bx * (1 - k) + k * px;
  look.by = look.by * (1 - k) + k * py;
};

/**
 * One part's look at score time ts. `dyn` is the track's smoothed dynamic
 * (library scale), `pitchT` the pitch driver; the stage size converts pull
 * points to design px.
 */
export function partLook(rules: DisplayRules, p: number, ts: number, drivers: Drivers, dyn: number, reduced: boolean, w: number, h: number): PartLook {
  const pr = rules.parts[p];
  const look: PartLook = { color: pr.staticColor, level: ruleLevel(pr.rule, drivers), size: 1, shake: rules.movement.shake, together: rules.movement.together, a: 1, bx: 0, by: 0 };
  let lch: Lch | null = null;
  const current = (): Lch => (lch ??= ruleLch(pr.rule, pr.base, drivers));
  const moving = !ruleColorIsStatic(pr.rule);
  if (moving) look.color = lchToRgb(current());
  const pull = rules.movement.pull;
  if (pull && pull.strength > 0 && rules.pullMask[p]) applyPull(look, pull, pull.x * w, pull.y * h, PULL_MAX * pull.strength);

  let colorTouched = false;
  for (const { t, mask, opacity } of rules.transforms) {
    if (ts < t.start || ts >= t.end || !mask[p]) continue;
    const e = envelope(t, ts, reduced) * opacity;
    if (e <= 0) continue;
    if (t.combine === "replace") {
      if (t.rule && (t.rule.hue || t.rule.saturation)) {
        const rule: ColorRule = { ...pr.rule, ...t.rule };
        const base = t.rule.hue ? hexToLch(t.rule.hue.base) : pr.base;
        lch = mixLch(current(), ruleLch(rule, base, drivers), e);
        colorTouched = true;
      }
      // a brightness row left at the default (the written dynamic) over a dynamic below changes nothing
      if (t.rule?.brightness && !(brightnessIsDefault(t.rule.brightness) && look.level === null)) {
        const below = look.level ?? dynamicLevel(dyn);
        const mine = ruleLevel({ ...pr.rule, brightness: t.rule.brightness }, drivers) ?? dynamicLevel(dyn);
        look.level = below + (mine - below) * e;
      }
      if (t.size !== undefined) look.size += (t.size - look.size) * e;
      if (t.movement?.shake !== undefined) look.shake += (t.movement.shake - look.shake) * e;
      if (t.movement?.together !== undefined) look.together += (t.movement.together - look.together) * e;
      if (t.movement?.pull) {
        // toward the clip's own target seat: seat + k·(P − seat), mixed in by e
        const k = PULL_MAX * t.movement.pull.strength;
        const ta = 1 - k;
        const tbx = k * t.movement.pull.x * w;
        const tby = k * t.movement.pull.y * h;
        look.a += (ta - look.a) * e;
        look.bx += (tbx - look.bx) * e;
        look.by += (tby - look.by) * e;
      }
    } else {
      if (t.shift) {
        if (t.shift.hue !== 0 || t.shift.saturation !== 0) {
          lch = shiftLch(current(), t.shift, e);
          colorTouched = true;
        }
        if (t.shift.brightness !== 0) {
          const below = look.level ?? dynamicLevel(dyn);
          look.level = Math.min(1, Math.max(LEVEL_PP, below + (1 - LEVEL_PP) * t.shift.brightness * e));
        }
      }
      if (t.size !== undefined) look.size *= 1 + (t.size - 1) * e;
      if (t.movement?.shake !== undefined) look.shake *= 1 + (t.movement.shake - 1) * e;
      if (t.movement?.together !== undefined) look.together *= 1 + (t.movement.together - 1) * e;
      if (t.movement?.pull && t.movement.pull.strength > 0) applyPull(look, t.movement.pull, t.movement.pull.x * w, t.movement.pull.y * h, PULL_MAX * t.movement.pull.strength * e);
    }
  }
  if (colorTouched) look.color = lchToRgb(lch!);
  return look;
}

/** Where to put a seat so the pulled glow lands at `pos` (both in the same units as b). */
export function seatFor(pos: { x: number; y: number }, a: number, bx: number, by: number): { x: number; y: number } {
  const k = Math.max(1e-3, a);
  return { x: (pos.x - bx) / k, y: (pos.y - by) / k };
}

const ENDS: Record<By, string> = { none: "", pitch: "low → high", instrument: "across its parts", dynamic: "pp → fff" };

function ruleNote(rule: Partial<ColorRule>, transform = false): string[] {
  const out: string[] = [];
  // a transform that sets one color, or a fixed saturation, still changes what color means for its passage
  if (transform && rule.hue && (rule.hue.by === "none" || rule.hue.spread === 0)) out.push("color changed");
  if (transform && rule.saturation && rule.saturation.by === "none" && rule.saturation.base !== 1) out.push(rule.saturation.base < 1 ? "paler" : "more saturated");
  // with set ends, spread is half the range's hue width (ADR 0034)
  if (rule.hue && rule.hue.by !== "none" && rule.hue.spread > 0) out.push(`color follows ${rule.hue.by === "instrument" ? "part" : rule.hue.by} (${ENDS[rule.hue.by]})`);
  if (rule.saturation && rule.saturation.by !== "none") out.push(`saturation follows ${rule.saturation.by === "instrument" ? "part" : rule.saturation.by}`);
  if (rule.brightness && !brightnessIsDefault(rule.brightness)) {
    out.push(rule.brightness.by === "none" ? "brightness fixed, not the dynamic" : rule.brightness.by === "dynamic" ? "brightness: a narrower dynamic range" : `brightness follows ${rule.brightness.by === "instrument" ? "part" : rule.brightness.by} (${ENDS[rule.brightness.by]}), not the dynamic`);
  }
  return out;
}

/**
 * What the legend must add to "color = group, brightness = written dynamic"
 * (ui.md: every color encoding has a visible legend). Group lines always (for
 * groups with a shown part); transform lines while the clip is on at score
 * time ts, or every clip with `all` (for a stable layout box).
 */
export function legendNotes(infoMap: InfoMap, display: DisplaySettings, ts: number, all = false): string[] {
  const { groups, groupOf } = groupsOf(infoMap, display);
  const visible = new Set(display.visibleParts);
  const lines: string[] = [];
  for (const g of groups) {
    if (!infoMap.instruments.some((i) => groupOf[i.id] === g.id && visible.has(i.id))) continue;
    const bits = ruleNote(g.rule);
    // a group someone made isn't a section, so the key alone can't say who is in it
    if (!g.section) {
      const names = infoMap.instruments.filter((i) => groupOf[i.id] === g.id && visible.has(i.id)).map((i) => i.shortName || i.name);
      bits.unshift(names.length > 3 ? `${names.slice(0, 3).join(", ")} +${names.length - 3}` : names.join(", "));
    }
    if (bits.length) lines.push(`${g.name}: ${bits.join("; ")}`);
  }
  for (const t of layerStack(display).flatMap(({ layer, transforms: ts }) => (layerActive(layer) ? ts : []))) {
    if (!all && (ts < t.start || ts >= t.end)) continue;
    const bits = t.combine === "replace" ? ruleNote(t.rule ?? {}, true) : [];
    if (t.combine === "add" && t.shift) {
      if (t.shift.hue) bits.push(`color turned ${t.shift.hue > 0 ? "+" : ""}${Math.round(t.shift.hue)}°`);
      if (t.shift.saturation) bits.push(t.shift.saturation < 0 ? "paler" : "more saturated");
      if (t.shift.brightness) bits.push(`brightness ${t.shift.brightness > 0 ? "+" : ""}${Math.round(t.shift.brightness * 100)}%, not the dynamic`);
    }
    if (bits.length) lines.push(`${t.name}: ${bits.join("; ")}`);
  }
  return lines;
}
