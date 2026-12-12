import type { InfoMap } from "./info-map";
import type { EffectClip, EffectType, MotifMode } from "./effect-clips";
import type { MotifEffects } from "./motif-effects";
import type { MotifMap } from "./motifs";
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
  /** draw motif progress rings on the stage (ADR 0035); absent = on */
  showMotifs?: boolean;
  /** which text the stage and the video show besides the part labels, and its wording (ADR 0051); absent = all on, default wording */
  stageText?: StageText;
  /** effect types not drawn on the stage, though their clips stay (ADR 0040); absent = none hidden */
  hiddenEffects?: EffectType[];
  /** how motifs look on the stage: ring, beam and particles (ADR 0035); absent = DEFAULT_MOTIF_EFFECTS */
  motifEffects?: MotifEffects;
  /** auto: kept motifs wherever they play; clips: the effect only inside effect clips (ADR 0036); absent = auto */
  motifMode?: MotifMode;
  /** the effect clips, in priority order (later wins where two cover the same part); absent = none */
  effectClips?: EffectClip[];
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
  version: 4;
  createdWith: string;
  /** display names, so a renamed project survives a round trip (the score's own title is the fallback) */
  meta?: { title?: string; subtitle?: string | null; composer?: string; movement?: string };
  score: { filename: string; musicxml: string };
  audio: { source: AudioSource; filename: string | null; mp3: string | null };
  /** optional cache; must be rebuildable from score */
  infoMap?: InfoMap;
  sync: SyncState | null;
  display: DisplaySettings;
  /** motifs and the user's decisions about them (ADR 0035); null when detection never ran (added in version 2) */
  motifs: MotifMap | null;
}

export const PROJECT_FILE_VERSION = 4 as const;
export const PROJECT_FILE_EXTENSION = ".ovproj";

/**
 * Text on the stage and in the video besides the part labels (ADR 0051).
 * Every field optional: absent means shown, with the default wording.
 */
export interface StageText {
  /** the section color key, drawn when part labels are off */
  colorKey?: boolean;
  /** the notes that say what a transform or color rule changes */
  notes?: boolean;
  /** the key that names each motif and effect */
  effectsKey?: boolean;
  /** its heading; absent = "Motifs" or "Effects" by what it lists; "" = none */
  effectsKeyTitle?: string;
  /** the caption along the bottom of the video */
  caption?: boolean;
  /** its title; absent = the project title; "" = none */
  captionTitle?: string;
  /** "bar N of M" in the caption */
  barNumber?: boolean;
}
