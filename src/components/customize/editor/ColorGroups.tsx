"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import type { InfoMap } from "@/shared/info-map";
import type { DisplaySettings } from "@/shared/project-file";
import { DEFAULT_SECTION_COLORS } from "@/shared/sections";
import { MAX_GROUPS, brightnessIsDefault, type ColorGroup, type ColorRule } from "@/shared/display";
import { groupsOf } from "@/lib/visualizer/scene";
import { useProject } from "@/lib/store/project";
import { useEditor } from "@/lib/store/editor";
import { useCustomizeUi } from "@/lib/store/customize-ui";
import { cx } from "@/lib/utils/format";
import { nextFreeName, sameName } from "@/lib/utils/names";
import { FieldBox, bareInput } from "@/components/editor/parts";
import { Group, LinkButton, PartChecklist, RuleRows, RuleStrip } from "./rules";

/** What a rule does, in a few words (the group rows and the legend use it). */
export function ruleSummary(rule: ColorRule): string {
  const bits: string[] = [];
  if (rule.hue.by !== "none" && (rule.hue.spread > 0 || (rule.hue.low && rule.hue.low !== rule.hue.high))) bits.push(`hue by ${rule.hue.by}`);
  if (rule.saturation.by !== "none") bits.push(`saturation by ${rule.saturation.by}`);
  if (!brightnessIsDefault(rule.brightness)) bits.push(rule.brightness.by === "none" ? "fixed brightness" : `brightness by ${rule.brightness.by}`);
  return bits.join(" · ");
}

