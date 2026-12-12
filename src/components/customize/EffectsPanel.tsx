"use client";

import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Copy, Play, RotateCcw, Trash2 } from "lucide-react";
import type { InfoMap } from "@/shared/info-map";
import { SECTION_ORDER, type Section } from "@/shared/sections";
import {
  FADE_RANGE,
  INTENSITY_RANGE,
  MAX_CLIP_NAME,
  PHRASE_GAP_RANGE,
  PHRASE_NOTES_RANGE,
  beatsPerBar,
  clipSpan,
  isNoteRings,
  type ClipLook,
  type DoublingBandsClip,
  type EffectClip,
  type NoteRingsClip,
  type PitchTrailClip,
  type RhythmLineClip,
  type ScorePos,
  type SpotlightClip,
} from "@/shared/effect-clips";
import {
  MOTIF_COLOR_IDS,
  MOTIF_COLOR_LABELS,
  MOTIF_COLORS,
  MOTIF_PARTICLE_PRESETS,
  MOTIF_PRESET_LABELS,
  type MotifReach,
} from "@/shared/motif-effects";
import { useProject } from "@/lib/store/project";
import { usePlayback } from "@/lib/store/playback";
import { scoreToRecordingTime, useProjectTiming } from "@/lib/store/useProjectTiming";
import { duplicateClip, removeClip, restackClip, updateClip, useClipUi } from "@/lib/store/effect-clips";
import { buildClipRingIndex, type ResolvedMotifStyle } from "@/lib/visualizer";
import { cx } from "@/lib/utils/format";
import { Slider } from "@/components/ui/Slider";
import { Toggle } from "@/components/ui/Toggle";
import { Segmented } from "@/components/ui/Segmented";
import { MotifGlyph } from "@/components/visualizer/MotifKey";
import { barNumber } from "@/components/music/bars";
import { EditorButton, FieldBox, PropLabel, PropSection, bareInput } from "@/components/editor/parts";
import { EffectLibrary } from "./EffectLibrary";
import { EffectIcon } from "@/components/effects/EffectIcon";
import { EffectVisibility } from "@/components/effects/EffectVisibility";
import { effectDef } from "@/lib/effects/registry";
import { PitchTrailSettings, RhythmLineSettings, SpotlightSettings } from "./ClipTypeSettings";
import { DoublingBandsSettings } from "./DoublingBandsSettings";

/**
 * Effects in the Editor panel (ADR 0036–0039). The Display view's Effects
 * section (`EffectsOverview`): the library, whether the motif effect follows
 * kept motifs (automatic) or effect clips, and the clip list. A clip selected
 * on the Timeline or in the list opens `EffectClipContext`: its span, parts
 * and edge fades, then its type's own settings (note rings: phrasing, look
 * and per-part overrides; spotlight, rhythm line, pitch trail:
 * ClipTypeSettings; doubling bands: DoublingBandsSettings). Clips are drawn and moved on the Timeline's effects row.
 */
