import type { InfoMap } from "@/shared/info-map";
import type { DisplaySettings } from "@/shared/project-file";
import { SECTION_ORDER, type Section } from "@/shared/sections";

export interface PartsListRow {
  id: string;
  name: string;
  visible: boolean;
}

export interface PartsListGroup {
  section: Section;
  parts: PartsListRow[];
  /** parts of this section that are shown (of all its parts, not only the matches) */
  shown: number;
  total: number;
}

/** Above this many parts the list offers a search field. */
export const PARTS_SEARCH_THRESHOLD = 12;

/**
 * The Editor panel's parts list: the score's parts grouped by their (possibly
 * reassigned) section in seating order, score order inside a section, each
 * with whether it is shown. `query` keeps parts whose name, or whose section's
 * name, contains it (case and accents ignored); a section with no match drops out.
 */
export function partsListModel(infoMap: InfoMap, display: DisplaySettings, query = ""): PartsListGroup[] {
  const visible = new Set(display.visibleParts);
  const q = fold(query.trim());
  return SECTION_ORDER.map((section) => {
    const members = infoMap.instruments.filter((i) => (display.sections[i.id] ?? i.section) === section);
    const sectionMatches = q !== "" && fold(section).includes(q);
    const parts = members.filter((i) => q === "" || sectionMatches || fold(i.name).includes(q)).map((i) => ({ id: i.id, name: i.name, visible: visible.has(i.id) }));
    return { section, parts, shown: members.filter((i) => visible.has(i.id)).length, total: members.length };
  }).filter((g) => g.total > 0 && g.parts.length > 0);
}

function fold(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}
