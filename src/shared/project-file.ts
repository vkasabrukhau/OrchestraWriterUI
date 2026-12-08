import type { InfoMap } from "./info-map";
import type { Section } from "./sections";
import type { SyncState } from "./sync";
import type { ArrangementPresetId } from "./arrangement";
import type { ColorGroup, Movement, Transform, TransformLayer } from "./display";

export interface PartPosition {
  /** 0–1, left → right */
  x: number;
  /** 0–1, back → front (top → bottom of the stage) */
  y: number;
}

/** Every user-adjustable display setting. Saved inside the project file. */
export interface DisplaySettings {
  visibleParts: string[];
  positions: Record<string, PartPosition>;
  /** per-part color override (hex) */
  colors: Record<string, string>;
  /** per-section color (hex) */
  sectionColors: Record<Section, string>;
  /** user re-assignment of a part's section */
  sections: Record<string, Section>;
  showLabels: boolean;
  labelMode: "sections" | "parts";
  reducedMotion: boolean;
  /** 0.6–1.4 multiplier on glow size */
  glowScale: number;
  /**
   * Customize setup (ADR 0027). New projects start with `confirmed: false`,
   * which opens the setup screens; missing means a project from before the
   * setup flow, which opens straight in the editor.
   */
  layout?: DisplayLayout;
  /** color groups (ADR 0030); missing → one per section, from `sectionColors`. Once saved, the only source of base colors. */
  groups?: ColorGroup[];
  /** part id → color group id; a missing or unknown entry → its section's group */
  groupOf?: Record<string, string>;
  /** whole-piece movement (ADR 0030); missing → the library's motion, no pull */
  movement?: Movement;
  /** transforms over a passage, in score seconds (ADR 0030), each on a layer */
  transforms?: Transform[];
  /** the Timeline's layers, bottom to top (ADR 0033); missing → one layer if there are transforms */
  layers?: TransformLayer[];
}

export interface DisplayLayout {
  style: "standard" | "abstract";
  /** the last preset applied in Arrangement */
  preset: ArrangementPresetId;
  confirmed: boolean;
}

export type AudioSource = "uploaded" | "generated";

export interface ProjectFile {
  version: 1;
  createdWith: string;
  /** display names, so a renamed project survives a round trip (the score's own title is the fallback) */
  meta?: { title?: string; subtitle?: string | null; composer?: string; movement?: string };
  score: { filename: string; musicxml: string };
  audio: { source: AudioSource; filename: string | null; mp3: string | null };
  /** optional cache; must be rebuildable from score */
  infoMap?: InfoMap;
  sync: SyncState | null;
  display: DisplaySettings;
}

export const PROJECT_FILE_VERSION = 1 as const;
export const PROJECT_FILE_EXTENSION = ".ovproj";
