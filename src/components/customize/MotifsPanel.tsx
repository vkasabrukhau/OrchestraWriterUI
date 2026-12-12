"use client";

import { useMemo, useState } from "react";
import { Check, LoaderCircle, Play, RotateCcw, Sparkles, Trash2, X } from "lucide-react";
import type { InfoMap } from "@/shared/info-map";
import { setMotifStatus, setOccurrenceStatus, renameMotif, MAX_NAME_LENGTH, type Motif, type MotifMap, type MotifOccurrence } from "@/shared/motifs";
import { useProject } from "@/lib/store/project";
import { useEditor } from "@/lib/store/editor";
import { useCustomizeUi } from "@/lib/store/customize-ui";
import { barAt } from "@/lib/score/navigation";
import { usePlayback } from "@/lib/store/playback";
import { scoreToRecordingTime, useProjectTiming } from "@/lib/store/useProjectTiming";
import { findMotifs, findSimilarToSelection, restoredStatus, useMotifUi, type LaneSelection } from "@/lib/store/motifs";
import { cx } from "@/lib/utils/format";
import { Slider } from "@/components/ui/Slider";
import { Toggle } from "@/components/ui/Toggle";
import { Segmented } from "@/components/ui/Segmented";
import { MotifGlyph } from "@/components/visualizer/MotifKey";
import {
  DEFAULT_MOTIF_EFFECTS,
  MOTIF_COLOR_IDS,
  MOTIF_COLOR_LABELS,
  MOTIF_COLORS,
  MOTIF_PARTICLE_PRESETS,
  MOTIF_PRESET_LABELS,
  type MotifEffects,
  type MotifReach,
  type MotifStyle,
} from "@/shared/motif-effects";
import { autoEffect, autoRing, motifCharacter, resolveMotifStyles, startSpeedFor, type ResolvedMotifStyle } from "@/lib/visualizer";
import { barNumber } from "@/components/music/bars";
import { EditorButton, FieldBox, PropLabel, PropSection, bareInput } from "@/components/editor/parts";

/**
 * The Motifs section of the Editor panel (ADR 0035, 0039): find recurring
 * motifs in the score, search for passages like a picked bar range, and keep,
 * rename or delete what was found. The open motif's passages are outlined on
 * the Timeline. Everything here reads the score only, never the recording.
 */
