"use client";

import { sectionColor } from "@/lib/visualizer/scene";
import { useMemo, useState } from "react";
import { Eye, EyeOff, Search, X } from "lucide-react";
import type { InfoMap } from "@/shared/info-map";
import type { DisplaySettings } from "@/shared/project-file";
import { partColor } from "@/lib/visualizer";
import { useProject } from "@/lib/store/project";
import { useEditor, usePartActivity } from "@/lib/store/editor";
import { useCustomizeUi } from "@/lib/store/customize-ui";
import { PARTS_SEARCH_THRESHOLD, partsListModel } from "@/lib/editor/parts-list";
import { cx } from "@/lib/utils/format";
import { Dyn } from "@/components/music/Dyn";
import { FieldBox, bareInput } from "@/components/editor/parts";

/**
 * Every part of the score, grouped by section (ADR 0029): the way to find a
 * part by name, select it (also when it is hidden and so not on the stage),
 * and show or hide a part or a whole section. While playing, each row shows
 * the part's current written dynamic.
 */
export function PartsList({ infoMap, display }: { infoMap: InfoMap; display: DisplaySettings }) {
  const [query, setQuery] = useState("");
  const groups = useMemo(() => partsListModel(infoMap, display, query), [infoMap, display, query]);
  const selectedId = useEditor((s) => s.selectedId);
  const { setVisible, setSectionVisible } = useProject.getState();
  const searchable = infoMap.instruments.length > PARTS_SEARCH_THRESHOLD;
  const total = infoMap.instruments.length;
  const hidden = total - display.visibleParts.length;

  const select = (id: string) => {
    useEditor.getState().select(id);
    useCustomizeUi.getState().setContext({ kind: "global" });
  };

  const showAll = () => {
    const s = useProject.getState();
    // one undo step for the whole batch
    s.beginGesture();
    infoMap.instruments.forEach((i) => s.setVisible(i.id, true));
    s.endGesture();
  };

  return (
    <div className="space-y-2">
      {searchable && (
        <FieldBox>
          <Search size={12} className="shrink-0 text-ink-3" aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && query) {
                e.stopPropagation();
                setQuery("");
              }
            }}
            placeholder="Find a part"
            aria-label="Find a part"
            className={cx(bareInput, "[&::-webkit-search-cancel-button]:hidden")}
          />
          {query && (
            <button type="button" onClick={() => setQuery("")} aria-label="Clear search" className="shrink-0 text-ink-3 hover:text-ink">
              <X size={12} aria-hidden />
            </button>
          )}
        </FieldBox>
      )}

      <div className="flex min-h-5 items-center justify-between text-[12px] text-ink-2">
        <span aria-live="polite">{hidden === 0 ? `All ${total} parts shown` : `${hidden} of ${total} hidden`}</span>
        {hidden > 0 && (
          <button type="button" onClick={showAll} className="font-medium text-brass-3 hover:underline">
            Show all
          </button>
        )}
      </div>

      {groups.length === 0 && <p className="text-[12px] text-ink-2">No part matches “{query}”.</p>}

      <ul aria-label="Parts" className="-mx-1.5 space-y-1.5">
        {groups.map((g) => (
          <li key={g.section}>
            <div className="flex h-7 items-center gap-1.5 px-1.5">
              <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: sectionColor(display, g.section) }} />
              <h4 className="min-w-0 flex-1 truncate text-[12px] font-semibold text-ink-2">{g.section}</h4>
              {g.shown < g.total && <span className="tnum shrink-0 text-[11.5px] text-ink-2">{`${g.shown} of ${g.total} shown`}</span>}
              <EyeButton visible={g.shown > 0} label={`${g.shown > 0 ? "Hide" : "Show"} all ${g.section}`} onClick={() => setSectionVisible(g.section, g.shown === 0)} />
            </div>
            <ul aria-label={g.section}>
              {g.parts.map((p) => {
                const selected = selectedId === p.id;
                return (
                  <li key={p.id} className={cx("flex h-7 items-center gap-1 rounded-[var(--radius-sm)] pr-1.5", selected ? "bg-paper-3" : "hover:bg-paper-2")}>
                    <button
                      type="button"
                      onClick={() => select(p.id)}
                      aria-current={selected || undefined}
                      className="focus-round flex h-full min-w-0 flex-1 items-center gap-2 rounded-[var(--radius-sm)] pl-5 text-left"
                    >
                      <span aria-hidden className={cx("h-2 w-2 shrink-0 rounded-full", !p.visible && "opacity-30")} style={{ background: partColor(infoMap, display, p.id) }} />
                      <span className={cx("min-w-0 flex-1 truncate text-[12px]", p.visible ? "text-ink" : "text-ink-3 line-through decoration-ink-4")}>{p.name}</span>
                      {p.visible && <LiveDynamic id={p.id} />}
                      {!p.visible && <span className="sr-only">(hidden)</span>}
                    </button>
                    <EyeButton visible={p.visible} label={`${p.visible ? "Hide" : "Show"} ${p.name}`} onClick={() => setVisible(p.id, !p.visible)} />
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The part's written dynamic now; its own subscription, so playback re-renders one row, not the list. */
function LiveDynamic({ id }: { id: string }) {
  const dyn = usePartActivity((s) => s.activity[id] ?? null);
  return dyn ? <Dyn value={dyn} size="sm" className="shrink-0 text-ink-2" /> : null;
}

function EyeButton({ visible, label, onClick }: { visible: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="focus-round grid h-6 w-6 shrink-0 place-items-center rounded-[var(--radius-sm)] text-ink-2 hover:bg-paper-3 hover:text-ink"
    >
      {visible ? <Eye size={13} aria-hidden /> : <EyeOff size={13} aria-hidden className="text-ink-3" />}
    </button>
  );
}
