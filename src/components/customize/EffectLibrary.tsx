"use client";

import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import type { InfoMap } from "@/shared/info-map";
import { EFFECT_DRAG_MIME, type EffectDef } from "@/lib/effects/registry";
import { searchEffects } from "@/lib/effects/search";
import { insertEffect, useClipUi } from "@/lib/store/effect-clips";
import { usePreferences } from "@/lib/store/preferences";
import { useProjectTiming } from "@/lib/store/useProjectTiming";
import { EffectIcon } from "@/components/effects/EffectIcon";
import { FieldBox, bareInput } from "@/components/editor/parts";

/**
 * The effect library (ADR 0037), at the top of the Effects section: every effect
 * by category, recently used first, with a search box. Click a card to add
 * the effect at the playhead, or drag it onto the effects row to add it at
 * that bar. Same registry and search as the quick-insert popover.
 */
export function EffectLibrary({ infoMap }: { infoMap: InfoMap }) {
  const recents = usePreferences((s) => s.recentEffects);
  const { clock } = useProjectTiming();
  const [query, setQuery] = useState("");
  const groups = useMemo(() => searchEffects(query, recents, { repeatRecents: true }), [query, recents]);

  const add = (def: EffectDef) => insertEffect(def.type, { at: Math.min(clock(), infoMap.duration) });

  return (
    <div className="space-y-3">
      <FieldBox>
        <Search size={12} className="shrink-0 text-ink-3" aria-hidden />
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search effects" aria-label="Search effects" className={bareInput} />
      </FieldBox>
      {groups.length === 0 && <p className="text-[11.5px] text-ink-3">No effect matches &ldquo;{query.trim()}&rdquo;.</p>}
      {groups.map((g) => (
        <section key={g.label} aria-label={g.label}>
          <h4 className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-ink-3">{g.label}</h4>
          <ul className="space-y-1">
            {g.effects.map((def) => (
              <li key={def.type}>
                <button
                  type="button"
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData(EFFECT_DRAG_MIME, def.type);
                    e.dataTransfer.setData("text/plain", def.name);
                    e.dataTransfer.effectAllowed = "copy";
                    useClipUi.getState().setDragging(def.type);
                  }}
                  onDragEnd={() => useClipUi.getState().setDragging(null)}
                  onClick={() => add(def)}
                  title={`Add ${def.name} at the playhead, or drag it onto the effects row`}
                  className="flex w-full cursor-grab items-start gap-2.5 rounded-[var(--radius-sm)] border border-line bg-paper-2 px-2 py-2 text-left hover:border-line-strong hover:bg-paper-3 active:cursor-grabbing"
                >
                  <EffectIcon type={def.type} size={26} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate text-[12px] font-semibold text-ink">{def.name}</span>
                      <span className="rounded-full border border-line px-1.5 text-[9.5px] text-ink-3">{def.target === "parts" ? "Parts" : "Stage"}</span>
                    </span>
                    <span className="block text-[10.5px] leading-snug text-ink-3">{def.description}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <p className="text-[10.5px] leading-relaxed text-ink-3">Click to add at the playhead, or drag onto the Effects row. Press E anywhere to search.</p>
    </div>
  );
}
