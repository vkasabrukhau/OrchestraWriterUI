import type { InfoMap } from "@/shared/info-map";
import type { DisplaySettings } from "@/shared/project-file";
import { CONDUCTOR, GLOW_SIZE } from "./seating";

/** The stage is always drawn 16:9 (Preview, Customize and MP4 export). */
const STAGE_ASPECT = 16 / 9;
import type { FrameState } from "./frame-state";
import { MOTIF_RING_RADIUS, motifRingsAt } from "./motif-rings";
import { motifParticlesAt, type MotifFx, type MotifParticle } from "./motif-particles";
import type { GlowSprite, MotifRingSprite, RenderScene } from "./renderer";
import { pitchTrailsAt, rhythmLineAt, spotlightAt, type EffectLayers, type SpotlightFrame } from "./effect-layers";

export function partColor(infoMap: InfoMap, display: DisplaySettings, partId: string): string {
  const inst = infoMap.instruments.find((i) => i.id === partId);
  if (!inst) return display.sectionColors.Other;
  const section = display.sections[partId] ?? inst.section;
  return display.colors[partId] ?? display.sectionColors[section];
}

/** Build the renderer scene from frame state + display settings. */
export function buildScene(
  infoMap: InfoMap,
  display: DisplaySettings,
  frame: FrameState | null,
  options: {
    showSeating?: boolean;
    showConductor?: boolean;
    selectedId?: string | null;
    forceLevel?: number;
    /** motif rings and particles at `time` (score seconds); drawn only for visible parts, and only when display.showMotifs isn't off */
    motifFx?: { fx: MotifFx; time: number; reducedMotion?: boolean };
    /** spotlight, rhythm line and pitch trail clips at the same time (ADR 0030); drawn only when display.showMotifs isn't off */
    effectLayers?: EffectLayers;
  } = {},
): RenderScene {
  const visible = new Set(display.visibleParts);
  const sprites: GlowSprite[] = [];
  for (const inst of infoMap.instruments) {
    if (!visible.has(inst.id)) continue;
    const pf = frame?.parts.find((p) => p.id === inst.id);
    const level = options.forceLevel ?? pf?.level ?? 0;
    if (level <= 0 && options.selectedId !== inst.id) continue;
    const section = display.sections[inst.id] ?? inst.section;
    const pos = display.positions[inst.id] ?? { x: 0.5, y: 0.5 };
    const size = GLOW_SIZE[section];
    const angle = Math.atan2(pos.x - CONDUCTOR.x, CONDUCTOR.y - pos.y);
    sprites.push({
      id: inst.id,
      x: pos.x,
      y: pos.y,
      rx: size.rx,
      ry: size.ry,
      angle,
      color: partColor(infoMap, display, inst.id),
      level,
      dynamic: pf?.dynamic ?? "mp",
      selected: options.selectedId === inst.id,
    });
  }
  const motifRings: MotifRingSprite[] = [];
  let motifParticles: MotifParticle[] = [];
  const fx = options.motifFx;
  if (fx && fx.fx.index.entries.length > 0 && display.showMotifs !== false) {
    const sections = new Map(infoMap.instruments.map((i) => [i.id, i.section]));
    const seat = (partId: string) => (visible.has(partId) && sections.has(partId) ? (display.positions[partId] ?? { x: 0.5, y: 0.5 }) : undefined);
    const radius = (partId: string) => GLOW_SIZE[display.sections[partId] ?? sections.get(partId) ?? "Other"].rx * MOTIF_RING_RADIUS;
    for (const ring of motifRingsAt(fx.fx.index, fx.time, { reducedMotion: fx.reducedMotion })) {
      const pos = seat(ring.partId);
      if (!pos) continue;
      motifRings.push({ ...ring, x: pos.x, y: pos.y, r: radius(ring.partId) });
    }
    if (!fx.reducedMotion) {
      motifParticles = motifParticlesAt(fx.fx.index, fx.fx.events, fx.time, {
        aspect: STAGE_ASPECT,
        position: seat,
        ringRadius: (partId) => radius(partId) * display.glowScale,
        glows: sprites.filter((g) => g.level > 0.05).map((g) => ({ partId: g.id, x: g.x, y: g.y, r: g.rx * display.glowScale * 0.8 })),
      });
    }
  }
  let spotlights: SpotlightFrame[] = [];
  let effectParticles: MotifParticle[] = [];
  let conductorFade = 0;
  const layers = options.effectLayers;
  if (fx && layers && display.showMotifs !== false && (layers.spotlights.length > 0 || layers.rhythm.length > 0 || layers.trails.length > 0)) {
    const sections = new Map(infoMap.instruments.map((i) => [i.id, i.section]));
    const stage = {
      aspect: STAGE_ASPECT,
      position: (partId: string) => (visible.has(partId) && sections.has(partId) ? (display.positions[partId] ?? { x: 0.5, y: 0.5 }) : undefined),
      color: (partId: string) => partColor(infoMap, display, partId),
      sectionColor: (section: keyof DisplaySettings["sectionColors"]) => display.sectionColors[section],
    };
    const rm = fx.reducedMotion ?? false;
    spotlights = spotlightAt(layers, fx.time, rm, stage);
    const line = rhythmLineAt(layers, fx.time, rm, stage);
    conductorFade = line.conductorFade;
    effectParticles = [...line.particles, ...pitchTrailsAt(layers, fx.time, rm, stage)];
  }
  return {
    sprites,
    ...(motifRings.length > 0 ? { motifRings } : {}),
    ...(motifParticles.length > 0 ? { motifParticles } : {}),
    ...(spotlights.length > 0 ? { spotlights } : {}),
    ...(effectParticles.length > 0 ? { effectParticles } : {}),
    ...(conductorFade > 0 ? { conductorFade } : {}),
    showSeating: options.showSeating ?? true,
    showConductor: options.showConductor ?? true,
    glowScale: display.glowScale,
  };
}
