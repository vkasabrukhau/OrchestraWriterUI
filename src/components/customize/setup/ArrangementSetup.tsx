"use client";

import { sectionColorsOf } from "@/lib/visualizer/scene";
import { useGlowSources } from "@/lib/visualizer/glow/useGlowSources";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, CircleHelp } from "lucide-react";
import type { InfoMap } from "@/shared/info-map";
import type { DisplaySettings, PartPosition } from "@/shared/project-file";
import { ARRANGEMENT_PRESETS, type ArrangementPresetId } from "@/shared/arrangement";
import { SECTION_ORDER } from "@/shared/sections";
import { useProject } from "@/lib/store/project";
import { detectArrangement } from "@/lib/visualizer/arrangements";
import { cx } from "@/lib/utils/format";
import { Button } from "@/components/ui/Button";
import { Tooltip } from "@/components/ui/Tooltip";
import { useThumb } from "@/components/ui/useThumb";
import { ToolButton } from "@/components/editor/parts";
import { Stage } from "@/components/visualizer/Stage";

/**
 * Setup (ADR 0027; its only screen since the style chooser went, ADR 0055):
 * pick an instrument arrangement. One white card in
 * three regions (presets on top, the parts with their section color on the
 * left, the stage to drag them on) and Back / Confirm at the bottom. Colors
 * can't be changed here. How it works is behind the help button, so the
 * card holds no sentence (ADR 0048).
 *
 * Everything done here is one undo step: the store gesture opens on mount;
 * Confirm closes it (and marks setup done, outside the history), Back or
 * leaving the page cancels it.
 */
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
  const presetsRef = useRef<HTMLDivElement>(null);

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
  // one raised thumb slides to the seating in use, as in `Segmented`
  const thumb = useThumb(presetsRef, '[aria-checked="true"]', `${active}/${ordered.map((p) => p.id).join("|")}`);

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

  const groups = useMemo(() => {
    const colors = sectionColorsOf(display);
    return SECTION_ORDER.map((section) => ({
      section,
      color: colors[section],
      parts: infoMap.instruments.filter((i) => (display.sections[i.id] ?? i.section) === section),
    })).filter((g) => g.parts.length > 0);
  }, [infoMap, display]);

  return (
    <div className="flex min-h-0 flex-1 p-3 md:p-4">
      <h1 className="sr-only">Choose an arrangement</h1>
      <div className="fade-up flex min-h-0 flex-1 flex-col overflow-hidden rounded-[20px] bg-paper-2 shadow-md">
        {/* top: presets, and how this screen works */}
        <div className="flex shrink-0 items-center gap-2 px-3 py-2.5">
          <div className="scroll-thin min-w-0 flex-1 overflow-x-auto">
            <div
              ref={presetsRef}
              role="radiogroup"
              aria-label="Arrangement"
              className="relative inline-flex items-center rounded-full bg-paper-3 p-0.5"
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
              {thumb && (
                <span
                  aria-hidden
                  className="pointer-events-none absolute bottom-0.5 top-0.5 rounded-full bg-paper-2 shadow-sm transition-[left,width] duration-300 ease-spring"
                  style={{ left: thumb.left, width: thumb.width }}
                />
              )}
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
                    "press focus-round relative z-10 h-7 shrink-0 whitespace-nowrap rounded-full px-3 text-[12px] font-medium",
                    // until the thumb is measured the seating in use carries its look
                    active === p.id ? (thumb ? "text-ink" : "bg-paper-2 text-ink shadow-sm") : "text-ink-3 hover:text-ink",
                  )}
                >
                  {p.name}
                  {p.id === suggested && <span className="ml-1.5 text-[11px] font-normal text-ink-3">Suggested</span>}
                </button>
              ))}
            </div>
          </div>
          <ToolButton label="Help" tip="Pick a seating, then drag any glow to move it. Colors and everything else can be changed after Confirm." quiet className="shrink-0">
            <CircleHelp size={15} aria-hidden />
          </ToolButton>
        </div>

        <div className="flex min-h-0 flex-1 flex-col-reverse lg:flex-row">
          {/* left: the parts, by section, with their color */}
          <ul aria-label="Parts" className="scroll-thin max-h-[30vh] shrink-0 overflow-y-auto px-1.5 pb-1 lg:max-h-none lg:w-[212px]">
            {groups.map((g, gi) => (
              <li key={g.section} className={cx(gi > 0 && "mt-2")}>
                <h3 className="px-2 pb-0.5 pt-1 text-[11px] font-normal text-ink-3">{g.section}</h3>
                <ul aria-label={g.section}>
                  {g.parts.map((p) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedId(selectedId === p.id ? null : p.id)}
                        aria-pressed={selectedId === p.id}
                        className={cx(
                          "press flex w-full items-center gap-2 rounded-[var(--radius-sm)] px-2 py-1 text-left text-[12.5px]",
                          selectedId === p.id ? "bg-paper-3 font-medium text-ink" : "text-ink-2 hover:bg-paper-3 hover:text-ink",
                        )}
                      >
                        <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: display.colors[p.id] ?? g.color }} />
                        <span className="truncate">{p.name}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>

          {/* main: drag parts where they should sit */}
          <div className="grid min-h-0 min-w-0 flex-1 place-items-center px-3 pb-1 lg:pl-1.5 lg:[container-type:size]">
            <div className="w-full lg:w-[min(100cqw,calc(100cqh*16/9))]">
              <Stage
                infoMap={infoMap}
                display={display}
                sources={sources}
                interactive
                selectedId={selectedId}
                onSelect={setSelectedId}
                onMove={(id, pos) => useProject.getState().setPosition(id, pos)}
                previewAll
                labelMode="parts"
                showDynamics={false}
                ariaLabel="Stage. Drag a part to move it."
              />
            </div>
          </div>
        </div>

        {/* bottom: Back left, Confirm right */}
        <div className="flex shrink-0 items-center justify-between px-3 py-2.5">
          <Tooltip label="Back" side="right">
            <Button variant="ghost" size="icon-sm" onClick={onBack} aria-label="Back">
              <ArrowLeft size={16} aria-hidden />
            </Button>
          </Tooltip>
          <Button size="sm" onClick={confirm}>
            Confirm
          </Button>
        </div>
      </div>
    </div>
  );
}
