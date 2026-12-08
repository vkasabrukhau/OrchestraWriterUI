"use client";

import { useMemo } from "react";
import type { InfoMap } from "@/shared/info-map";
import { MIN_NOTES_RANGE, clipSpan, type DoublingBandsClip } from "@/shared/effect-clips";
import { useProject } from "@/lib/store/project";
import { BAND_KEY_COLOR, findDoublings, measureAtScoreTime, type DoublingRelation } from "@/lib/visualizer";
import { Slider } from "@/components/ui/Slider";
import { Toggle } from "@/components/ui/Toggle";
import { Segmented } from "@/components/ui/Segmented";
import { BandGlyph } from "@/components/visualizer/MotifKey";
import { PropLabel, PropSection } from "@/components/editor/parts";

/**
 * Settings for a doubling bands clip (ADR 0041): what counts as the same line,
 * how long a doubling must be, pulses, and the doublings
 * found inside the clip, so an empty result explains itself.
 */

type Edit<T> = (fn: (c: T) => T, merge?: string) => void;

const RELATION_TEXT: Record<DoublingRelation, string> = { unison: "unison", octave: "octaves", parallel: "parallel" };

export function DoublingBandsSettings({ clip, infoMap, edit, seek }: { clip: DoublingBandsClip; infoMap: InfoMap; edit: Edit<DoublingBandsClip>; seek: (scoreTime: number) => void }) {
  const display = useProject((s) => s.display);
  const visible = display?.visibleParts;
  const positions = display?.positions;
  const names = useMemo(() => new Map(infoMap.instruments.map((i) => [i.id, i.shortName || i.name])), [infoMap]);
  const found = useMemo(() => {
    const span = clipSpan(infoMap, clip);
    const shown = new Set(visible ?? []);
    const parts = (clip.parts.length > 0 ? clip.parts : (visible ?? [])).filter((p) => shown.has(p));
    if (parts.length < 2 || span.end <= span.start) return [];
    return findDoublings(infoMap, { parts, start: span.start, end: span.end, match: clip.match, minNotes: clip.minNotes, positions });
  }, [infoMap, clip, visible, positions]);
  const bar = (t: number) => measureAtScoreTime(infoMap, t);

  return (
    <>
      <PropSection title="Doubling bands" labelledBy="clip-bands-title">
        <p className="text-[10.5px] leading-relaxed text-ink-3">
          A band joins parts while they play the same line in the score. {clip.parts.length === 0 ? "With no parts chosen, every visible part is compared." : "Only the chosen parts are compared."}
        </p>
        <div>
          <PropLabel id={`clip-match-${clip.id}`}>Same line means</PropLabel>
          <Segmented
            size="sm"
            value={clip.match}
            onChange={(match) => edit((c) => ({ ...c, match }))}
            options={[
              { value: "unison", label: "Unison & octaves" },
              { value: "parallel", label: "Also parallel" },
            ]}
            ariaLabel="Same line means"
            className="w-full [&>*]:flex-1"
          />
          <p className="mt-1 text-[10.5px] leading-relaxed text-ink-3">
            {clip.match === "unison"
              ? "Same rhythm and the same notes, or the same notes in another octave."
              : "Also lines with the same rhythm and shape a steady distance apart, such as horns in thirds."}
          </p>
        </div>
        <div>
          <PropLabel detail={`${clip.minNotes} notes`}>Shortest doubling</PropLabel>
          <Slider
            value={clip.minNotes}
            onChange={(v) => edit((c) => ({ ...c, minNotes: Math.round(v) }), "min-notes")}
            min={MIN_NOTES_RANGE.min}
            max={MIN_NOTES_RANGE.max}
            step={1}
            ariaLabel="Shortest doubling"
            formatValue={(v) => `${Math.round(v)} notes`}
            className="h-5"
          />
        </div>
        <Toggle size="sm" label="Pulse on shared notes" description="A bead runs along the band each time the parts start a note together." checked={clip.pulses} onChange={(pulses) => edit((c) => ({ ...c, pulses }))} />
        <p className="text-[10.5px] leading-relaxed text-ink-3">
          Each band blends from one part&rsquo;s color to the other&rsquo;s. Solid: unison. Two strands: octaves. Dashed: parallel lines. Bands never change how bright a glow is.
        </p>
      </PropSection>

      <PropSection title="Found in this clip" detail={`${found.length}`} labelledBy="clip-bands-found-title">
        {found.length === 0 ? (
          <p className="text-[10.5px] leading-relaxed text-ink-3">No doublings among these parts here. Try more parts, a shorter doubling, or parallel lines.</p>
        ) : (
          <ul className="max-h-60 space-y-0.5 overflow-y-auto scroll-thin pr-1">
            {found.map((s, i) => {
              const kinds = [...new Set(s.edges.map((e) => e.relation))];
              const from = bar(s.start);
              const to = bar(Math.max(s.start, s.end - 1e-3));
              return (
                <li key={`${s.start}-${i}`}>
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 rounded-[var(--radius-sm)] px-1 py-0.5 text-left text-[11px] text-ink hover:bg-paper-3"
                    onClick={() => seek(s.start)}
                    title="Go there"
                  >
                    <span className="grid h-4 w-4 shrink-0 place-items-center rounded-[4px] bg-stage">
                      <BandGlyph kind={kinds[0]} color={BAND_KEY_COLOR} size={12} />
                    </span>
                    <span className="tnum shrink-0 text-ink-3">{from === to ? `Bar ${from}` : `Bars ${from}–${to}`}</span>
                    <span className="truncate">{s.parts.map((p) => names.get(p) ?? p).join(" · ")}</span>
                    <span className="ml-auto shrink-0 text-[10px] text-ink-3">{kinds.map((k) => RELATION_TEXT[k]).join(", ")}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </PropSection>
    </>
  );
}
