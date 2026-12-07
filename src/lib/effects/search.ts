import type { EffectType } from "@/shared/effect-clips";
import { EFFECT_CATEGORIES, EFFECTS, type EffectCategory, type EffectDef } from "./registry";

/**
 * Finding an effect by name (ADR 0029). Pure, shared by the quick-insert
 * popover and the effect library so both list the same results in the same
 * order.
 */

export interface EffectGroup {
  /** "Recent", "Results", or a category */
  label: "Recent" | "Results" | EffectCategory;
  effects: EffectDef[];
}

/** 0 = no match; higher ranks first. */
export function matchScore(def: EffectDef, query: string): number {
  const q = query.trim().toLowerCase();
  if (q === "") return 1;
  const name = def.name.toLowerCase();
  if (name.startsWith(q)) return 5;
  if (name.split(/[\s-]+/).some((w) => w.startsWith(q))) return 4;
  if (def.keywords.some((k) => k.toLowerCase().startsWith(q)) || def.category.toLowerCase().startsWith(q)) return 3;
  if (name.includes(q)) return 2;
  if (def.description.toLowerCase().includes(q)) return 1;
  return 0;
}

/**
 * With no query: recently used effects, then the effects by category. A
 * recent effect is left out of its category unless `repeatRecents` (the
 * library keeps every category whole; a list you arrow through should not
 * repeat a row). With a query: one ranked "Results" group.
 */
export function searchEffects(
  query: string,
  recents: readonly EffectType[] = [],
  { repeatRecents = false, effects = EFFECTS }: { repeatRecents?: boolean; effects?: readonly EffectDef[] } = {},
): EffectGroup[] {
  if (query.trim() === "") {
    const groups: EffectGroup[] = [];
    const recent = recents.map((t) => effects.find((d) => d.type === t)).filter((d): d is EffectDef => d !== undefined);
    if (recent.length > 0) groups.push({ label: "Recent", effects: recent });
    for (const category of EFFECT_CATEGORIES) {
      const list = effects.filter((d) => d.category === category && (repeatRecents || !recent.includes(d)));
      if (list.length > 0) groups.push({ label: category, effects: list });
    }
    return groups;
  }
  const scored = effects
    .map((d, i) => ({ d, i, s: matchScore(d, query), r: recents.indexOf(d.type) }))
    .filter((x) => x.s > 0)
    // best match first; ties go to the more recently used, then registry order
    .sort((a, b) => b.s - a.s || (a.r < 0 ? 99 : a.r) - (b.r < 0 ? 99 : b.r) || a.i - b.i);
  return scored.length > 0 ? [{ label: "Results", effects: scored.map((x) => x.d) }] : [];
}

/** The groups as one list in display order (for moving through them with the keyboard). */
export function flatEffects(groups: readonly EffectGroup[]): EffectDef[] {
  return groups.flatMap((g) => g.effects);
}
