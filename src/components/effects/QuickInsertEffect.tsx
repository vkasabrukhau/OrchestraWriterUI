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
import { EffectIcon } from "./EffectIcon";

/**
 * Quick insert (ADR 0029): the `+` on the effects row, or E anywhere in the
 * editor, opens a search box over every effect. Type to filter, arrows to
 * move, Enter adds the effect at the playhead. Recently used effects come
 * first while the box is empty. Open state lives in the editor store so the
 * "Insert effect" command can open it after showing the part lanes.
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
        <button
          type="button"
          aria-label="Insert effect"
          title={`Insert effect (${formatShortcut({ key: "e" })})`}
          className="ml-auto grid h-5.5 w-5.5 place-items-center rounded-[var(--radius-sm)] text-ink-3 hover:bg-paper-3 hover:text-ink data-[state=open]:bg-brass-soft data-[state=open]:text-brass-3"
        >
          <Plus size={13} aria-hidden />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="bottom"
          align="start"
          sideOffset={6}
          collisionPadding={8}
          aria-label="Insert effect"
          className="pop-in z-50 w-[300px] overflow-hidden rounded-[var(--radius)] border border-line bg-paper-2 text-ink shadow-lg"
        >
          <div className="flex items-center gap-2 border-b border-line px-2.5">
            <Search size={13} className="shrink-0 text-ink-3" aria-hidden />
            <input
              autoFocus
              role="combobox"
              aria-expanded
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={flat.length > 0 ? optionId(current) : undefined}
              aria-label="Search effects"
              placeholder="Search effects"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={onKeyDown}
              className="h-8.5 min-w-0 flex-1 bg-transparent text-[12.5px] text-ink outline-none placeholder:text-ink-4"
            />
          </div>
          <div id={listId} role="listbox" aria-label="Effects" className="scroll-thin max-h-[280px] overflow-y-auto p-1">
            {flat.length === 0 && <p className="px-2.5 py-3 text-[11.5px] text-ink-3">No effect matches &ldquo;{query.trim()}&rdquo;.</p>}
            {groups.map((g) => (
              <div key={g.label} role="group" aria-label={g.label}>
                {(groups.length > 1 || g.label === "Recent") && <div className="px-2 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wide text-ink-3">{g.label}</div>}
                {g.effects.map((def) => {
                  index++;
                  const i = index;
                  return (
                    <div
                      key={`${g.label}-${def.type}`}
                      id={optionId(i)}
                      role="option"
                      aria-selected={i === current}
                      onPointerMove={() => i !== current && setActive(i)}
                      onPointerDown={(e) => e.preventDefault()}
                      onClick={() => choose(def)}
                      className={cx("flex cursor-default items-start gap-2.5 rounded-[var(--radius-sm)] px-2 py-1.5", i === current && "bg-paper-3")}
                    >
                      <EffectIcon type={def.type} size={22} className="mt-0.5" />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className="truncate text-[12px] font-semibold text-ink">{def.name}</span>
                          <span className="rounded-full border border-line px-1.5 text-[9.5px] text-ink-3">{def.target === "parts" ? "Parts" : "Stage"}</span>
                        </span>
                        <span className="line-clamp-2 block text-[10.5px] leading-snug text-ink-3">{def.description}</span>
                      </span>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
          <p className="border-t border-line px-2.5 py-1.5 text-[10px] text-ink-3">
            Enter adds at the playhead · {EFFECTS.length} {EFFECTS.length === 1 ? "effect" : "effects"}
          </p>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
