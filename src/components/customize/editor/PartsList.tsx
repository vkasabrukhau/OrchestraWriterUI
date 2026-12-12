"use client";

import { useMemo, useState } from "react";
import { ArrowRight, Eye, EyeOff, MoreHorizontal, Plus, Search, Undo2, X } from "lucide-react";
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
import { Menu, MenuItem, MenuLabel, MenuSeparator } from "@/components/ui/Menu";
import { groupsOf } from "@/lib/visualizer/scene";
import { MAX_GROUPS } from "@/shared/display";
import { TextButton, rowPress, tickBox } from "./fields";

/** drag payload type for a part row dragged onto a group */
const PART_DRAG_MIME = "application/x-ov-part";

/**
 * Every part of the score, grouped by color group (ADR 0029, 0030): a
 * section's own group, or one the user made. The way to find a part by name,
 * select it (also when it is hidden and so not on the stage), and show or
 * hide a part or a whole group. While playing, each row shows the part's
 * current written dynamic. A part's menu moves it to another group, makes a
 * new group of it, or takes it out of a group it was added to; a part can
 * also be dragged onto a group. In Select mode, ticked parts can be made
 * into a color group.
 */
export function PartsList({ infoMap, display }: { infoMap: InfoMap; display: DisplaySettings }) {
  const [query, setQuery] = useState("");
  const groups = useMemo(() => partsListModel(infoMap, display, query), [infoMap, display, query]);
  const selectedId = useEditor((s) => s.selectedId);
  const { setVisible, setPartsVisible } = useProject.getState();
  const resolved = groupsOf(infoMap, display);
  const [dropOn, setDropOn] = useState<string | null>(null);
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

  const nameOf = (id: string) => infoMap.instruments.find((i) => i.id === id)?.name ?? id;
  const groupName = (id: string) => resolved.groups.find((g) => g.id === id)?.name ?? "";
  const moveTo = (partId: string, groupId: string) => {
    if (resolved.groupOf[partId] === groupId) return;
    useProject.getState().moveToGroup([partId], groupId);
    toast.success(`${nameOf(partId)} moved to ${groupName(groupId)}`);
  };
  const ownGroup = (partId: string) => {
    const from = groupName(resolved.groupOf[partId]);
    const id = useProject.getState().createGroup(nameOf(partId), [partId]);
    if (!id) {
      toast.info(`There can be at most ${MAX_GROUPS} color groups.`);
      return;
    }
    toast.success(`${nameOf(partId)} has its own group`, { description: `Taken out of ${from}.` });
  };
  // out of a group it was added to: back to its section's own group
  const backToSection = (partId: string) => {
    useProject.getState().ungroupParts([partId]);
    toast.success(`${nameOf(partId)} is back in ${display.sections[partId] ?? infoMap.instruments.find((i) => i.id === partId)?.section}`);
  };
  const openGroup = (id: string) => {
    useEditor.getState().select(null);
    useCustomizeUi.getState().setContext({ kind: "group", id });
  };
  const newEmptyGroup = () => {
    const id = useProject.getState().createGroup(nextFreeName("Group", resolved.groups.map((g) => g.name)), []);
    if (id) openGroup(id);
    else toast.info(`There can be at most ${MAX_GROUPS} color groups.`);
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
        {!selecting && (
          <TextButton onClick={newEmptyGroup} disabled={resolved.groups.length >= MAX_GROUPS}>
            <Plus size={12} aria-hidden />
            New group
          </TextButton>
        )}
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
          <li
            key={g.id}
            className={cx("rounded-[var(--radius-sm)]", dropOn === g.id && "bg-accent-soft ring-1 ring-inset ring-accent")}
            onDragOver={(e) => {
              if (!Array.from(e.dataTransfer.types).includes(PART_DRAG_MIME)) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
              if (dropOn !== g.id) setDropOn(g.id);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropOn((cur) => (cur === g.id ? null : cur));
            }}
            onDrop={(e) => {
              const id = e.dataTransfer.getData(PART_DRAG_MIME);
              setDropOn(null);
              if (!id) return;
              e.preventDefault();
              moveTo(id, g.id);
            }}
          >
            <div className="group/part flex h-7 items-center gap-2 pl-1.5 pr-0.5">
              {selecting && (
                <input
                  type="checkbox"
                  aria-label={`Tick all ${g.name}`}
                  checked={g.parts.length > 0 && g.parts.every((p) => checked.includes(p.id))}
                  disabled={g.parts.length === 0}
                  onChange={(e) => tickMany(g.parts.map((p) => p.id), e.target.checked)}
                  className={tickBox}
                />
              )}
              <span aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ background: g.color }} />
              <button
                type="button"
                onClick={() => openGroup(g.id)}
                title={`Edit ${g.name}`}
                className="group/row flex h-full min-w-0 flex-1 items-center rounded-[var(--radius-sm)] text-left text-[12px] font-medium text-ink-2 hover:text-ink"
              >
                <span className={cx("min-w-0 truncate", rowPress)}>{g.name}</span>
              </button>
              {g.total === 0 ? <span className="shrink-0 text-[11px] text-ink-3">empty</span> : g.shown < g.total && <span className="tnum shrink-0 text-[11px] text-ink-3">{`${g.shown} of ${g.total} shown`}</span>}
              {!selecting && g.total > 0 && (
                <EyeButton
                  visible={g.shown > 0}
                  label={`${g.shown > 0 ? "Hide" : "Show"} all ${g.name}`}
                  onClick={() => setPartsVisible(infoMap.instruments.filter((i) => resolved.groupOf[i.id] === g.id).map((i) => i.id), g.shown === 0)}
                />
              )}
            </div>
            {g.total === 0 && <p className="pb-1 pl-5.5 pr-1.5 text-[11.5px] text-ink-3">Drag a part here, or use a part&rsquo;s ⋯ menu.</p>}
            <ul aria-label={g.name}>
              {g.parts.map((p) => {
                const selected = selectedId === p.id;
                return (
                  <li
                    key={p.id}
                    draggable={!selecting}
                    onDragStart={(e) => {
                      e.dataTransfer.setData(PART_DRAG_MIME, p.id);
                      e.dataTransfer.effectAllowed = "move";
                    }}
                    onDragEnd={() => setDropOn(null)}
                    className={cx("group/part flex h-7 items-center gap-1 rounded-[var(--radius-sm)] pr-0.5 transition-colors duration-100", selected ? "bg-accent-soft" : "hover:bg-paper-3")}
                  >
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
                    {!selecting && (
                      <PartMenu
                        name={p.name}
                        group={g}
                        others={resolved.groups.filter((x) => x.id !== g.id)}
                        canCreate={resolved.groups.length < MAX_GROUPS}
                        onMove={(to) => moveTo(p.id, to)}
                        onOwn={() => ownGroup(p.id)}
                        onRemove={() => backToSection(p.id)}
                      />
                    )}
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

/** A row's button that stays out of sight until the row (`group/part`) is under the pointer or the button has focus; always there without a pointer. */
const revealed = "opacity-0 transition-opacity duration-100 focus-visible:opacity-100 group-hover/part:opacity-100 [@media(hover:none)]:opacity-100";

/** A part's ⋯ menu: move it to another group, give it its own group, or take it out of a group it was added to. */
function PartMenu({
  name,
  group,
  others,
  canCreate,
  onMove,
  onOwn,
  onRemove,
}: {
  name: string;
  group: { name: string; section?: string; total: number };
  others: { id: string; name: string; section?: string; rule: { hue: { base: string } } }[];
  canCreate: boolean;
  onMove: (groupId: string) => void;
  onOwn: () => void;
  onRemove: () => void;
}) {
  const custom = !group.section;
  return (
    <Menu
      align="end"
      sideOffset={4}
      ariaLabel={`Group for ${name}`}
      trigger={
        // out of sight until its row is under the pointer, it has focus or its menu is open
        <ToolButton
          label={`Change ${name}'s group`}
          tip="Change group"
          size="sm"
          tipSide="left"
          quiet
          className={cx(revealed, "data-[state=open]:bg-accent-soft data-[state=open]:text-ink data-[state=open]:opacity-100")}
        >
          <MoreHorizontal size={13} aria-hidden />
        </ToolButton>
      }
    >
      {custom ? (
        <MenuItem icon={<Undo2 size={14} />} onSelect={onRemove}>
          Remove from {group.name}
        </MenuItem>
      ) : (
        <MenuItem icon={<X size={14} />} onSelect={onOwn} disabled={!canCreate || group.total <= 1}>
          Remove from {group.name}
        </MenuItem>
      )}
      {custom && (
        <MenuItem icon={<Plus size={14} />} onSelect={onOwn} disabled={!canCreate || group.total <= 1}>
          New group with {name}
        </MenuItem>
      )}
      {others.length > 0 && (
        <>
          <MenuSeparator />
          <MenuLabel>Move to</MenuLabel>
          {others.map((o) => (
            <MenuItem key={o.id} icon={<span className="block h-2.5 w-2.5 rounded-full" style={{ background: o.rule.hue.base }} />} onSelect={() => onMove(o.id)}>
              <span className="min-w-0 flex-1 truncate">{o.name}</span>
              <ArrowRight size={12} className="shrink-0 text-ink-3" aria-hidden />
            </MenuItem>
          ))}
        </>
      )}
    </Menu>
  );
}

/**
 * Show or hide a part (or a group). A shown part's eye stays out of sight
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
      className={cx(visible && revealed)}
    >
      {visible ? <Eye size={13} aria-hidden /> : <EyeOff size={13} aria-hidden className="text-ink-3" />}
    </ToolButton>
  );
}