export function MotifsPanel({ infoMap }: { infoMap: InfoMap }) {
  const motifs = useProject((s) => s.motifs);
  const busy = useMotifUi((s) => s.busy);
  const error = useMotifUi((s) => s.error);
  const visible = motifs?.motifs.filter((m) => m.status !== "rejected") ?? [];
  const deleted = motifs?.motifs.filter((m) => m.status === "rejected") ?? [];
  const ranBefore = motifs?.motifs.some((m) => m.source === "auto") ?? false;
  const threshold = motifs?.params.threshold ?? 0.8;
  const { updateMotifs } = useProject.getState();
  const effects = useProject((s) => s.display?.motifEffects);
  const looks = useMemo(() => resolveMotifStyles(motifs, effects ?? DEFAULT_MOTIF_EFFECTS), [motifs, effects]);

  return (
    <div role="group" aria-label="Motifs">
      <p className="border-b border-line px-4 py-3 text-[11.5px] leading-relaxed text-ink-3">
        A motif is a short melody that comes back, often in other parts. They are found in the score&rsquo;s notes; the recording isn&rsquo;t used.
      </p>

      <PropSection title="Find motifs" detail={busy ? "Searching…" : undefined} labelledBy="motif-find-title">
        <EditorButton variant="primary" className="w-full" onClick={() => void findMotifs()} disabled={busy} aria-busy={busy}>
          {busy ? <LoaderCircle size={13} className="animate-spin" aria-hidden /> : <Sparkles size={13} aria-hidden />}
          {ranBefore ? "Find motifs again" : "Find motifs"}
        </EditorButton>
        <div>
          <PropLabel id="motif-match-label" detail={`${Math.round(threshold * 100)}%`}>
            Match closeness
          </PropLabel>
          <Slider
            value={threshold}
            onChange={(v) => updateMotifs((m) => ({ ...m, params: { ...m.params, threshold: Math.round(v * 100) / 100 } }))}
            min={0.6}
            max={1}
            step={0.05}
            ariaLabel="Match closeness"
            formatValue={(v) => `${Math.round(v * 100)}%`}
            className="h-5"
          />
          <p className="mt-1.5 text-[10.5px] leading-relaxed text-ink-3">Lower finds looser variations; 100% finds only exact returns (at any pitch or speed). Applies to the next search.</p>
        </div>
        {ranBefore && <p className="text-[10.5px] leading-relaxed text-ink-3">Searching again replaces suggestions you haven&rsquo;t reviewed. Kept and deleted motifs stay as they are.</p>}
      </PropSection>

      <FindSimilar infoMap={infoMap} />

      {error && (
        <p role="alert" className="flex items-start gap-2 border-b border-line bg-paper-3 px-4 py-2.5 text-[11.5px] text-ink">
          <span className="flex-1">{error}</span>
          <button type="button" className="text-ink-3 hover:text-ink" onClick={() => useMotifUi.getState().clearError()} aria-label="Dismiss">
            <X size={12} aria-hidden />
          </button>
        </p>
      )}

      <PropSection title="Motifs" detail={visible.length > 0 ? `${visible.filter((m) => m.status === "accepted").length} kept · ${visible.length} shown` : undefined} labelledBy="motif-list-title">
        {visible.length === 0 ? (
          <p className="text-[11.5px] leading-relaxed text-ink-3">No motifs yet. Use Find motifs, or pick bars and Find similar.</p>
        ) : (
          <ul className="-mx-1.5 space-y-1" aria-labelledby="motif-list-title">
            {visible.map((m) => (
              <MotifItem key={m.id} motif={m} infoMap={infoMap} look={looks.get(m.id)} />
            ))}
          </ul>
        )}
        <p className="text-[10.5px] leading-relaxed text-ink-3">Kept motifs are saved with the project and shown on the stage.</p>
      </PropSection>

      <StageEffects />

      {deleted.length > 0 && <DeletedMotifs motifs={deleted} />}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Find similar                                                         */
/* ------------------------------------------------------------------ */

function FindSimilar({ infoMap }: { infoMap: InfoMap }) {
  const selection = useMotifUi((s) => s.selection);
  const selectedPart = useEditor((s) => s.selectedId);
  // a passage marked on the Timeline (drag across bars on the ruler or the pitch map)
  const marked = useCustomizeUi((s) => s.range);
  const bars = infoMap.measures.length;
  const fallbackPart = selectedPart ?? infoMap.instruments[0]?.id ?? "";
  const sel: LaneSelection = selection ?? { partId: fallbackPart, fromBar: 1, toBar: Math.min(2, bars) };
  const edit = (patch: Partial<LaneSelection>) => {
    const next = { ...sel, ...patch };
    useMotifUi.setState({ selection: next, error: null });
  };
  const valid = sel.partId !== "" && sel.fromBar >= 1 && sel.toBar >= sel.fromBar && sel.toBar <= bars;

  return (
    <PropSection title="Find similar" labelledBy="motif-similar-title">
      <p className="text-[10.5px] leading-relaxed text-ink-3">
        Pick a passage in one part and find every place in the score that plays something like it. To pick bars on the Timeline, drag across them on the ruler, then use the marked bars.
      </p>
      <div>
        <PropLabel htmlFor="motif-part">Part</PropLabel>
        <FieldBox className="pr-1.5">
          <select id="motif-part" value={sel.partId} onChange={(e) => edit({ partId: e.target.value })} className={cx(bareInput, "cursor-pointer")}>
            {infoMap.instruments.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
              </option>
            ))}
          </select>
        </FieldBox>
      </div>
      <div className="grid grid-cols-2 gap-2.5">
        <BarField id="motif-from" label="From bar" value={sel.fromBar} max={bars} onCommit={(fromBar) => edit({ fromBar, toBar: Math.max(fromBar, sel.toBar) })} />
        <BarField id="motif-to" label="To bar" value={sel.toBar} max={bars} onCommit={(toBar) => edit({ toBar, fromBar: Math.min(toBar, sel.fromBar) })} />
      </div>
      <div className="flex gap-2">
        <EditorButton className="flex-1" variant="primary" disabled={!valid} onClick={() => findSimilarToSelection(sel)}>
          Find similar
        </EditorButton>
        {marked && (
          <EditorButton
            onClick={() => {
              const fromBar = barAt(infoMap.measures, marked.start);
              // the range ends on a bar line: its last bar is the one before
              const toBar = Math.max(fromBar, barAt(infoMap.measures, Math.max(marked.start, marked.end - 1e-3)));
              edit({ fromBar, toBar });
            }}
            title="Use the bars marked on the Timeline"
          >
            Use marked bars
          </EditorButton>
        )}
      </div>
    </PropSection>
  );
}

