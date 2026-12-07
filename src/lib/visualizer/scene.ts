import type { InfoMap } from "@/shared/info-map";
import type { DisplaySettings } from "@/shared/project-file";

/** A part's display color: its own override, else its (possibly re-assigned) section's color. */
export function partColor(infoMap: InfoMap, display: DisplaySettings, partId: string): string {
  const inst = infoMap.instruments.find((i) => i.id === partId);
  if (!inst) return display.sectionColors.Other;
  const section = display.sections[partId] ?? inst.section;
  return display.colors[partId] ?? display.sectionColors[section];
}
