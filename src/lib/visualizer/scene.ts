import type { InfoMap } from "@/shared/info-map";
import type { DisplaySettings } from "@/shared/project-file";
import { DEFAULT_SECTION_COLORS, SECTIONS, type Section } from "@/shared/sections";
import { resolveGroups, type ResolvedGroups } from "@/shared/display";

/**
 * Base colors (ADR 0030). A part's base color is its own override, else its
 * color group's base hue. Without saved groups each section is a group in the
 * section's color, so this is the section color as before. What a rule does
 * with pitch or dynamics over time is the renderer's (`glow/color-rule.ts`);
 * these are the colors lists, swatches and piano rolls show.
 */

const cache = new WeakMap<DisplaySettings, WeakMap<InfoMap, ResolvedGroups>>();

/** The groups in effect for this display, cached per display object. */
export function groupsOf(infoMap: InfoMap, display: DisplaySettings): ResolvedGroups {
  let inner = cache.get(display);
  if (!inner) cache.set(display, (inner = new WeakMap()));
  let hit = inner.get(infoMap);
  if (!hit) inner.set(infoMap, (hit = resolveGroups(infoMap.instruments, display)));
  return hit;
}

/** A section's color: its own color group's base once groups are saved, else the section pick. */
export function sectionColor(display: DisplaySettings, section: Section): string {
  const g = display.groups?.find((x) => x.section === section);
  return g?.rule.hue.base ?? display.sectionColors?.[section] ?? DEFAULT_SECTION_COLORS[section];
}

export function sectionColorsOf(display: DisplaySettings | null | undefined): Record<Section, string> {
  return Object.fromEntries(SECTIONS.map((s) => [s, display ? sectionColor(display, s) : DEFAULT_SECTION_COLORS[s]])) as Record<Section, string>;
}

/** A part's base color: its own override, else its color group's base. */
export function partColor(infoMap: InfoMap, display: DisplaySettings, partId: string): string {
  const own = display.colors[partId];
  if (own) return own;
  const { groups, groupOf } = groupsOf(infoMap, display);
  const gid = groupOf[partId];
  const g = gid ? groups.find((x) => x.id === gid) : undefined;
  return g?.rule.hue.base ?? sectionColor(display, "Other");
}

/** Every part's base color, by id. */
export function partColors(infoMap: InfoMap, display: DisplaySettings): Record<string, string> {
  return Object.fromEntries(infoMap.instruments.map((i) => [i.id, partColor(infoMap, display, i.id)]));
}
