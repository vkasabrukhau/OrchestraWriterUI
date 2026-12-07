import type { InfoMap } from "./info-map";
import type { EffectClip, MotifMode } from "./effect-clips";
import type { MotifEffects } from "./motif-effects";
import type { MotifMap } from "./motifs";
import type { Section } from "./sections";
import type { SyncState } from "./sync";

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
  /** draw motif progress rings on the stage (ADR 0027); absent = on */
  showMotifs?: boolean;
  /** how motifs look on the stage: ring, beam and particles (ADR 0027); absent = DEFAULT_MOTIF_EFFECTS */
  motifEffects?: MotifEffects;
  /** auto: kept motifs wherever they play; clips: the effect only inside effect clips (ADR 0028); absent = auto */
  motifMode?: MotifMode;
  /** the effect clips, in priority order (later wins where two cover the same part); absent = none */
  effectClips?: EffectClip[];
}

export type AudioSource = "uploaded" | "generated";

export interface ProjectFile {
  version: 3;
  createdWith: string;
  /** display names, so a renamed project survives a round trip (the score's own title is the fallback) */
  meta?: { title?: string; subtitle?: string | null; composer?: string; movement?: string };
  score: { filename: string; musicxml: string };
  audio: { source: AudioSource; filename: string | null; mp3: string | null };
  /** optional cache; must be rebuildable from score */
  infoMap?: InfoMap;
  sync: SyncState | null;
  display: DisplaySettings;
  /** motifs and the user's decisions about them (ADR 0027); null when detection never ran (added in version 2) */
  motifs: MotifMap | null;
}

export const PROJECT_FILE_VERSION = 3 as const;
export const PROJECT_FILE_EXTENSION = ".ovproj";
