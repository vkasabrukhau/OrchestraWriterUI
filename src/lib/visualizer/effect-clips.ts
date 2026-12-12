import type { InfoMap, Instrument } from "@/shared/info-map";
import type { MotifMap } from "@/shared/motifs";
import type { DisplaySettings } from "@/shared/project-file";
import { DEFAULT_MOTIF_EFFECTS, MOTIF_COLOR_IDS, MOTIF_COLORS, type MotifParticlePreset } from "@/shared/motif-effects";
import { clipSpan, isNoteRings, partLook, type ClipLook, type EffectClip, type EffectType, type NoteRingsClip } from "@/shared/effect-clips";
import {
  addRingEntry,
  autoEffect,
  autoRing,
  cornersOf,
  emptyMotifRingIndex,
  finishRingIndex,
  noteCharacter,
  presetPreferences,
  rhythmSegments,
  startSpeedFor,
  type ClipEdge,
  type ClipEnvelope,
  type MotifCharacter,
  type MotifRingIndex,
  type ResolvedMotifStyle,
} from "./motif-rings";
import { buildMotifEvents, buildMotifFx, type MotifFx } from "./motif-particles";

/**
 * Effect clips on the stage (ADR 0036). Inside a clip, each of its parts gets
 * the motif ring around its glow, phrase by phrase: the part's top line is
 * split at rests (and every `maxNotes` notes), and each phrase becomes one
 * ring with a segment per note. The result is the same index the motif rings
 * use, so rings, particles, the key and MP4 export work unchanged.
 *
 * Where two clips cover the same part at the same time, the clip later in the
 * list wins (like a higher track in a video editor). Over the later clip's
 * fade-in the earlier one cross-fades into it (and back over its fade-out);
 * where the later clip is at full strength the earlier clip's notes are left
 * out.
 */

/** Onsets closer than this (seconds) count as one chord. */
const ONSET_EPS = 1e-3;

export interface LinePoint {
  /** index into Instrument.notes */
  index: number;
  time: number;
  duration: number;
  pitch: number;
}

/** A part's top line across all its staves: the highest note at each onset, grace notes left out; unpitched notes are kept. */
export function partLine(inst: Instrument): LinePoint[] {
  const notes: LinePoint[] = [];
  inst.notes.forEach((n, index) => {
    if (n.duration > 0) notes.push({ index, time: n.time, duration: n.duration, pitch: n.pitch + (inst.transpose ?? 0) });
  });
  notes.sort((a, b) => a.time - b.time || b.pitch - a.pitch || a.index - b.index);
  const out: LinePoint[] = [];
  for (const n of notes) {
    const last = out[out.length - 1];
    if (last && Math.abs(n.time - last.time) < ONSET_EPS) continue;
    out.push(n);
  }
  return out;
}

/**
 * Split the notes of a line that start inside [start, end) into phrases: a new
 * phrase after a silence of at least `gap` seconds, after `maxNotes` notes, or
 * where a note was left out (`skip`).
 */
export function phrasesIn(
  line: LinePoint[],
  start: number,
  end: number,
  phrasing: { gap: number; maxNotes: number },
  skip: (t: number) => boolean = () => false,
): LinePoint[][] {
  const out: LinePoint[][] = [];
  let cur: LinePoint[] = [];
  const close = () => {
    if (cur.length > 0) out.push(cur);
    cur = [];
  };
  for (const n of line) {
    if (n.time < start - 1e-9) continue;
    if (n.time >= end - 1e-9) break;
    if (skip(n.time)) {
      close();
      continue;
    }
    const prev = cur[cur.length - 1];
    if (prev && (n.time - (prev.time + prev.duration) >= phrasing.gap - 1e-9 || cur.length >= phrasing.maxNotes)) close();
    cur.push(n);
  }
  close();
  return out;
}

/** Where a clip reaches full strength: after its fade-in (at the latest its end). */
const fullFrom = (c: ClipEdge) => Math.min(c.end, c.start + c.fadeIn);
/** Where a clip leaves full strength: when its fade-out starts (never before `fullFrom`). */
const fullUntil = (c: ClipEdge) => Math.max(fullFrom(c), c.end - c.fadeOut);