export function EffectsOverview({ infoMap }: { infoMap: InfoMap }) {
  const display = useProject((s) => s.display);
  const selectedId = useClipUi((s) => s.selectedId);
  const clips = useMemo(() => display?.effectClips ?? [], [display?.effectClips]);
  const index = useMemo(() => buildClipRingIndex(infoMap, clips), [infoMap, clips]);
  if (!display) return null;
  const mode = display.motifMode ?? "auto";
  const hiddenTypes = display.hiddenEffects ?? [];

  return (
    <div role="group" aria-label="Effects">
      <p className="border-b border-line px-4 py-3 text-[11.5px] leading-relaxed text-ink-3">
        Effects draw around the glows: note rings, a spotlight, a rhythm line or pitch trails. They never change a glow&rsquo;s brightness or color.
      </p>

      <PropSection title="When it shows" labelledBy="effects-mode-title">
        <Segmented
          size="sm"
          value={mode}
          onChange={(m) => useProject.getState().setMotifMode(m)}
          options={[
            { value: "auto", label: "Kept motifs" },
            { value: "clips", label: "Effect clips" },
          ]}
          ariaLabel="When the motif effect shows"
          className="w-full [&>*]:flex-1"
        />
        <p className="text-[10.5px] leading-relaxed text-ink-3">
          {mode === "auto"
            ? "Note rings show wherever a kept motif plays (Motifs section). Switch to effect clips to place effects yourself; the spotlight, rhythm line and pitch trail show only as clips."
            : "Effects show only inside effect clips. Drag on the Effects row of the Timeline to add one."}
        </p>
      </PropSection>

      <PropSection title="Add an effect" labelledBy="effects-library-title">
        <EffectLibrary infoMap={infoMap} />
      </PropSection>

      <PropSection
        title="Clips"
        detail={clips.length > 0 ? `${clips.length}` : undefined}
        labelledBy="effects-clips-title"
      >
        {clips.length === 0 ? (
          <p className="text-[11.5px] leading-relaxed text-ink-3">No clips yet. Add an effect above, press E, or drag across the Effects row on the Timeline.</p>
        ) : (
          <ul className="-mx-1.5 space-y-0.5" aria-labelledby="effects-clips-title">
            {[...clips].reverse().map((c) => {
              const look = index.styles.get(c.id);
              const sel = c.id === selectedId;
              const typeHidden = hiddenTypes.includes(c.effect);
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => useClipUi.getState().select(sel ? null : c.id)}
                    aria-pressed={sel}
                    className={cx("flex w-full items-center gap-2 rounded-[var(--radius-sm)] px-1.5 py-1.5 text-left hover:bg-paper-3", sel && "bg-paper-2 ring-1 ring-line-strong", (!c.enabled || typeHidden) && "opacity-55")}
                  >
                    <span className="grid h-[18px] w-[18px] shrink-0 place-items-center rounded-[5px] bg-stage" aria-hidden>
                      {c.effect !== "note-rings" ? <EffectIcon type={c.effect} size={18} /> : look ? <MotifGlyph preset={look.preset} color={look.color} size={12} /> : null}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12px] font-semibold text-ink">
                        {c.name}
                        {!c.enabled && <span className="ml-1.5 text-[10px] font-medium text-ink-3">Muted</span>}
                        {typeHidden && <span className="ml-1.5 text-[10px] font-medium text-ink-3">Hidden</span>}
                      </span>
                      <span className="tnum block truncate text-[10.5px] text-ink-3">
                        {posText(infoMap, c.start)} → {posText(infoMap, c.end)} · {effectDef(c.effect).name} · {effectDef(c.effect).target === "stage" ? "whole stage" : `${c.parts.length} ${c.parts.length === 1 ? "part" : "parts"}`}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {clips.length > 1 && <p className="text-[10.5px] leading-relaxed text-ink-3">Where two clips of the same effect overlap on a part, the one higher in the list wins. Different effects draw together.</p>}
      </PropSection>

      <PropSection title="Show on the stage" labelledBy="effects-shown-title">
        <Toggle size="sm" label="Show effects" checked={display.showMotifs !== false} onChange={(v) => useProject.getState().setShowMotifs(v)} />
        <EffectVisibility size="sm" className="pl-3" />
        <p className="text-[10.5px] leading-relaxed text-ink-3">
          {display.showMotifs === false ? "All effects are off." : "A hidden effect keeps its clips but isn’t drawn on the stage, in Preview or in the video."}
        </p>
      </PropSection>

    </div>
  );
}

/** The Editor panel's view of one effect clip (its `effect` context). */
export function EffectClipContext({ infoMap, clip }: { infoMap: InfoMap; clip: EffectClip }) {
  const display = useProject((s) => s.display);
  const clips = useMemo(() => display?.effectClips ?? [], [display?.effectClips]);
  const index = useMemo(() => buildClipRingIndex(infoMap, clips), [infoMap, clips]);
  return <ClipEditor key={clip.id} clip={clip} infoMap={infoMap} clipStyle={index.styles.get(clip.id)} index={index.styles} position={clips.findIndex((c) => c.id === clip.id)} count={clips.length} />;
}

function posText(infoMap: InfoMap, pos: ScorePos): string {
  if (pos.bar > infoMap.measures.length) return "end";
  const beat = Number.isInteger(pos.beat) ? pos.beat : pos.beat.toFixed(2).replace(/0+$/, "");
  return pos.beat === 1 ? `bar ${barNumber(infoMap, pos.bar)}` : `bar ${barNumber(infoMap, pos.bar)}, beat ${beat}`;
}

/* ------------------------------------------------------------------ */
/* One clip                                                             */
/* ------------------------------------------------------------------ */

function ClipEditor({
  clip,
  infoMap,
  clipStyle,
  index,
  position,
  count,
}: {
  clip: EffectClip;
  infoMap: InfoMap;
  clipStyle?: ResolvedMotifStyle;
  index: Map<string, ResolvedMotifStyle>;
  position: number;
  count: number;
}) {
  const { aligned } = useProjectTiming();
  const edit = (fn: (c: EffectClip) => EffectClip, merge?: string) => updateClip(clip.id, fn, merge ? { merge: `${merge}:${clip.id}` } : undefined);
  const seek = (t: number) => usePlayback.getState().seek(aligned.length > 0 ? scoreToRecordingTime(infoMap, aligned, t) : t);
  const play = () => {
    seek(clipSpan(infoMap, clip).start);
    const pb = usePlayback.getState();
    if (!pb.playing) pb.play();
  };
  const lastBar = infoMap.measures.length;
  const typeHidden = useProject((s) => (s.display?.hiddenEffects ?? []).includes(clip.effect));
  const effectName = effectDef(clip.effect).name;

  return (
    <div role="group" aria-label={`${clip.name} settings`}>
      <PropSection title={clip.name} detail={!clip.enabled ? "Muted" : typeHidden ? "Hidden" : undefined} labelledBy="clip-title">
        {typeHidden && (
          <p className="rounded-[var(--radius-sm)] bg-paper-3 px-2.5 py-2 text-[10.5px] leading-relaxed text-ink-2">
            Every {effectName.toLowerCase()} is hidden on the stage.{" "}
            <button type="button" className="font-semibold text-accent-3 hover:underline" onClick={() => useProject.getState().setEffectHidden(clip.effect, false)}>
              Show {effectName.toLowerCase()}
            </button>
          </p>
        )}
        <NameField clip={clip} />
        <Toggle size="sm" label="Show this clip" description="Off mutes the clip without deleting it." checked={clip.enabled} onChange={(enabled) => edit((c) => ({ ...c, enabled }))} />
        <div className="grid grid-cols-2 gap-2">
          <EditorButton onClick={play}>
            <Play size={12} aria-hidden />
            Play from start
          </EditorButton>
          <EditorButton onClick={() => duplicateClip(clip.id)}>
            <Copy size={12} aria-hidden />
            Duplicate
          </EditorButton>
          <EditorButton onClick={() => restackClip(clip.id, "up")} disabled={position >= count - 1} title="Wins over the clip above it where they overlap">
            <ArrowUp size={12} aria-hidden />
            Move up
          </EditorButton>
          <EditorButton onClick={() => restackClip(clip.id, "down")} disabled={position <= 0}>
            <ArrowDown size={12} aria-hidden />
            Move down
          </EditorButton>
        </div>
        <EditorButton className="w-full" onClick={() => removeClip(clip.id)}>
          <Trash2 size={12} aria-hidden />
          Delete clip
        </EditorButton>
      </PropSection>

      <PropSection title="Bars" labelledBy="clip-bars-title">
        <PosFields label="Start" idBase={`clip-start-${clip.id}`} pos={clip.start} lastBar={lastBar} beats={beatsPerBar(infoMap)} onCommit={(start) => edit((c) => ({ ...c, start }))} />
        <PosFields label="End" idBase={`clip-end-${clip.id}`} pos={clip.end} lastBar={lastBar + 1} beats={beatsPerBar(infoMap)} onCommit={(end) => edit((c) => ({ ...c, end }))} />
        <p className="text-[10.5px] leading-relaxed text-ink-3">The clip ends just before its end beat.</p>
      </PropSection>

      {effectDef(clip.effect).target === "parts" && <PartsPicker clip={clip} infoMap={infoMap} edit={edit} />}

      <PropSection title="Edges" labelledBy="clip-edges-title">
        <FadeSlider label="Fade in" value={clip.fadeIn} onChange={(fadeIn) => edit((c) => ({ ...c, fadeIn }), "fade-in")} />
        <FadeSlider label="Fade out" value={clip.fadeOut} onChange={(fadeOut) => edit((c) => ({ ...c, fadeOut }), "fade-out")} />
        <p className="text-[10.5px] leading-relaxed text-ink-3">0 s is a hard cut at the clip&rsquo;s edge. Reduced motion always cuts.</p>
      </PropSection>

      {clip.effect === "note-rings" && <NoteRingsSettings clip={clip} infoMap={infoMap} clipStyle={clipStyle} index={index} edit={edit as Edit<NoteRingsClip>} />}
      {clip.effect === "spotlight" && <SpotlightSettings clip={clip} edit={edit as Edit<SpotlightClip>} />}
      {clip.effect === "rhythm-line" && <RhythmLineSettings clip={clip} edit={edit as Edit<RhythmLineClip>} />}
      {clip.effect === "pitch-trail" && <PitchTrailSettings clip={clip} edit={edit as Edit<PitchTrailClip>} />}
      {clip.effect === "doubling-bands" && <DoublingBandsSettings clip={clip} infoMap={infoMap} edit={edit as Edit<DoublingBandsClip>} seek={seek} />}
    </div>
  );
}

type Edit<T> = (fn: (c: T) => T, merge?: string) => void;

/** Phrasing, look and per-part looks of a note-rings clip (ADR 0036). */
function NoteRingsSettings({
  clip,
  infoMap,
  clipStyle,
  index,
  edit,
}: {
  clip: NoteRingsClip;
  infoMap: InfoMap;
  clipStyle?: ResolvedMotifStyle;
  index: Map<string, ResolvedMotifStyle>;
  edit: Edit<NoteRingsClip>;
}) {
  return (
    <>
      <PropSection title="Phrasing" labelledBy="clip-phrasing-title">
        <div>
          <PropLabel id={`clip-gap-${clip.id}`} detail={`${clip.phrasing.gap.toFixed(1)} s`}>
            New ring after a rest of
          </PropLabel>
          <Slider
            value={clip.phrasing.gap}
            onChange={(gap) => edit((c) => ({ ...c, phrasing: { ...c.phrasing, gap: Math.round(gap * 10) / 10 } }), "gap")}
            min={PHRASE_GAP_RANGE.min}
            max={PHRASE_GAP_RANGE.max}
            step={0.1}
            ariaLabel="Rest that starts a new ring"
            formatValue={(v) => `${v.toFixed(1)} s`}
            className="h-5"
          />
        </div>
        <div>
          <PropLabel id={`clip-max-${clip.id}`} detail={`${clip.phrasing.maxNotes} notes`}>
            Most notes per ring
          </PropLabel>
          <Slider
            value={clip.phrasing.maxNotes}
            onChange={(maxNotes) => edit((c) => ({ ...c, phrasing: { ...c.phrasing, maxNotes: Math.round(maxNotes) } }), "max-notes")}
            min={PHRASE_NOTES_RANGE.min}
            max={PHRASE_NOTES_RANGE.max}
            step={1}
            ariaLabel="Most notes per ring"
            formatValue={(v) => `${Math.round(v)} notes`}
            className="h-5"
          />
        </div>
        <p className="text-[10.5px] leading-relaxed text-ink-3">Each ring holds one phrase of a part. Fewer notes per ring make the rings fill and burst more often.</p>
      </PropSection>

      <PropSection title="Look" labelledBy="clip-look-title">
        {clipStyle ? (
          <p className="tnum text-[10.5px] text-ink-3">
            Auto picks from the notes: {clipStyle.character.notesPerSec.toFixed(1)} notes/s · average leap {clipStyle.character.meanLeap.toFixed(1)} semitones
          </p>
        ) : (
          <p className="text-[10.5px] text-ink-3">Add parts that play inside the clip to see what Auto picks.</p>
        )}
        <LookFields
          idBase={`clip-look-${clip.id}`}
          look={clip.look}
          resolved={clipStyle}
          inherit={false}
          onChange={(patch, merge) => edit((c) => ({ ...c, look: cleanLook({ ...c.look, ...patch }) }), merge)}
        />
        <Toggle
          size="sm"
          label="Fade over other glows"
          description="Particles dim when they cross a part that's playing, so no part looks louder than written."
          checked={clip.fadeOverGlows}
          onChange={(fadeOverGlows) => edit((c) => ({ ...c, fadeOverGlows }))}
        />
        <Toggle
          size="sm"
          label="Meet on doublings"
          description="When 3 or more parts start a phrase together, the last hits fly to one point between them."
          checked={clip.meetOnDoublings}
          onChange={(meetOnDoublings) => edit((c) => ({ ...c, meetOnDoublings }))}
        />
      </PropSection>

      <PartOverrides clip={clip} infoMap={infoMap} clipStyle={clipStyle} index={index} edit={edit} />
    </>
  );
}

function NameField({ clip }: { clip: EffectClip }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    const name = draft?.trim();
    if (name && name !== clip.name) updateClip(clip.id, (c) => ({ ...c, name }));
    setDraft(null);
  };
  const id = `clip-name-${clip.id}`;
  return (
    <div>
      <PropLabel htmlFor={id} detail="Shown in the stage key">
        Name
      </PropLabel>
      <FieldBox>
        <input
          id={id}
          value={draft ?? clip.name}
          maxLength={MAX_CLIP_NAME}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
            if (e.key === "Escape") setDraft(null);
          }}
          className={bareInput}
        />
      </FieldBox>
    </div>
  );
}