/** Display → Color groups: every group with its colors; opening one edits it. */
export function ColorGroups({ infoMap, display }: { infoMap: InfoMap; display: DisplaySettings }) {
  const { groups, groupOf } = groupsOf(infoMap, display);
  const counts = new Map<string, number>();
  for (const g of Object.values(groupOf)) counts.set(g, (counts.get(g) ?? 0) + 1);
  const custom =
    Boolean(display.groups) ||
    Object.keys(display.colors).length > 0 ||
    Object.entries(display.sectionColors).some(([s, c]) => c.toLowerCase() !== DEFAULT_SECTION_COLORS[s as keyof typeof DEFAULT_SECTION_COLORS]?.toLowerCase());

  const open = (id: string) => {
    useEditor.getState().select(null);
    useCustomizeUi.getState().setContext({ kind: "group", id });
  };
  const create = () => {
    const id = useProject.getState().createGroup(nextFreeName("Group", groups.map((g) => g.name)), []);
    if (id) open(id);
  };

  return (
    <div className="space-y-2.5">
      <p className="text-[12px] leading-snug text-ink-2">Each color group shares a color rule. Brightness shows the written dynamic, from pp to fff, unless a group says otherwise.</p>
      <ul aria-label="Color groups" className="-mx-1.5 space-y-0.5">
        {groups.map((g) => {
          const n = counts.get(g.id) ?? 0;
          const summary = ruleSummary(g.rule);
          return (
            <li key={g.id}>
              <button
                type="button"
                onClick={() => open(g.id)}
                className={cx("focus-round flex w-full items-center gap-2 rounded-[var(--radius-sm)] px-1.5 py-1 text-left hover:bg-paper-2", n === 0 && "opacity-60")}
              >
                <span className="w-10 shrink-0">
                  <RuleStrip rule={g.rule} base={g.rule.hue.base} compact />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12px] text-ink">{g.name}</span>
                  {summary && <span className="block truncate text-[11.5px] text-ink-2">{summary}</span>}
                </span>
                <span className="tnum shrink-0 text-[11.5px] text-ink-2">{n === 0 ? "empty" : n}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={create}
          disabled={groups.length >= MAX_GROUPS}
          className="flex h-7 items-center gap-1 rounded-[var(--radius-sm)] border border-line-strong px-2 text-[12px] text-ink hover:bg-paper-3 disabled:opacity-50"
        >
          <Plus size={12} aria-hidden />
          New group
        </button>
        <LinkButton onClick={() => useProject.getState().resetColors()} disabled={!custom}>
          Reset all colors
        </LinkButton>
      </div>
      <p className="text-[11.5px] leading-snug text-ink-2">Tip: in Parts, choose Select, tick parts, then Make a color group.</p>
    </div>
  );
}

/** The Group context: name, members, the rule, delete. */
export function GroupContext({ infoMap, display, group }: { infoMap: InfoMap; display: DisplaySettings; group: ColorGroup }) {
  const { groups, groupOf } = groupsOf(infoMap, display);
  const members = infoMap.instruments.filter((i) => groupOf[i.id] === group.id);
  const [adding, setAdding] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const p = useProject.getState();
  const others = groups.filter((g) => g.id !== group.id).map((g) => g.rule.hue.base);
  const shown = showAll ? members : members.slice(0, 8);

  return (
    <section aria-label="Color group" className="space-y-4 px-3 py-2.5">
      <GroupName key={group.id} group={group} others={groups.filter((g) => g.id !== group.id).map((g) => g.name)} onCommit={(name) => p.renameGroup(group.id, name)} />

      <Group title={`Parts (${members.length})`}>
        {members.length === 0 ? (
          <p className="text-[12px] text-ink-2">No parts yet. Add some, or tick them in Parts → Select.</p>
        ) : (
          <div className="flex flex-wrap gap-1">
            {shown.map((m) => (
              <span key={m.id} className="flex h-6 items-center gap-1 rounded-full border border-line-strong pl-2 pr-1 text-[11.5px] text-ink">
                {m.name}
                {!group.section || (display.sections[m.id] ?? m.section) !== group.section ? (
                  <button
                    type="button"
                    // back to its section's group (recreated if it was deleted)
                    onClick={() => p.ungroupParts([m.id])}
                    aria-label={`Remove ${m.name} from ${group.name}`}
                    className="grid h-4 w-4 place-items-center rounded-full text-ink-3 hover:bg-paper-3 hover:text-ink"
                  >
                    ×
                  </button>
                ) : null}
              </span>
            ))}
            {members.length > 8 && (
              <button type="button" onClick={() => setShowAll((v) => !v)} className="h-6 rounded-full px-2 text-[11.5px] text-accent-3 hover:underline">
                {showAll ? "Fewer" : `+${members.length - 8}`}
              </button>
            )}
          </div>
        )}
        <LinkButton onClick={() => setAdding((v) => !v)}>{adding ? "Done adding" : "Add parts…"}</LinkButton>
        {adding && (
          <PartChecklist
            infoMap={infoMap}
            display={display}
            selected={members.map((m) => m.id)}
            onChange={(ids) => {
              const added = ids.filter((id) => groupOf[id] !== group.id);
              if (added.length) p.moveToGroup(added, group.id);
              // unticked parts go back to their section's group, in one step
              const removed = members.filter((m) => !ids.includes(m.id)).map((m) => m.id);
              if (removed.length) p.ungroupParts(removed);
            }}
          />
        )}
      </Group>

      <Group title="Color rule" region="Color rule">
        <RuleRows idPrefix={`g-${group.id}`} rule={group.rule} fallback={group.rule} onChange={(r, merge) => p.setGroupRule(group.id, { ...group.rule, ...r } as ColorRule, merge ? { merge } : undefined)} otherBases={others} />
      </Group>

      <div className="border-t border-line pt-2.5">
        <LinkButton
          onClick={() => {
            p.deleteGroup(group.id);
            useCustomizeUi.getState().setContext({ kind: "global" });
          }}
        >
          {group.section ? `Delete group (its parts go back to ${group.section})` : "Delete group (its parts go back to their sections)"}
        </LinkButton>
      </div>
    </section>
  );
}

function GroupName({ group, others, onCommit }: { group: ColorGroup; others: string[]; onCommit: (name: string) => boolean }) {
  const [draft, setDraft] = useState<string | null>(null);
  /** the name another group already has: kept out, and said why */
  const [taken, setTaken] = useState<string | null>(null);
  const commit = () => {
    const next = draft?.trim() ?? "";
    if (draft !== null && next && next !== group.name) {
      const clash = others.find((n) => sameName(n, next));
      if (clash || !onCommit(next)) setTaken(clash ?? next);
      else setTaken(null);
    }
    setDraft(null);
  };
  return (
    <label className="block space-y-1">
      <span className="text-[11.5px] font-medium text-ink-2">Name</span>
      <FieldBox>
        <input
          value={draft ?? group.name}
          onChange={(e) => {
            setDraft(e.target.value.slice(0, 80));
            setTaken(null);
          }}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
            if (e.key === "Escape") {
              e.stopPropagation();
              setDraft(null);
            }
          }}
          aria-label="Group name"
          aria-describedby={taken ? `group-name-taken-${group.id}` : undefined}
          className={bareInput}
        />
      </FieldBox>
      {taken && (
        <span id={`group-name-taken-${group.id}`} role="status" className="block text-[11.5px] text-ink-2">
          Another group is called {taken}
        </span>
      )}
    </label>
  );
}
