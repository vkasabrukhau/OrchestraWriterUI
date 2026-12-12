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
import { nextFreeName } from "@/lib/utils/names";
import { Dyn } from "@/components/music/Dyn";
import { EditorButton, FieldBox, ToolButton, bareInput } from "@/components/editor/parts";
import { toast } from "@/components/ui/toast";
import { groupsOf } from "@/lib/visualizer/scene";
import { TextButton, rowPress, tickBox } from "./fields";

/**
 * Every part of the score, grouped by section (ADR 0029): the way to find a
 * part by name, select it (also when it is hidden and so not on the stage),
 * and show or hide a part or a whole section. While playing, each row shows
 * the part's current written dynamic. In Select mode, ticked parts can be
 * made into a color group (ADR 0030).
 */
export function PartsList({ infoMap, display }: { infoMap: InfoMap; display: DisplaySettings }) {
  const [query, setQuery] = useState("");
  const groups = useMemo(() => partsListModel(infoMap, display, query), [infoMap, display, query]);
  const selectedId = useEditor((s) => s.selectedId);
  const { setVisible, setSectionVisible } = useProject.getState();
  const searchable = infoMap.instruments.length > PARTS_SEARCH_THRESHOLD;
  const total = infoMap.instruments.length;
  const hidden = total - display.visibleParts.length;
  const checked = useCustomizeUi((s) => s.checked);
  const selecting = checked !== null;
  const [naming, setNaming] = useState<string | null>(null);
  const tickMany = (ids: string[], on: boolean) => {
    const set = new Set(useCustomizeUi.getState().checked ?? []);
    for (const id of ids) {
      if (on) set.add(id);
      else set.delete(id);
    }
    useCustomizeUi.getState().setChecked(infoMap.instruments.map((i) => i.id).filter((x) => set.has(x)));
  };
  const tick = (id: string, on: boolean) => tickMany([id], on);
  const makeGroup = () => {
    const ids = checked ?? [];
    if (!ids.length) return;
    const { groups, groupOf } = groupsOf(infoMap, display);
    const from = [...new Set(ids.map((id) => groups.find((g) => g.id === groupOf[id])?.name).filter(Boolean))];
    const name = (naming ?? "").trim() || nextFreeName("Group", groups.map((g) => g.name));
    const id = useProject.getState().createGroup(name, ids);
    if (!id) return;
    const names = ids.map((x) => infoMap.instruments.find((i) => i.id === x)?.name).filter(Boolean);
    toast.success(`${name}: ${names.slice(0, 3).join(", ")}${names.length > 3 ? ` and ${names.length - 3} more` : ""}`, { description: `Moved from ${from.join(", ")}.` });
    setNaming(null);
    useCustomizeUi.getState().setChecked(null);
    useEditor.getState().select(null);
    useCustomizeUi.getState().setContext({ kind: "group", id });
  };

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
    <div className="space-y-1.5">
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
            <button type="button" onClick={() => setQuery("")} aria-label="Clear search" className="press -mr-1 grid h-5 w-5 shrink-0 place-items-center rounded-full text-ink-3 hover:bg-paper-4 hover:text-ink">
              <X size={12} aria-hidden />
            </button>
          )}
        </FieldBox>
      )}

      <div className="flex min-h-7 items-center gap-0.5 text-[12px]">
        <span aria-live="polite" className="min-w-0 flex-1 truncate text-ink-3">
          {selecting ? `${checked.length} ticked` : hidden === 0 ? `All ${total} parts shown` : `${hidden} of ${total} hidden`}
        </span>
        {!selecting && hidden > 0 && <TextButton onClick={showAll}>Show all</TextButton>}
        <TextButton
          onClick={() => {
            useCustomizeUi.getState().setChecked(selecting ? null : []);
            setNaming(null);
          }}
          aria-pressed={selecting}
          title={selecting ? undefined : "Tick parts to make a color group"}
          className={cx("-mr-1.5", selecting && "bg-accent-soft text-ink")}
        >
          {selecting ? "Done" : "Select"}
        </TextButton>
      </div>

      {selecting &&
        (naming !== null ? (
          <form
            className="flex items-center gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              makeGroup();
            }}
          >
            <FieldBox className="min-w-0 flex-1">
              <input
                autoFocus
                value={naming}
                onChange={(e) => setNaming(e.target.value.slice(0, 80))}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.stopPropagation();
                    setNaming(null);
                  }
                }}
                placeholder="Name, e.g. Melody"
                aria-label="New color group name"
                className={bareInput}
              />
            </FieldBox>
            <EditorButton type="submit" variant="primary">
              Create
            </EditorButton>
          </form>
        ) : checked.length === 0 ? (
          <p className="flex min-h-7 items-center text-[12px] text-ink-3">Tick parts to make a color group</p>
        ) : (
          <EditorButton variant="primary" className="w-full" onClick={() => setNaming("")}>
            {`Make a color group of ${checked.length}`}
          </EditorButton>
        ))}

      {groups.length === 0 && <p className="text-[12px] text-ink-3">No part matches “{query}”.</p>}

      <ul aria-label="Parts" className="-mx-1.5 space-y-1.5">
        {groups.map((g) => (
          <li key={g.section}>
            <div className="group/part flex h-7 items-center gap-2 pl-1.5 pr-0.5">
              {selecting && (
                <input
                  type="checkbox"
                  aria-label={`Tick all ${g.section}`}
                  checked={g.parts.every((p) => checked.includes(p.id))}
                  onChange={(e) => tickMany(g.parts.map((p) => p.id), e.target.checked)}
                  className={tickBox}
                />
              )}
              <span aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ background: sectionColor(display, g.section) }} />
              <h4 className="min-w-0 flex-1 truncate text-[12px] font-medium text-ink-2">{g.section}</h4>
              {g.shown < g.total && <span className="tnum shrink-0 text-[11px] text-ink-3">{`${g.shown} of ${g.total} shown`}</span>}
              {!selecting && <EyeButton visible={g.shown > 0} label={`${g.shown > 0 ? "Hide" : "Show"} all ${g.section}`} onClick={() => setSectionVisible(g.section, g.shown === 0)} />}
            </div>
            <ul aria-label={g.section}>
              {g.parts.map((p) => {
                const selected = selectedId === p.id;
                return (
                  <li key={p.id} className={cx("group/part flex h-7 items-center gap-1 rounded-[var(--radius-sm)] pr-0.5 transition-colors duration-100", selected ? "bg-accent-soft" : "hover:bg-paper-3")}>
                    {selecting && (
                      <input
                        type="checkbox"
                        aria-label={`Tick ${p.name}`}
                        checked={checked.includes(p.id)}
                        onChange={(e) => tick(p.id, e.target.checked)}
                        className={cx(tickBox, "ml-1.5")}
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => (selecting ? tick(p.id, !checked.includes(p.id)) : select(p.id))}
                      aria-current={selected || undefined}
                      className={cx("group/row flex h-full min-w-0 flex-1 rounded-[var(--radius-sm)] text-left", selecting ? "pl-1" : "pl-5.5")}
                    >
                      <span className={cx("flex h-full min-w-0 flex-1 items-center gap-2", rowPress)}>
                        <span aria-hidden className={cx("h-2 w-2 shrink-0 rounded-full", !p.visible && "opacity-30")} style={{ background: partColor(infoMap, display, p.id) }} />
                        <span className={cx("min-w-0 flex-1 truncate text-[12px]", p.visible ? "text-ink" : "text-ink-3 line-through decoration-ink-4")}>{p.name}</span>
                        {p.visible && <LiveDynamic id={p.id} />}
                        {!p.visible && <span className="sr-only">(hidden)</span>}
                      </span>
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

/**
 * Show or hide a part (or a section). A shown part's eye stays out of sight
 * until its row is under the pointer or the button has focus, so the column
 * reads as a list of what is hidden; a hidden part's closed eye always shows.
 */
function EyeButton({ visible, label, onClick }: { visible: boolean; label: string; onClick: () => void }) {
  return (
    <ToolButton
      label={label}
      size="sm"
      tipSide="left"
      onClick={onClick}
      className={cx(visible && "opacity-0 transition-opacity duration-100 focus-visible:opacity-100 group-hover/part:opacity-100 [@media(hover:none)]:opacity-100")}
    >
      {visible ? <Eye size={13} aria-hidden /> : <EyeOff size={13} aria-hidden className="text-ink-3" />}
    </ToolButton>
  );
}
