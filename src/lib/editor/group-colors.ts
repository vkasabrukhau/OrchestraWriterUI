import { DEFAULT_SECTION_COLORS } from "@/shared/sections";
import { hexToLch } from "@/lib/visualizer/glow/color-rule";

/**
 * Colors offered to a new color group, in order: the section defaults first
 * (they read well on the dark stage), then extra hues at the same weight.
 * About ten in all, the most a stage can keep apart (visualizer.md).
 */
export const GROUP_PALETTE = [
  ...Object.values(DEFAULT_SECTION_COLORS),
  "#4fb3e0",
  "#e0864f",
  "#a3c94f",
  "#e05f9a",
  "#8f7ce0",
];

const hueGap = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

/** The palette color whose hue is farthest from every color in use. */
export function nextGroupColor(used: string[]): string {
  const hues = used.map((c) => hexToLch(c)[2]);
  let best = GROUP_PALETTE[0];
  let bestGap = -1;
  for (const c of GROUP_PALETTE) {
    const h = hexToLch(c)[2];
    const gap = hues.length ? Math.min(...hues.map((u) => hueGap(h, u))) : 360;
    if (gap > bestGap) {
      bestGap = gap;
      best = c;
    }
  }
  return best;
}

/** Does this rule's hue range reach another group's base hue? (Busy stages need sections apart.) */
export function hueRangeOverlaps(base: string, spread: number, others: string[]): boolean {
  if (spread <= 0) return false;
  const h = hexToLch(base)[2];
  return others.some((o) => hueGap(h, hexToLch(o)[2]) <= spread);
}
