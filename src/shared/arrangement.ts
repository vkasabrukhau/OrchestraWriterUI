/**
 * Instrument arrangement presets offered by Customize's setup (ADR 0027).
 * Ids and names only; the seating templates live in
 * `src/lib/visualizer/arrangements.ts`. Shared so the server can validate
 * `display.layout.preset`.
 */
export const ARRANGEMENT_PRESETS = [
  { id: "symphony", name: "Symphony orchestra" },
  { id: "chamber-orchestra", name: "Chamber orchestra" },
  { id: "string-orchestra", name: "String orchestra" },
  { id: "chamber-group", name: "Chamber group" },
  { id: "small-ensemble", name: "Small ensemble" },
  { id: "wind-symphony", name: "Wind symphony" },
  { id: "brass-ensemble", name: "Brass ensemble" },
  { id: "percussion-ensemble", name: "Percussion ensemble" },
  { id: "original", name: "Original seating" },
] as const;

export type ArrangementPresetId = (typeof ARRANGEMENT_PRESETS)[number]["id"];

export const ARRANGEMENT_PRESET_IDS: readonly ArrangementPresetId[] = ARRANGEMENT_PRESETS.map((p) => p.id);
