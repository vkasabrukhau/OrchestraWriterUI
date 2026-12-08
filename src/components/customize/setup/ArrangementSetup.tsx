"use client";

import { useGlowSources } from "@/lib/visualizer/glow/useGlowSources";
import { useEffect, useMemo, useRef, useState } from "react";
import type { InfoMap } from "@/shared/info-map";
import type { DisplaySettings, PartPosition } from "@/shared/project-file";
import { ARRANGEMENT_PRESETS, type ArrangementPresetId } from "@/shared/arrangement";
import { SECTIONS, SECTION_ORDER, type Section } from "@/shared/sections";
import { useProject } from "@/lib/store/project";
import { detectArrangement } from "@/lib/visualizer/arrangements";
import { cx } from "@/lib/utils/format";
import { Button } from "@/components/ui/Button";
import { Stage } from "@/components/visualizer/Stage";

/**
 * Setup step 2 (ADR 0027): pick an instrument arrangement. One white card in
 * three regions (presets on top, the parts by section on the
 * left, the stage to drag them on) and Back / Confirm at the bottom. Colors
 * can't be changed here.
 *
 * Everything done here is one undo step: the store gesture opens on mount;
 * Confirm closes it (and marks setup done, outside the history), Back or
 * leaving the page cancels it.
 */
/**
 * Arrangement is about where parts sit, so the stage here ignores colors:
 * every glow is drawn in this one neutral tint (the renderer needs a hex).
 */
const NEUTRAL_GLOW = "#e6dfcf";