/** Bar and beat fields; commit on Enter or blur. */
function PosFields({ label, idBase, pos, lastBar, beats, onCommit }: { label: string; idBase: string; pos: ScorePos; lastBar: number; beats: number; onCommit: (pos: ScorePos) => void }) {
  return (
    <div className="grid grid-cols-2 gap-2.5">
      <NumberField id={`${idBase}-bar`} label={`${label} bar`} value={pos.bar} min={1} max={lastBar} step={1} onCommit={(bar) => onCommit({ bar, beat: bar > lastBar - 1 && label === "End" ? 1 : pos.beat })} />
      <NumberField id={`${idBase}-beat`} label="Beat" value={pos.beat} min={1} max={beats + 0.999} step={0.25} onCommit={(beat) => onCommit({ ...pos, beat })} />
    </div>
  );
}

function NumberField({ id, label, value, min, max, step, onCommit }: { id: string; label: string; value: number; min: number; max: number; step: number; onCommit: (v: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? String(value);
  const commit = () => {
    const n = Number(shown);
    if (shown.trim() !== "" && Number.isFinite(n)) {
      const snapped = Math.round(n / step) * step;
      const v = Math.max(min, Math.min(max, snapped));
      if (v !== value) onCommit(Math.round(v * 1000) / 1000);
    }
    setDraft(null);
  };
  return (
    <div>
      <PropLabel htmlFor={id}>{label}</PropLabel>
      <FieldBox>
        <input
          id={id}
          inputMode="decimal"
          value={shown}
          onChange={(e) => setDraft(e.target.value.replace(/[^0-9.]/g, ""))}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
            if (e.key === "Escape") setDraft(null);
          }}
          className={cx(bareInput, "tnum")}
        />
      </FieldBox>
    </div>
  );
}