/** A clip's look with every auto decided, from the character of the notes inside it. */
function resolveLook(clip: NoteRingsClip, look: ClipLook, character: MotifCharacter, preset: MotifParticlePreset, colorIndex: number, keyId: string, name: string): ResolvedMotifStyle {
  const colorId = look.color ?? MOTIF_COLOR_IDS[colorIndex % MOTIF_COLOR_IDS.length];
  return {
    motifId: clip.id,
    keyId,
    name,
    preset: look.preset ?? preset,
    colorId,
    color: MOTIF_COLORS[colorId],
    effect: !look.effect || look.effect === "auto" ? autoEffect(character) : look.effect,
    ring: !look.ring || look.ring === "auto" ? autoRing(character) : look.ring,
    startSpeed: startSpeedFor(look.beam, character),
    character,
    reach: look.reach ?? DEFAULT_MOTIF_EFFECTS.reach,
    fadeOverGlows: clip.fadeOverGlows,
    meetOnDoublings: clip.meetOnDoublings,
    intensity: look.intensity ?? 1,
  };
}

/** Every ring the stage can show for the clips: one per phrase of each part inside each enabled clip. */
export function buildClipRingIndex(infoMap: InfoMap, clips: EffectClip[] | null | undefined): MotifRingIndex {
  const index = emptyMotifRingIndex();
  if (!clips || clips.length === 0) return index;
  const instruments = new Map(infoMap.instruments.map((i) => [i.id, i]));
  const lines = new Map<string, LinePoint[]>();
  const lineOf = (inst: Instrument) => {
    let line = lines.get(inst.id);
    if (!line) lines.set(inst.id, (line = partLine(inst)));
    return line;
  };

  // auto colors and particles follow the clips' order on the track, so neighbouring clips differ
  // only note-rings clips draw rings; other effect types layer on their own (effect-layers.ts)
  const live = clips
    .filter(isNoteRings)
    .map((clip, order) => ({ clip, order, span: clipSpan(infoMap, clip) }))
    .filter(({ clip, span }) => clip.enabled && clip.parts.length > 0 && span.end > span.start);
  const byTime = [...live].sort((a, b) => a.span.start - b.span.start || a.order - b.order);
  const autoPreset = new Map<string, MotifParticlePreset>();
  const colorIndex = new Map<string, number>();
  const phrasesOf = new Map<string, Map<string, ReturnType<typeof phrasesIn>>>();

  // later clips win: walk from the top of the list down. A part's notes where a
  // later clip is at full strength are left out; inside that clip's edge fades
  // both keep them and the earlier one yields (cross-fade, `envelopeAt`).
  const covered = new Map<string, ClipEdge[]>();
  const yieldsOf = new Map<string, Map<string, ClipEdge[]>>();
  for (const { clip, span } of [...live].sort((a, b) => b.order - a.order)) {
    const perPart = new Map<string, LinePoint[][]>();
    const yields = new Map<string, ClipEdge[]>();
    const edge: ClipEdge = { start: span.start, end: span.end, fadeIn: clip.fadeIn, fadeOut: clip.fadeOut };
    for (const partId of clip.parts) {
      const inst = instruments.get(partId);
      if (!inst) continue;
      const taken = covered.get(partId) ?? [];
      const over = taken.filter((c) => c.start < span.end && c.end > span.start);
      const phrases = phrasesIn(lineOf(inst), span.start, span.end, clip.phrasing, (t) => over.some((c) => fullFrom(c) <= t && t < fullUntil(c)));
      if (phrases.length > 0) perPart.set(partId, phrases);
      if (over.length > 0) yields.set(partId, over);
      taken.push(edge);
      covered.set(partId, taken);
    }
    phrasesOf.set(clip.id, perPart);
    yieldsOf.set(clip.id, yields);
  }

  let used = new Set<MotifParticlePreset>();
  byTime.forEach(({ clip }, i) => {
    colorIndex.set(clip.id, i);
    const character = noteCharacter([...(phrasesOf.get(clip.id)?.values() ?? [])].flat());
    if (used.size >= 4) used = new Set();
    const prefs = presetPreferences(character);
    const preset = clip.look.preset ?? prefs.find((p) => !used.has(p)) ?? prefs[0];
    used.add(preset);
    autoPreset.set(clip.id, preset);
  });

  for (const { clip, span } of byTime) {
    const perPart = phrasesOf.get(clip.id);
    if (!perPart || perPart.size === 0) continue;
    const character = noteCharacter([...perPart.values()].flat());
    const preset = autoPreset.get(clip.id)!;
    const ci = colorIndex.get(clip.id)!;
    const clipStyle = resolveLook(clip, clip.look, character, preset, ci, clip.id, clip.name);
    index.styles.set(clip.id, clipStyle);
    const edge: ClipEdge = { start: span.start, end: span.end, fadeIn: clip.fadeIn, fadeOut: clip.fadeOut };

    for (const [partId, phrases] of perPart) {
      const yieldTo = yieldsOf.get(clip.id)?.get(partId);
      const envelope: ClipEnvelope = yieldTo ? { ...edge, yieldTo } : edge;
      let style = clipStyle;
      const own = clip.partLooks[partId];
      if (own && Object.values(own).some((v) => v !== undefined)) {
        const look = partLook(clip, partId);
        const resolved = resolveLook(clip, look, character, preset, ci, clip.id, clip.name);
        // its own key row only when it looks different at a glance (color or particles)
        const distinct = resolved.colorId !== clipStyle.colorId || resolved.preset !== clipStyle.preset;
        const keyId = distinct ? `${clip.id}::${partId}` : clip.id;
        style = { ...resolved, keyId, name: distinct ? `${clip.name} · ${instruments.get(partId)?.shortName || instruments.get(partId)?.name || partId}` : clip.name };
        index.styles.set(`${clip.id}::${partId}`, style);
      }
      for (const notes of phrases) {
        const onsets = notes.map((n) => n.time);
        const last = notes[notes.length - 1];
        const endTime = last.time + last.duration;
        const bounds = onsets.map((t, i) => (i < onsets.length - 1 ? onsets[i + 1] : endTime));
        const segments = rhythmSegments(bounds.map((b, i) => b - onsets[i]));
        addRingEntry(index, {
          motifId: clip.id,
          occurrenceId: `${clip.id}:${partId}:${notes[0].index}`,
          partId,
          // phrases that start together across the clip's parts are doublings
          statement: `${clip.id}:${Math.round(onsets[0] / 0.05)}`,
          startTime: onsets[0],
          endTime,
          onsets,
          bounds,
          segments,
          corners: cornersOf(segments),
          similarity: 1,
          lead: true,
          doublings: 1,
          repeat: 1,
          firstTime: false,
          style,
          envelope,
        });
      }
    }
  }
  return finishRingIndex(index);
}

/**
 * What the stage draws for motifs, by mode: kept motifs wherever they play
 * (auto, ADR 0035), or the effect clips (ADR 0036). Nothing when note rings
 * are hidden (ADR 0040).
 */
export function buildEffectFx(infoMap: InfoMap, display: Pick<DisplaySettings, "motifMode" | "effectClips" | "motifEffects" | "hiddenEffects">, motifs: MotifMap | null | undefined): MotifFx {
  // hidden note rings (ADR 0040): neither kept motifs nor note-rings clips draw
  if (hidden(display.hiddenEffects, "note-rings")) {
    const index = finishRingIndex(emptyMotifRingIndex());
    return { index, events: buildMotifEvents(index) };
  }
  if (display.motifMode === "clips") {
    const index = buildClipRingIndex(infoMap, display.effectClips);
    return { index, events: buildMotifEvents(index) };
  }
  return buildMotifFx(infoMap, motifs, display.motifEffects);
}

const hidden = (list: readonly EffectType[] | undefined, type: EffectType) => (list ?? []).includes(type);
