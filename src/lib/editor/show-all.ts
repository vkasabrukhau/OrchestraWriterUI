import { useProject } from "@/lib/store/project";
import { SECTIONS } from "@/shared/sections";

/** Show every part again, in one undo step (the stage's "All parts are hidden" overlay). */
export function showAllParts() {
  const p = useProject.getState();
  p.beginGesture();
  for (const section of SECTIONS) p.setSectionVisible(section, true);
  p.endGesture();
}