function FadeSlider({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  const text = (v: number) => (v <= 0 ? "Cut" : `${v.toFixed(2).replace(/0$/, "")} s`);
  return (
    <div>
      <PropLabel detail={text(value)}>{label}</PropLabel>
      <Slider value={value} onChange={(v) => onChange(Math.round(v * 20) / 20)} min={FADE_RANGE.min} max={FADE_RANGE.max} step={0.05} ariaLabel={label} formatValue={text} className="h-5" />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Parts                                                                */
/* ------------------------------------------------------------------ */

function PartsPicker({ clip, infoMap, edit }: { clip: EffectClip; infoMap: InfoMap; edit: (fn: (c: EffectClip) => EffectClip) => void }) {
  const display = useProject((s) => s.display);
  const chosen = new Set(clip.parts);
  const groups = useMemo(() => {
    const out = new Map<Section, InfoMap["instruments"]>();
    for (const inst of infoMap.instruments) {
      const section = display?.sections[inst.id] ?? inst.section;
      const list = out.get(section) ?? [];
      list.push(inst);
      out.set(section, list);
    }
    return SECTION_ORDER.filter((s) => out.has(s)).map((s) => ({ section: s, parts: out.get(s)! }));
  }, [infoMap, display?.sections]);
  const visible = new Set(display?.visibleParts ?? []);
  const setParts = (ids: Iterable<string>) => {
    const keep = new Set(ids);
    // keep infoMap order, so the list reads like the score
    edit((c) => ({ ...c, parts: infoMap.instruments.map((i) => i.id).filter((id) => keep.has(id)) }));
  };
  const toggle = (id: string, on: boolean) => {
    const next = new Set(chosen);
    if (on) next.add(id);
    else next.delete(id);
    setParts(next);
  };
  const playingHere = () => {
    const { start, end } = clipSpan(infoMap, clip);
    const ids = infoMap.instruments.filter((i) => i.notes.some((n) => n.duration > 0 && n.time >= start && n.time < end)).map((i) => i.id);
    setParts(ids);
  };

  return (
    <PropSection title="Parts" detail={`${clip.parts.length} of ${infoMap.instruments.length}`} labelledBy="clip-parts-title">
      <div className="flex gap-2">
        <EditorButton className="flex-1" onClick={playingHere}>
          Parts playing here
        </EditorButton>
        <EditorButton onClick={() => setParts([])} disabled={clip.parts.length === 0}>
          Clear
        </EditorButton>
      </div>
      <div className="max-h-72 space-y-2.5 overflow-y-auto scroll-thin pr-1">
        {groups.map(({ section, parts }) => {
          const all = parts.every((p) => chosen.has(p.id));
          return (
            <fieldset key={section}>
              <legend className="mb-1 flex w-full items-center justify-between text-[11px] font-semibold text-ink-2">
                {section}
                <button
                  type="button"
                  className="text-[10.5px] font-medium text-accent-3 hover:underline"
                  onClick={() => setParts(all ? clip.parts.filter((id) => !parts.some((p) => p.id === id)) : [...clip.parts, ...parts.map((p) => p.id)])}
                >
                  {all ? "None" : "All"}
                </button>
              </legend>
              <ul className="space-y-0.5">
                {parts.map((p) => (
                  <li key={p.id}>
                    <label className={cx("flex cursor-pointer items-center gap-2 rounded-[var(--radius-sm)] px-1 py-0.5 text-[11.5px] text-ink hover:bg-paper-3", !visible.has(p.id) && "text-ink-3")}>
                      <input type="checkbox" checked={chosen.has(p.id)} onChange={(e) => toggle(p.id, e.target.checked)} className="accent-[var(--color-accent)]" />
                      <span className="truncate">{p.name}</span>
                      {isNoteRings(clip) && clip.partLooks[p.id] && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" title="Has its own look" aria-label="has its own look" />}
                      {!visible.has(p.id) && <span className="ml-auto text-[10px]">Hidden</span>}
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
          );
        })}
      </div>
      <p className="text-[10.5px] leading-relaxed text-ink-3">Hidden parts never show the effect. Many parts at once can get busy; particles are capped so the stage stays readable.</p>
    </PropSection>
  );
}

/* ------------------------------------------------------------------ */
/* Look                                                                 */
/* ------------------------------------------------------------------ */

const REACH_LABELS: Record<MotifReach, string> = { close: "Close", medium: "Medium", broad: "Broad" };
const SAME = "same";

/** Drop auto / unset fields so the stored look stays small. */
function cleanLook(look: ClipLook): ClipLook {
  const out: ClipLook = {};
  for (const [k, v] of Object.entries(look)) if (v !== undefined && v !== "auto") (out as Record<string, unknown>)[k] = v;
  return out;
}

/**
 * Particles, effect, ring, beam, color, reach and intensity. On a clip each
 * starts on Auto; on a part override each starts on "Same as clip".
 */
function LookFields({
  idBase,
  look,
  resolved,
  inherit,
  onChange,
}: {
  idBase: string;
  look: ClipLook;
  /** what the stage uses now, for the Auto / Same labels */
  resolved?: ResolvedMotifStyle;
  inherit: boolean;
  onChange: (patch: Partial<ClipLook>, merge?: string) => void;
}) {
  const unset = inherit ? SAME : "auto";
  const unsetLabel = (what?: string) => (inherit ? `Same as clip${what ? ` (${what})` : ""}` : `Auto${what ? ` (${what})` : ""}`);
  const select = (field: string, label: string, value: string, options: Array<[string, string]>, onPick: (v: string) => void) => (
    <div>
      <PropLabel htmlFor={`${idBase}-${field}`}>{label}</PropLabel>
      <FieldBox className="pr-1.5">
        <select id={`${idBase}-${field}`} value={value} onChange={(e) => onPick(e.target.value)} className={cx(bareInput, "cursor-pointer")}>
          {options.map(([v, text]) => (
            <option key={v} value={v}>
              {text}
            </option>
          ))}
        </select>
      </FieldBox>
    </div>
  );
  const pick = <K extends keyof ClipLook>(key: K) => (v: string) => onChange({ [key]: v === unset || v === "auto" ? undefined : v } as Partial<ClipLook>);
  const accelerates = resolved ? resolved.startSpeed < 0.9 : false;

  return (
    <div className="space-y-2.5">
      <div className="grid grid-cols-2 gap-2">
        {select(
          "preset",
          "Particles",
          look.preset ?? unset,
          [[unset, unsetLabel(resolved && MOTIF_PRESET_LABELS[resolved.preset])], ...MOTIF_PARTICLE_PRESETS.map((p): [string, string] => [p, MOTIF_PRESET_LABELS[p]])],
          pick("preset"),
        )}
        {select("effect", "Effect", look.effect && look.effect !== "auto" ? look.effect : unset, [[unset, unsetLabel(resolved?.effect)], ["burst", "Burst on each note"], ["trail", "Trail behind the beam"]], pick("effect"))}
        {select("ring", "Ring", look.ring && look.ring !== "auto" ? look.ring : unset, [[unset, unsetLabel(resolved?.ring)], ["round", "Round"], ["corners", "Corner on each note"]], pick("ring"))}
        {select(
          "beam",
          "Beam",
          look.beam && look.beam !== "auto" ? look.beam : unset,
          [[unset, unsetLabel(resolved ? (accelerates ? "accelerates" : "steady") : undefined)], ["steady", "Steady"], ["accelerate", "Accelerate into each note"]],
          pick("beam"),
        )}
        {select(
          "reach",
          "Reach",
          look.reach ?? unset,
          [[unset, inherit ? unsetLabel(resolved && REACH_LABELS[resolved.reach]) : "Broad"], ...(["close", "medium", "broad"] as const).map((r): [string, string] => [r, REACH_LABELS[r]])],
          pick("reach"),
        )}
      </div>
      <div>
        <PropLabel id={`${idBase}-color-label`} detail={look.color ? undefined : inherit ? "Same as clip" : "Auto"}>
          Color
        </PropLabel>
        <div className="flex items-center gap-1.5" role="radiogroup" aria-labelledby={`${idBase}-color-label`}>
          {MOTIF_COLOR_IDS.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={look.color === c}
              aria-label={MOTIF_COLOR_LABELS[c]}
              title={MOTIF_COLOR_LABELS[c]}
              onClick={() => onChange({ color: look.color === c ? undefined : c })}
              className={cx(
                "focus-round h-6 w-6 rounded-full border-2 border-paper-2",
                look.color === c ? "ring-2 ring-ink" : resolved?.colorId === c ? "ring-1 ring-ink-3 ring-offset-1" : "ring-1 ring-line",
              )}
              style={{ background: MOTIF_COLORS[c] }}
            />
          ))}
          {look.color && (
            <button type="button" className="ml-1 text-[10.5px] text-accent-3 hover:underline" onClick={() => onChange({ color: undefined })}>
              {inherit ? "Same as clip" : "Auto"}
            </button>
          )}
        </div>
      </div>
      <div>
        <PropLabel detail={look.intensity !== undefined ? `${Math.round(look.intensity * 100)}%` : inherit ? "Same as clip" : "100%"}>Particle amount</PropLabel>
        <Slider
          value={look.intensity ?? resolved?.intensity ?? 1}
          onChange={(v) => onChange({ intensity: Math.round(v * 20) / 20 }, "intensity")}
          min={INTENSITY_RANGE.min}
          max={INTENSITY_RANGE.max}
          step={0.05}
          ariaLabel="Particle amount"
          formatValue={(v) => `${Math.round(v * 100)}%`}
          className="h-5"
        />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Per-part overrides                                                   */
/* ------------------------------------------------------------------ */

function PartOverrides({
  clip,
  infoMap,
  clipStyle,
  index,
  edit,
}: {
  clip: NoteRingsClip;
  infoMap: InfoMap;
  clipStyle?: ResolvedMotifStyle;
  index: Map<string, ResolvedMotifStyle>;
  edit: Edit<NoteRingsClip>;
}) {
  const names = useMemo(() => new Map(infoMap.instruments.map((i) => [i.id, i.name])), [infoMap]);
  const [partId, setPartId] = useState<string>(() => clip.parts.find((p) => clip.partLooks[p]) ?? clip.parts[0] ?? "");
  const current = clip.parts.includes(partId) ? partId : (clip.parts[0] ?? "");
  if (clip.parts.length === 0) return null;
  const look = clip.partLooks[current] ?? {};
  const overridden = Object.keys(clip.partLooks).filter((p) => clip.parts.includes(p));
  const setLook = (patch: Partial<ClipLook>, merge?: string) =>
    edit((c) => {
      const next = cleanLook({ ...(c.partLooks[current] ?? {}), ...patch });
      const partLooks = { ...c.partLooks };
      if (Object.keys(next).length === 0) delete partLooks[current];
      else partLooks[current] = next;
      return { ...c, partLooks };
    }, merge ? `${merge}:${current}` : undefined);

  return (
    <PropSection title="Per-part look" detail={overridden.length > 0 ? `${overridden.length} changed` : undefined} labelledBy="clip-part-look-title">
      <p className="text-[10.5px] leading-relaxed text-ink-3">Give one part of this clip its own look. Anything left on &ldquo;Same as clip&rdquo; follows the clip.</p>
      <div>
        <PropLabel htmlFor={`clip-part-${clip.id}`}>Part</PropLabel>
        <FieldBox className="pr-1.5">
          <select id={`clip-part-${clip.id}`} value={current} onChange={(e) => setPartId(e.target.value)} className={cx(bareInput, "cursor-pointer")}>
            {clip.parts.map((p) => (
              <option key={p} value={p}>
                {names.get(p) ?? p}
                {clip.partLooks[p] ? " •" : ""}
              </option>
            ))}
          </select>
        </FieldBox>
      </div>
      <LookFields idBase={`clip-part-look-${clip.id}-${current}`} look={look} resolved={index.get(`${clip.id}::${current}`) ?? clipStyle} inherit onChange={setLook} />
      <EditorButton
        className="w-full"
        disabled={!clip.partLooks[current]}
        onClick={() =>
          edit((c) => {
            const partLooks = { ...c.partLooks };
            delete partLooks[current];
            return { ...c, partLooks };
          })
        }
      >
        <RotateCcw size={12} aria-hidden />
        Same as clip
      </EditorButton>
    </PropSection>
  );
}
