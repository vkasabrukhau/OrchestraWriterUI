/**
 * Color rules (ADR 0030): a group's hue, saturation and brightness, each
 * following nothing, pitch, instrument or the written dynamic.
 *
 * Hue and saturation are worked in OKLCH (even perceptual steps) and returned
 * in the renderer's color encoding: sRGB components in 0–1, exactly what
 * `hexToRgb(hex) / 255` gives, so a flat rule draws the same color as before.
 *
 * Brightness is a level on the library's dynamic scale, 0.21 (pp) – 1 (fff).
 * `null` means "the written dynamic, untouched": the renderer then uses the
 * track's own opacity, volume and halo, bit for bit.
 */
import { hexToRgb } from "@/lib/utils/color";
import { brightnessIsDefault, type By, type ColorRule, type ColorShift, type HueRow } from "@/shared/display";
import type { Vec3 } from "./frame";

/** OKLCH: lightness 0–1, chroma ≥ 0, hue in degrees. */
export type Lch = [number, number, number];

/** 0–1 positions of a part for each driver. */
export interface Drivers {
  /** sounding pitch, low → high across the group's range */
  pitch: number;
  /** place among the group's parts in score order */
  instrument: number;
  /** written dynamic, pp → fff */
  dynamic: number;
}

export const LEVEL_PP = 0.21;

const srgbToLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const linearToSrgb = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

export function rgbToLch([r, g, b]: Vec3): Lch {
  const lr = srgbToLinear(r);
  const lg = srgbToLinear(g);
  const lb = srgbToLinear(b);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const h = (Math.atan2(B, A) * 180) / Math.PI;
  return [L, Math.hypot(A, B), h < 0 ? h + 360 : h];
}

export function lchToRgb(lch: Lch): Vec3 {
  const [r, g, b] = lchLinear(lch);
  return [clamp01(linearToSrgb(r)), clamp01(linearToSrgb(g)), clamp01(linearToSrgb(b))];
}

/** Linear sRGB, not clamped (outside 0–1 = out of gamut). */
function lchLinear([L, C, h]: Lch): Vec3 {
  const hr = (h * Math.PI) / 180;
  const A = C * Math.cos(hr);
  const B = C * Math.sin(hr);
  const l = Math.pow(L + 0.3963377774 * A + 0.2158037573 * B, 3);
  const m = Math.pow(L - 0.1055613458 * A - 0.0638541728 * B, 3);
  const s = Math.pow(L - 0.0894841775 * A - 1.291485548 * B, 3);
  const r = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const b = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
  return [r, g, b];
}

const inGamut = (lch: Lch) => lchLinear(lch).every((v) => v >= -1e-4 && v <= 1 + 1e-4);

export function hexToRgb01(hex: string): Vec3 {
  const [r, g, b] = hexToRgb(hex);
  return [r / 255, g / 255, b / 255];
}

export function hexToLch(hex: string): Lch {
  return rgbToLch(hexToRgb01(hex));
}

const driver = (by: By, d: Drivers): number => (by === "pitch" ? d.pitch : by === "instrument" ? d.instrument : by === "dynamic" ? d.dynamic : 0.5);

const lchCache = new Map<string, Lch>();
const cachedLch = (hex: string): Lch => {
  let v = lchCache.get(hex);
  if (!v) {
    v = hexToLch(hex);
    if (lchCache.size > 512) lchCache.clear();
    lchCache.set(hex, v);
  }
  return v;
};

/** Signed hue distance from a to b: the shorter way, or the other way round when `long`. */
export function hueDistance(a: number, b: number, long = false): number {
  let d = ((b - a + 540) % 360) - 180;
  if (long) d = d > 0 ? d - 360 : d + 360;
  return d;
}

/** The two ends of a hue range as hex, whether it is set by ends or by ± spread. */
export function hueEnds(hue: HueRow): [string, string] {
  if (hue.low && hue.high) return [hue.low, hue.high];
  const base = cachedLch(hue.base);
  const at = (deg: number) => lchHex([base[0], base[1], (base[2] + deg + 360) % 360]);
  return [at(-hue.spread), at(hue.spread)];
}

/** Below this OKLCH chroma a color has no hue worth following (gray, black, white). */
const GRAY = 0.02;

/** The hues of two ends; a gray end takes the other's hue (both gray: `fallback`). */
function endHues(a: Lch, b: Lch, fallback: number): [number, number] {
  const ha = a[1] < GRAY ? (b[1] < GRAY ? fallback : b[2]) : a[2];
  const hb = b[1] < GRAY ? ha : b[2];
  return [ha, hb];
}

/**
 * A hue row from two end colors (ADR 0034). The ends set the hue only: parts
 * keep their own lightness and chroma, so brightness still shows the written
 * dynamic and tints inside a group stay apart. The base keeps its lightness
 * and chroma and takes the middle hue.
 */
export function hueFromEnds(hue: HueRow, low: string, high: string, long = hue.long): HueRow {
  const [a, b] = [cachedLch(low), cachedLch(high)];
  const own = cachedLch(hue.base);
  const [ha, hb] = endHues(a, b, own[2]);
  const d = hueDistance(ha, hb, long);
  const [L, C] = own[1] < GRAY ? [(a[0] + b[0]) / 2, Math.max(a[1], b[1], 0.1)] : [own[0], own[1]];
  const mid = lchHex([L, C, (ha + d / 2 + 360) % 360]);
  const out: HueRow = { base: mid, by: hue.by, spread: Math.min(180, Math.abs(d) / 2), low, high };
  if (long) out.long = true;
  return out;
}

