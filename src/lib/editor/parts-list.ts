import type { InfoMap } from "@/shared/info-map";
import type { DisplaySettings } from "@/shared/project-file";
import type { Section } from "@/shared/sections";
import { groupsOf } from "@/lib/visualizer/scene";

export interface PartsListRow {
  id: string;
  name: string;
  visible: boolean;
}

export interface PartsListGroup {
  /** the color group's id (ADR 0030) */
  id: string;
  name: string;
  /** the group's base color */
  color: string;
  /** set for a section's own group; a custom group has none */
  section?: Section;
  parts: PartsListRow[];
  /** parts of this group that are shown (of all its parts, not only the matches) */
  shown: number;
  total: number;
}

/** Above this many parts the list offers a search field. */
export const PARTS_SEARCH_THRESHOLD = 12;

/**
 * The Editor panel's parts list: the score's parts grouped by their color
 * group (a section's own group, or one the user made), in the groups' order,
 * score order inside a group, each with whether it is shown. `query` keeps
 * parts whose name, or whose group's name, contains it (case and accents
 * ignored); a group with no match drops out. Without a query, an empty custom
 * group stays listed so parts can be moved into it.
 */
export function partsListModel(infoMap: InfoMap, display: DisplaySettings, query = ""): PartsListGroup[] {
  const visible = new Set(display.visibleParts);
  const q = fold(query.trim());
  const { groups, groupOf } = groupsOf(infoMap, display);
  return groups
    .map((g) => {
      const members = infoMap.instruments.filter((i) => groupOf[i.id] === g.id);
      const groupMatches = q !== "" && fold(g.name).includes(q);
      const parts = members.filter((i) => q === "" || groupMatches || fold(i.name).includes(q)).map((i) => ({ id: i.id, name: i.name, visible: visible.has(i.id) }));
      return { id: g.id, name: g.name, color: g.rule.hue.base, ...(g.section ? { section: g.section } : {}), parts, shown: members.filter((i) => visible.has(i.id)).length, total: members.length };
    })
    .filter((g) => (q === "" ? g.total > 0 || !g.section : g.parts.length > 0));
}

function fold(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}