export function ArrangementSetup({
  infoMap,
  display,
  fromEditor,
  onBack,
  onConfirm,
}: {
  infoMap: InfoMap;
  display: DisplaySettings;
  /** opened from the editor: offers "Original seating" (the positions it opened with) */
  fromEditor: boolean;
  onBack: () => void;
  onConfirm: () => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // the positions Arrangement opened with, for "Original seating"
  const [original] = useState<Record<string, PartPosition>>(() => display.positions);
  const sources = useGlowSources(infoMap);
  const suggested = useMemo(() => detectArrangement(infoMap.instruments, display.sections), [infoMap, display.sections]);
  const [active, setActive] = useState<ArrangementPresetId>(() => (fromEditor ? "original" : (display.layout?.preset ?? suggested)));
  const confirmed = useRef(false);

  useEffect(() => {
    const store = useProject.getState();
    store.beginGesture();
    // a first visit starts on the active preset's seating, inside the gesture so Back undoes it
    // (not when a refresh resumed it: the hash already says #arrangement and the seating is saved)
    if (!fromEditor && window.location.hash !== "#arrangement") store.applyArrangement(active, original);
    return () => {
      if (!confirmed.current) useProject.getState().cancelGesture();
    };
    // once, on open; the chip and the snapshot are read from the first render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const presets = ARRANGEMENT_PRESETS.filter((p) => p.id !== "original" || fromEditor);
  // the current seating (from the editor), then the suggestion, then the rest
  const rank = (id: ArrangementPresetId) => (id === "original" ? 2 : id === suggested ? 1 : 0);
  const ordered = [...presets].sort((a, b) => rank(b.id) - rank(a.id));

  const pick = (id: ArrangementPresetId) => {
    setActive(id);
    useProject.getState().applyArrangement(id, original);
  };

  const confirm = () => {
    confirmed.current = true;
    const store = useProject.getState();
    store.endGesture();
    // "Original seating" keeps the preset that seated the parts, so Reset still goes back to it
    store.finishSetup(active === "original" ? {} : { style: "standard", preset: active });
    onConfirm();
  };

  const groups = useMemo(
    () =>
      SECTION_ORDER.map((section) => ({
        section,
        parts: infoMap.instruments.filter((i) => (display.sections[i.id] ?? i.section) === section),
      })).filter((g) => g.parts.length > 0),
    [infoMap, display.sections],
  );

  // the stage's copy of the display: same seats, every color neutral (only for drawing; edits go to the real display)
  const neutral = useMemo<DisplaySettings>(
    () => ({ ...display, colors: {}, sectionColors: Object.fromEntries(SECTIONS.map((s) => [s, NEUTRAL_GLOW])) as Record<Section, string> }),
    [display],
  );

  return (
    <div className="flex min-h-0 flex-1 p-3 md:p-4">
      <h1 className="sr-only">Choose an arrangement</h1>
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[20px] bg-card shadow-lg">
        {/* top: presets only */}
        <div
          role="radiogroup"
          aria-label="Arrangement"
          className="scroll-thin flex shrink-0 items-center gap-1 overflow-x-auto border-b border-line px-2.5 py-2"
          onKeyDown={(e) => {
            // one Tab stop; arrows move between presets, as in any radio group
            const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
            if (!step) return;
            e.preventDefault();
            const i = ordered.findIndex((p) => p.id === active);
            const next = ordered[(i + step + ordered.length) % ordered.length];
            pick(next.id);
            e.currentTarget.querySelector<HTMLElement>(`[data-preset="${next.id}"]`)?.focus();
          }}
        >
          {ordered.map((p) => (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={active === p.id}
              tabIndex={active === p.id ? 0 : -1}
              onClick={() => pick(p.id)}
              data-preset={p.id}
              className={cx(
                "focus-round relative shrink-0 rounded-full px-3 py-1 text-[12px] font-medium transition-colors",
                active === p.id ? "bg-ink text-paper" : "text-ink-2 hover:bg-paper-3 hover:text-ink",
              )}
            >
              {p.name}
              {p.id === suggested && <span className={cx("ml-1.5 text-[11.5px] font-normal", active === p.id ? "text-paper/75" : "text-brass-3")}>Suggested</span>}
            </button>
          ))}
        </div>
        <p className="shrink-0 border-b border-line px-3.5 py-1.5 text-[12px] text-ink-2">Pick a seating, then drag any glow to move it. Colors and everything else can be changed after Confirm.</p>

        <div className="flex min-h-0 flex-1 flex-col-reverse lg:flex-row">
          {/* left: the parts, by section */}
          <ul aria-label="Parts" className="scroll-thin max-h-[30vh] shrink-0 overflow-y-auto border-t border-line py-1.5 lg:max-h-none lg:w-[220px] lg:border-r lg:border-t-0">
            {groups.map((g, gi) => (
              <li key={g.section} className={cx(gi > 0 && "mt-1.5 border-t border-line pt-1.5")}>
                <h3 className="px-3 pb-0.5 pt-1 text-[11.5px] font-semibold text-ink-2">{g.section}</h3>
                <ul aria-label={g.section}>
                  {g.parts.map((p) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedId(selectedId === p.id ? null : p.id)}
                        aria-pressed={selectedId === p.id}
                        className={cx(
                          "flex w-full items-center gap-2 px-3 py-1 text-left text-[12px]",
                          selectedId === p.id ? "bg-paper-3 text-ink" : "text-ink-2 hover:bg-paper-2 hover:text-ink",
                        )}
                      >
                        <span className="truncate">{p.name}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>

          {/* main: drag parts where they should sit */}
          <div className="grid min-h-0 min-w-0 flex-1 place-items-center p-3 lg:[container-type:size]">
            <div className="w-full lg:w-[min(100cqw,calc(100cqh*16/9))]">
              <Stage
                infoMap={infoMap}
                display={neutral}
                sources={sources}
                interactive
                selectedId={selectedId}
                onSelect={setSelectedId}
                onMove={(id, pos) => useProject.getState().setPosition(id, pos)}
                previewAll
                showLegend={false}
                labelMode="parts"
                showDynamics={false}
                ariaLabel="Stage. Drag a part to move it."
                className="rounded-[10px]"
              />
            </div>
          </div>
        </div>

        {/* bottom: Back left, Confirm right */}
        <div className="flex shrink-0 items-center justify-between border-t border-line px-3 py-2.5">
          <Button variant="ghost" size="sm" onClick={onBack}>
            Back
          </Button>
          <Button size="sm" onClick={confirm}>
            Confirm
          </Button>
        </div>
      </div>
    </div>
  );
}
