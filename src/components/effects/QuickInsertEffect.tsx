"use client";

import { useId, useMemo, useState } from "react";
import { Plus, Search } from "lucide-react";
import { Popover } from "radix-ui";
import type { InfoMap } from "@/shared/info-map";
import { EFFECTS, type EffectDef } from "@/lib/effects/registry";
import { flatEffects, searchEffects } from "@/lib/effects/search";
import { insertEffect } from "@/lib/store/effect-clips";
import { useEditor } from "@/lib/store/editor";
import { usePreferences } from "@/lib/store/preferences";
import { useProjectTiming } from "@/lib/store/useProjectTiming";
import { formatShortcut } from "@/lib/editor/commands";
import { cx } from "@/lib/utils/format";
import { Kbd } from "@/components/ui/Kbd";
import { ToolButton } from "@/components/editor/parts";
import { EffectIcon } from "./EffectIcon";

/**
 * Quick insert (ADR 0037): the `+` on the effects row, or E anywhere in the
 * editor, opens a search box over every effect. Type to filter, arrows to
 * move, Enter adds the effect at the playhead. Recently used effects come
 * first while the box is empty. The list is names only; the highlighted
 * effect's description is the line under it. Open state lives in the editor
 * store so the "Insert effect" command can open it after showing the Timeline.
 */
export function QuickInsertEffect({ infoMap }: { infoMap: InfoMap }) {
  const open = useEditor((s) => s.effectPicker);
  const setOpen = useEditor((s) => s.setEffectPicker);
  const recents = usePreferences((s) => s.recentEffects);
  const { clock } = useProjectTiming();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const groups = useMemo(() => searchEffects(query, recents), [query, recents]);
  const flat = useMemo(() => flatEffects(groups), [groups]);
  const listId = useId();
  const descriptionId = `${listId}-about`;
  const optionId = (i: number) => `${listId}-opt-${i}`;
  const current = Math.min(active, flat.length - 1);

  const change = (next: boolean) => {
    setOpen(next);
    if (!next) {
      setQuery("");
      setActive(0);
    }
  };

  const choose = (def: EffectDef) => {
    insertEffect(def.type, { at: Math.min(clock(), infoMap.duration) });
    change(false);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (flat.length === 0) return;
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((current + step + flat.length) % flat.length);
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      setActive(e.key === "Home" ? 0 : flat.length - 1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (flat[current]) choose(flat[current]);
    }
  };

  let index = -1;
  return (
    <Popover.Root open={open} onOpenChange={change}>
      <Popover.Trigger asChild>
        <ToolButton label="Insert effect" shortcut={formatShortcut({ key: "e" })} size="sm" quiet className="ml-auto data-[state=open]:bg-accent-soft data-[state=open]:text-ink">
          <Plus size={13} aria-hidden />
        </ToolButton>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="bottom"
          align="start"
          sideOffset={6}
          collisionPadding={8}
          aria-label="Insert effect"
          className="pop-in z-50 w-[300px] overflow-hidden rounded-[var(--radius)] bg-paper-2 text-ink shadow-lg ring-1 ring-line"
        >
          <div className="flex items-center gap-2 px-3">
            <Search size={13} className="shrink-0 text-ink-3" aria-hidden />
            <input
              autoFocus
              role="combobox"
              aria-expanded
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={flat.length > 0 ? optionId(current) : undefined}
              aria-label="Search effects"
              // what the box does stands in for a heading; the count is one hover away
              placeholder="Add an effect at the playhead"
              title={`${EFFECTS.length} ${EFFECTS.length === 1 ? "effect" : "effects"}. Enter adds the highlighted one at the playhead.`}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={onKeyDown}
              className="h-9.5 min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-ink-3 focus-visible:shadow-none!"
            />
          </div>
          <div id={listId} role="listbox" aria-label="Effects" className="scroll-thin max-h-[280px] overflow-y-auto border-t border-line p-1">
            {flat.length === 0 && <p className="px-2 py-2.5 text-[12px] text-ink-3">No effect matches &ldquo;{query.trim()}&rdquo;.</p>}
            {groups.map((g, gi) => (
              // a category is a hairline, not a heading: each row already says what the effect is drawn on
              <div key={g.label} role="group" aria-label={g.label} className={cx(gi > 0 && "mt-1 border-t border-line pt-1")}>
                {g.label === "Recent" && <div className="px-2 pb-0.5 pt-1 text-[11px] text-ink-3">{g.label}</div>}
                {g.effects.map((def) => {
                  index++;
                  const i = index;
                  return (
                    <div
                      key={`${g.label}-${def.type}`}
                      id={optionId(i)}
                      role="option"
                      aria-selected={i === current}
                      aria-describedby={i === current ? descriptionId : undefined}
                      onPointerMove={() => i !== current && setActive(i)}
                      onPointerDown={(e) => e.preventDefault()}
                      onClick={() => choose(def)}
                      className={cx("press flex h-8 cursor-default items-center gap-2.5 rounded-[var(--radius-sm)] px-2", i === current && "bg-paper-3")}
                    >
                      <EffectIcon type={def.type} size={20} />
                      <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-ink">{def.name}</span>
                      <span className="shrink-0 text-[11px] text-ink-3">{def.target === "parts" ? "Parts" : "Stage"}</span>
                      <span className={cx("shrink-0", i !== current && "invisible")} aria-hidden>
                        <Kbd>↵</Kbd>
                      </span>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
          {/* the list is names only; the highlighted effect is described here, in room kept for two lines */}
          {flat[current] && (
            <p id={descriptionId} className="min-h-[3.75em] border-t border-line px-3 py-2 text-[11.5px] leading-snug text-ink-3">
              {flat[current].description}
            </p>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