/** A bar number; commits on Enter or blur, clamped to 1…max. */
function BarField({ id, label, value, max, onCommit }: { id: string; label: string; value: number; max: number; onCommit: (v: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? String(value);
  const commit = () => {
    const n = Math.round(Number(shown));
    if (shown.trim() !== "" && Number.isFinite(n)) onCommit(Math.max(1, Math.min(max, n)));
    setDraft(null);
  };
  return (
    <div>
      <PropLabel htmlFor={id}>{label}</PropLabel>
      <FieldBox>
        <input
          id={id}
          inputMode="numeric"
          value={shown}
          onChange={(e) => setDraft(e.target.value.replace(/[^0-9]/g, ""))}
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

/* ------------------------------------------------------------------ */
/* One motif                                                            */
/* ------------------------------------------------------------------ */

interface Statement {
  id: string;
  occurrences: MotifOccurrence[];
  startTime: number;
  startMeasure: number;
  rejected: boolean;
}

function statementsOf(motif: Motif): Statement[] {
  const byId = new Map<string, MotifOccurrence[]>();
  for (const o of motif.occurrences) {
    const list = byId.get(o.statementId);
    if (list) list.push(o);
    else byId.set(o.statementId, [o]);
  }
  return [...byId.entries()].map(([id, occurrences]) => ({
    id,
    occurrences,
    startTime: Math.min(...occurrences.map((o) => o.startTime)),
    startMeasure: Math.min(...occurrences.map((o) => o.startMeasure)),
    rejected: occurrences.every((o) => o.status === "rejected"),
  }));
}

/** "Viola, Violoncello +2" */
function partsSummary(names: string[], max = 2): string {
  const unique = [...new Set(names)];
  return unique.length <= max ? unique.join(", ") : `${unique.slice(0, max).join(", ")} +${unique.length - max}`;
}

function MotifItem({ motif, infoMap, look }: { motif: Motif; infoMap: InfoMap; look?: ResolvedMotifStyle }) {
  const activeId = useMotifUi((s) => s.activeId);
  const active = activeId === motif.id;
  const names = useMemo(() => new Map(infoMap.instruments.map((i) => [i.id, i.name])), [infoMap]);
  const statements = useMemo(() => statementsOf(motif), [motif]);
  const live = statements.filter((s) => !s.rejected);
  const parts = live.flatMap((s) => s.occurrences.filter((o) => o.status !== "rejected").map((o) => names.get(o.partId) ?? o.partId));
  const { updateMotifs } = useProject.getState();
  const notes = motif.tokens.length + 1;
  const kept = motif.status === "accepted";

  return (
    <li className={cx("rounded-[var(--radius-sm)] border", active ? "border-line-strong bg-paper-2" : "border-transparent")}>
      <button
        type="button"
        onClick={() => useMotifUi.getState().setActive(active ? null : motif.id)}
        aria-expanded={active}
        className="flex w-full items-start gap-2 rounded-[var(--radius-sm)] px-1.5 py-1.5 text-left hover:bg-paper-3"
      >
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            {kept && look && (
              <span className="grid h-[18px] w-[18px] shrink-0 place-items-center rounded-[5px] bg-stage" aria-hidden>
                <MotifGlyph preset={look.preset} color={look.color} size={12} />
              </span>
            )}
            <span className="truncate text-[12px] font-semibold text-ink">{motif.name}</span>
            <span className={cx("shrink-0 rounded-full px-1.5 text-[10px] font-medium", kept ? "bg-accent-soft text-accent-3" : "border border-line text-ink-3")}>
              {kept ? "Kept" : "Suggested"}
            </span>
          </span>
          <span className="tnum mt-0.5 block truncate text-[10.5px] text-ink-3">
            {notes} notes · {live.length} {live.length === 1 ? "time" : "times"} · {partsSummary(parts)}
          </span>
        </span>
      </button>

      {active && (
        <div className="space-y-2.5 px-1.5 pb-2 pt-1">
          <RenameField motif={motif} />
          <div className="flex gap-2">
            {!kept && (
              <EditorButton className="flex-1" onClick={() => updateMotifs((m) => setMotifStatus(m, motif.id, "accepted"))}>
                <Check size={13} aria-hidden />
                Keep
              </EditorButton>
            )}
            <EditorButton
              className="flex-1"
              onClick={() => {
                updateMotifs((m) => setMotifStatus(m, motif.id, "rejected"));
                useMotifUi.getState().setActive(null);
              }}
            >
              <Trash2 size={13} aria-hidden />
              Delete
            </EditorButton>
          </div>
          {kept && look ? <MotifLook motif={motif} look={look} /> : <p className="text-[10.5px] text-ink-3">Keep it to show it on the stage.</p>}
          <StatementList motif={motif} statements={statements} names={names} infoMap={infoMap} />
        </div>
      )}
    </li>
  );
}

function RenameField({ motif }: { motif: Motif }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null && draft.trim() && draft.trim() !== motif.name) {
      useProject.getState().updateMotifs((m) => renameMotif(m, motif.id, draft));
    }
    setDraft(null);
  };
  const id = `motif-name-${motif.id}`;
  return (
    <div>
      <PropLabel htmlFor={id}>Name</PropLabel>
      <FieldBox>
        <input
          id={id}
          value={draft ?? motif.name}
          maxLength={MAX_NAME_LENGTH}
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

function StatementList({ motif, statements, names, infoMap }: { motif: Motif; statements: Statement[]; names: Map<string, string>; infoMap: InfoMap }) {
  const { aligned } = useProjectTiming();
  const seek = (scoreT: number) => usePlayback.getState().seek(aligned.length > 0 ? scoreToRecordingTime(infoMap, aligned, scoreT) : scoreT);
  const setAll = (map: MotifMap, s: Statement, status: MotifOccurrence["status"]) =>
    s.occurrences.reduce((acc, o) => setOccurrenceStatus(acc, motif.id, o.id, status), map);
  const { updateMotifs } = useProject.getState();

  return (
    <div>
      <p className="mb-1 text-[10.5px] text-ink-3">Where it plays · click to listen</p>
      <ul className="max-h-64 space-y-px overflow-y-auto scroll-thin" aria-label={`Where ${motif.name} plays`}>
        {statements.map((s) => {
          const sim = Math.round(Math.min(...s.occurrences.map((o) => o.similarity)) * 100);
          const parts = partsSummary(s.occurrences.map((o) => names.get(o.partId) ?? o.partId), 3);
          return (
            <li key={s.id} className={cx("group flex items-center gap-1 rounded-[var(--radius-sm)] hover:bg-paper-3", s.rejected && "opacity-50")}>
              <button type="button" className="flex min-w-0 flex-1 items-center gap-1.5 px-1 py-1 text-left text-[11px]" onClick={() => seek(s.startTime)} disabled={s.rejected}>
                <Play size={10} className="shrink-0 text-ink-3" aria-hidden />
                <span className="tnum w-12 shrink-0 text-ink-2">Bar {barNumber(infoMap, s.startMeasure)}</span>
                <span className={cx("min-w-0 flex-1 truncate text-ink", s.rejected && "line-through")}>{parts}</span>
                <span className="tnum shrink-0 text-[10px] text-ink-3" title="How closely it matches">
                  {sim}%
                </span>
              </button>
              <button
                type="button"
                className="grid h-5 w-5 shrink-0 place-items-center rounded-[var(--radius-sm)] text-ink-3 hover:bg-paper-2 hover:text-ink"
                onClick={() => updateMotifs((m) => setAll(m, s, s.rejected ? "suggested" : "rejected"))}
                aria-label={s.rejected ? `Put back bar ${barNumber(infoMap, s.startMeasure)}` : `Not this one: bar ${barNumber(infoMap, s.startMeasure)}`}
                title={s.rejected ? "Put back" : "Not this one"}
              >
                {s.rejected ? <RotateCcw size={11} aria-hidden /> : <X size={11} aria-hidden />}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function DeletedMotifs({ motifs }: { motifs: Motif[] }) {
  const [open, setOpen] = useState(false);
  const { updateMotifs } = useProject.getState();
  return (
    <section className="border-b border-line px-4 py-3 last:border-b-0" aria-label="Deleted motifs">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="text-[11.5px] font-semibold text-ink-2 hover:text-ink">
        Deleted ({motifs.length})
      </button>
      {open && (
        <>
          <p className="mt-1.5 text-[10.5px] leading-relaxed text-ink-3">Deleted motifs aren&rsquo;t suggested again.</p>
          <ul className="mt-2 space-y-1">
            {motifs.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-2 text-[11.5px]">
                <span className="truncate text-ink-2">{m.name}</span>
                <button type="button" className="inline-flex shrink-0 items-center gap-1 text-[11px] text-accent-3 hover:underline" onClick={() => updateMotifs((map) => setMotifStatus(map, m.id, restoredStatus(m)))}>
                  <RotateCcw size={10} aria-hidden />
                  Restore
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* How motifs look on the stage                                         */
/* ------------------------------------------------------------------ */

const REACH_OPTIONS: Array<{ value: MotifReach; label: string }> = [
  { value: "close", label: "Close" },
  { value: "medium", label: "Medium" },
  { value: "broad", label: "Broad" },
];

/** Settings for every motif on the stage: show or hide, how far particles fly, and motion. */
function StageEffects() {
  const display = useProject((s) => s.display);
  if (!display) return null;
  const effects: MotifEffects = display.motifEffects ?? DEFAULT_MOTIF_EFFECTS;
  const { setShowMotifs, setMotifEffects, setReducedMotion } = useProject.getState();
  const on = display.showMotifs !== false;
  return (
    <PropSection title="Motifs on the stage" labelledBy="motif-stage-title">
      <Toggle size="sm" label="Show motifs" description="A ring fills note by note around each part playing a kept motif, with particles on each note." checked={on} onChange={setShowMotifs} />
      {display.motifMode === "clips" && (
        <p className="rounded-[var(--radius-sm)] bg-paper-3 px-2.5 py-2 text-[10.5px] leading-relaxed text-ink-2">
          The stage is showing effect clips, so the settings below apply only when you switch back to kept motifs. Each clip has its own look in the{" "}
          <button type="button" className="font-semibold text-accent-3 hover:underline" onClick={() => useCustomizeUi.getState().openSection("effects")}>
            Effects section
          </button>
          .
        </p>
      )}
      <div className={cx("space-y-3", !on && "opacity-50")}>
        <div>
          <PropLabel id="motif-reach-label">Reach</PropLabel>
          <Segmented size="sm" value={effects.reach} onChange={(reach) => setMotifEffects((e) => ({ ...e, reach }))} options={REACH_OPTIONS} ariaLabel="How far particles fly" className="w-full [&>*]:flex-1" />
        </div>
        <Toggle
          size="sm"
          label="Fade over other glows"
          description="Particles dim when they cross a part that's playing, so no part looks louder than written."
          checked={effects.fadeOverGlows}
          onChange={(fadeOverGlows) => setMotifEffects((e) => ({ ...e, fadeOverGlows }))}
        />
        <Toggle
          size="sm"
          label="Meet on doublings"
          description="When 3 or more parts play the same passage, the last hits fly to one point between them and burst there."
          checked={effects.meetOnDoublings}
          onChange={(meetOnDoublings) => setMotifEffects((e) => ({ ...e, meetOnDoublings }))}
        />
        <Toggle
          size="sm"
          label="Reduced motion"
          description="No particles, beam or pulses; segments light on each note. Also makes glow fades instant."
          checked={display.reducedMotion}
          onChange={setReducedMotion}
        />
      </div>
    </PropSection>
  );
}

const EFFECT_LABEL = { burst: "burst", trail: "trail" } as const;
const RING_LABEL = { round: "round", corners: "corners" } as const;

/** One kept motif's look: particles, burst or trail, ring shape, beam, color. Every choice starts on Auto. */
function MotifLook({ motif, look }: { motif: Motif; look: ResolvedMotifStyle }) {
  const effects = useProject((s) => s.display?.motifEffects ?? DEFAULT_MOTIF_EFFECTS);
  const style: MotifStyle = effects.styles[motif.id] ?? {};
  const character = useMemo(() => motifCharacter(motif), [motif]);
  const setStyle = (patch: Partial<MotifStyle>) =>
    useProject.getState().setMotifEffects((e) => {
      const next: MotifStyle = { ...(e.styles[motif.id] ?? {}), ...patch };
      for (const k of Object.keys(next) as Array<keyof MotifStyle>) if (next[k] === undefined || next[k] === "auto") delete next[k];
      return { ...e, styles: { ...e.styles, [motif.id]: next } };
    });
  const accelerates = startSpeedFor("auto", character) < 0.9;
  const id = (field: string) => `motif-${field}-${motif.id}`;
  const select = (field: string, label: string, value: string, options: Array<[string, string]>, onChange: (v: string) => void) => (
    <div>
      <PropLabel htmlFor={id(field)}>{label}</PropLabel>
      <FieldBox className="pr-1.5">
        <select id={id(field)} value={value} onChange={(e) => onChange(e.target.value)} className={cx(bareInput, "cursor-pointer")}>
          {options.map(([v, text]) => (
            <option key={v} value={v}>
              {text}
            </option>
          ))}
        </select>
      </FieldBox>
    </div>
  );

  return (
    <div className="space-y-2.5 rounded-[var(--radius-sm)] border border-line px-2 py-2" role="group" aria-label={`How ${motif.name} looks on the stage`}>
      <p className="tnum text-[10.5px] text-ink-3">
        {character.notesPerSec.toFixed(1)} notes/s · average leap {character.meanLeap.toFixed(1)} semitones · energy {Math.round(character.energy * 100)}%
      </p>
      <div className="grid grid-cols-2 gap-2">
        {select("preset", "Particles", style.preset ?? "auto", [["auto", `Auto (${MOTIF_PRESET_LABELS[look.preset]})`], ...MOTIF_PARTICLE_PRESETS.map((p): [string, string] => [p, MOTIF_PRESET_LABELS[p]])], (v) =>
          setStyle({ preset: v === "auto" ? undefined : (v as MotifStyle["preset"]) }),
        )}
        {select("effect", "Effect", style.effect ?? "auto", [["auto", `Auto (${EFFECT_LABEL[autoEffect(character)]})`], ["burst", "Burst on each note"], ["trail", "Trail behind the beam"]], (v) =>
          setStyle({ effect: v as MotifStyle["effect"] }),
        )}
        {select("ring", "Ring", style.ring ?? "auto", [["auto", `Auto (${RING_LABEL[autoRing(character)]})`], ["round", "Round"], ["corners", "Corner on each note"]], (v) =>
          setStyle({ ring: v as MotifStyle["ring"] }),
        )}
        {select("beam", "Beam", style.beam ?? "auto", [["auto", `Auto (${accelerates ? "accelerates" : "steady"})`], ["steady", "Steady"], ["accelerate", "Accelerate into each note"]], (v) =>
          setStyle({ beam: v as MotifStyle["beam"] }),
        )}
      </div>
      <div>
        <PropLabel id={id("color-label")}>Color</PropLabel>
        <div className="flex gap-1.5" role="radiogroup" aria-labelledby={id("color-label")}>
          {MOTIF_COLOR_IDS.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={look.colorId === c}
              aria-label={MOTIF_COLOR_LABELS[c]}
              title={MOTIF_COLOR_LABELS[c]}
              onClick={() => setStyle({ color: c })}
              className={cx("focus-round h-6 w-6 rounded-full border-2 border-paper-2", look.colorId === c ? "ring-2 ring-ink" : "ring-1 ring-line")}
              style={{ background: MOTIF_COLORS[c] }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