/** The hue row with a new center color: set ends turn with it, keeping their lightness and chroma. */
export function hueTurned(hue: HueRow, base: string): HueRow {
  if (!(hue.low && hue.high)) return { ...hue, base };
  const d = hueDistance(cachedLch(hue.base)[2], cachedLch(base)[2]);
  const turn = (hex: string) => {
    const c = cachedLch(hex);
    return lchHex([c[0], c[1], (c[2] + d + 360) % 360]);
  };
  return { ...hue, base, low: turn(hue.low), high: turn(hue.high) };
}

/** As hex; out of gamut, chroma comes down until it fits, so the hue holds. */
export function lchHex(lch: Lch): string {
  if (!inGamut(lch)) {
    let [lo, hi] = [0, lch[1]];
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2;
      if (inGamut([lch[0], mid, lch[2]])) lo = mid;
      else hi = mid;
    }
    lch = [lch[0], lo, lch[2]];
  }
  return `#${lchToRgb(lch)
    .map((x) => Math.round(x * 255).toString(16).padStart(2, "0"))
    .join("")}`;
}

/** The rule's hue and saturation for these drivers, from the base color in OKLCH. */
export function ruleLch(rule: ColorRule, base: Lch, d: Drivers): Lch {
  const sat = rule.saturation;
  const chroma = sat.by === "none" ? sat.base : sat.from + (sat.to - sat.from) * driver(sat.by, d);
  const hue = rule.hue;
  if (hue.by !== "none" && hue.low && hue.high) {
    // the hue goes from one end to the other; lightness and chroma stay the part's own,
    // and a part's own color turns the whole range by its hue
    const center = cachedLch(hue.base);
    const [ha, hb] = endHues(cachedLch(hue.low), cachedLch(hue.high), center[2]);
    const t = driver(hue.by, d);
    const turn = hueDistance(center[2], base[2]);
    const h = ha + hueDistance(ha, hb, hue.long) * t + turn;
    return [base[0], base[1] * chroma, ((h % 360) + 360) % 360];
  }
  const hueShift = hue.by === "none" ? 0 : hue.spread * (2 * driver(hue.by, d) - 1);
  return [base[0], base[1] * chroma, (base[2] + hueShift + 360) % 360];
}

/** True when the rule's color doesn't change over time (no pitch or dynamic in hue or saturation). */
export function ruleColorIsStatic(rule: ColorRule): boolean {
  const moving = (by: By) => by === "pitch" || by === "dynamic";
  return !moving(rule.hue.by) && !moving(rule.saturation.by);
}

/** True when hue and saturation are exactly the base color (the old flat section color). */
export function ruleColorIsFlat(rule: ColorRule): boolean {
  const ends = rule.hue.low && rule.hue.high && rule.hue.low !== rule.hue.high;
  return (rule.hue.by === "none" || (rule.hue.spread === 0 && !ends)) && rule.saturation.by === "none" && rule.saturation.base === 1;
}

/** Brightness level on the library's scale, or null for the untouched written dynamic. */
export function ruleLevel(rule: ColorRule, d: Drivers): number | null {
  const b = rule.brightness;
  if (brightnessIsDefault(b)) return null;
  const t = b.by === "none" ? 1 : driver(b.by, d);
  return LEVEL_PP + (1 - LEVEL_PP) * (b.from + (b.to - b.from) * t);
}

/** The written dynamic as a level (what "untouched" amounts to, for blending). */
export const dynamicLevel = (dyn: number) => Math.min(1, Math.max(LEVEL_PP, dyn));

/** "Add to" offsets, weighted by the clip's envelope e. */
export function shiftLch(c: Lch, shift: ColorShift, e: number): Lch {
  return [c[0], Math.max(0, c[1] * (1 + shift.saturation * e)), (c[2] + shift.hue * e + 360) % 360];
}

/** Mix two OKLCH colors in OKLab (no hue-wheel detours), t = 0 → a. */
export function mixLch(a: Lch, b: Lch, t: number): Lch {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const ar = (a[2] * Math.PI) / 180;
  const br = (b[2] * Math.PI) / 180;
  const A = a[1] * Math.cos(ar) * (1 - t) + b[1] * Math.cos(br) * t;
  const B = a[1] * Math.sin(ar) * (1 - t) + b[1] * Math.sin(br) * t;
  const h = (Math.atan2(B, A) * 180) / Math.PI;
  return [a[0] + (b[0] - a[0]) * t, Math.hypot(A, B), h < 0 ? h + 360 : h];
}

/** A rule's colors from low to high (or across members), for the panel's preview strip. */
export function ruleStrip(rule: ColorRule, baseHex: string, steps = 7): string[] {
  const base = hexToLch(baseHex);
  const out: string[] = [];
  for (let i = 0; i < steps; i++) {
    const t = steps === 1 ? 0.5 : i / (steps - 1);
    const c = lchToRgb(ruleLch(rule, base, { pitch: t, instrument: t, dynamic: t }));
    out.push(`#${c.map((x) => Math.round(x * 255).toString(16).padStart(2, "0")).join("")}`);
  }
  return out;
}
