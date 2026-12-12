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
import { FieldBox, bareInput } from "@/components/editor/parts";
import { Group, LinkButton, RuleRows, RuleStrip } from "./rules";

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
    const id = useProject.getState().createGroup(`Group ${groups.filter((g) => !g.section).length + 1}`, []);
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
  const p = useProject.getState();
  const others = groups.filter((g) => g.id !== group.id).map((g) => g.rule.hue.base);

  return (
    <section aria-label="Color group" className="space-y-4 px-3 py-2.5">
      <GroupName key={group.id} group={group} onCommit={(name) => p.renameGroup(group.id, name)} />

      <Group title={`Parts (${members.length})`}>
        <p className="text-[12px] leading-snug text-ink-2">
          {members.length === 0 ? "No parts yet." : members.slice(0, 6).map((m) => m.name).join(", ") + (members.length > 6 ? ` and ${members.length - 6} more` : "")}
        </p>
        {/* membership is edited in one place: the Parts list (ADR 0047) */}
        <LinkButton onClick={() => useCustomizeUi.getState().openSection("parts")}>Change which parts, in Parts &amp; positions</LinkButton>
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

function GroupName({ group, onCommit }: { group: ColorGroup; onCommit: (name: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null && draft.trim() && draft.trim() !== group.name) onCommit(draft);
    setDraft(null);
  };
  return (
    <label className="block space-y-1">
      <span className="text-[11.5px] font-medium text-ink-2">Name</span>
      <FieldBox>
        <input
          value={draft ?? group.name}
          onChange={(e) => setDraft(e.target.value.slice(0, 80))}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
            if (e.key === "Escape") {
              e.stopPropagation();
              setDraft(null);
            }
          }}
          aria-label="Group name"
          className={bareInput}
        />
      </FieldBox>
    </label>
  );
}
