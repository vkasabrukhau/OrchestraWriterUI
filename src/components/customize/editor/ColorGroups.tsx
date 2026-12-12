"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";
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
import { EditorButton, FieldBox, bareInput } from "@/components/editor/parts";
import { Blocks, Caption, Hint, Row, TextButton, rowPress } from "./fields";
import { PartChecklist, RuleRows, RuleStrip } from "./rules";

/** What a rule does, in a few words (the group rows use it). Depth of color is the written dynamic's channel (ADR 0048). */
export function ruleSummary(rule: ColorRule): string {
  const bits: string[] = [];
  if (rule.hue.by !== "none" && (rule.hue.spread > 0 || (rule.hue.low && rule.hue.low !== rule.hue.high))) bits.push(`hue by ${rule.hue.by}`);
  if (rule.saturation.by !== "none") bits.push(`saturation by ${rule.saturation.by}`);
  if (!brightnessIsDefault(rule.brightness)) bits.push(rule.brightness.by === "none" ? "fixed depth" : `depth by ${rule.brightness.by}`);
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
    <div className="space-y-1.5">
      <ul aria-label="Color groups" className="-mx-1.5">
        {groups.map((g) => {
          const n = counts.get(g.id) ?? 0;
          const summary = ruleSummary(g.rule);
          return (
            <li key={g.id}>
              <button type="button" onClick={() => open(g.id)} className="group/row flex h-8 w-full rounded-[var(--radius-sm)] px-1.5 text-left transition-colors duration-100 hover:bg-paper-3">
                <span className={cx("flex h-full min-w-0 flex-1 items-center gap-2.5", rowPress, n === 0 && "opacity-60")}>
                  <span className="w-8 shrink-0">
                    <RuleStrip rule={g.rule} base={g.rule.hue.base} compact />
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[12px] text-ink">{g.name}</span>
                  {summary && <span className="max-w-[45%] shrink-0 truncate text-[11px] text-ink-3">{summary}</span>}
                  <span className="tnum min-w-4 shrink-0 text-right text-[11px] text-ink-3">{n === 0 ? "empty" : n}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="flex items-center gap-1.5">
        <EditorButton onClick={create} disabled={groups.length >= MAX_GROUPS}>
          <Plus size={12} aria-hidden />
          New group
        </EditorButton>
        <Hint text="The parts of a color group share one color rule. Depth of color shows the written dynamic, pp to fff, unless a group’s rule says otherwise. To group parts: in Parts, choose Select, tick them, then Make a color group." />
        <TextButton onClick={() => useProject.getState().resetColors()} disabled={!custom} className="-mr-1.5 ml-auto">
          Reset all colors
        </TextButton>
      </div>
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
    <section aria-label="Color group" className="px-3 py-2.5">
      <Blocks>
        <div>
          <GroupName key={group.id} group={group} others={groups.filter((g) => g.id !== group.id).map((g) => g.name)} onCommit={(name) => p.renameGroup(group.id, name)} />
          <Caption
            detail={
              <TextButton onClick={() => setAdding((v) => !v)} aria-expanded={adding} className={cx("-mr-1.5", adding && "bg-accent-soft text-ink")}>
                {adding ? "Done adding" : "Add parts…"}
              </TextButton>
            }
          >
            {`Parts · ${members.length}`}
          </Caption>
          {members.length === 0 ? (
            <p className="pb-1 text-[12px] text-ink-3">No parts yet. Add some, or tick them in Parts → Select.</p>
          ) : (
            <div className="flex flex-wrap gap-1 pb-1">
              {shown.map((m) => {
                // a part can leave any group but its own section's
                const removable = !group.section || (display.sections[m.id] ?? m.section) !== group.section;
                return (
                  <span key={m.id} className={cx("flex h-6 items-center gap-0.5 rounded-full bg-paper-3 pl-2.5 text-[11.5px] text-ink", removable ? "pr-1" : "pr-2.5")}>
                    {m.name}
                    {removable && (
                      <button
                        type="button"
                        // back to its section's group (recreated if it was deleted)
                        onClick={() => p.ungroupParts([m.id])}
                        aria-label={`Remove ${m.name} from ${group.name}`}
                        className="press focus-round grid h-4 w-4 place-items-center rounded-full text-ink-3 hover:bg-paper-4 hover:text-ink"
                      >
                        <X size={10} aria-hidden />
                      </button>
                    )}
                  </span>
                );
              })}
              {members.length > 8 && (
                <TextButton onClick={() => setShowAll((v) => !v)} className="rounded-full">
                  {showAll ? "Fewer" : `+${members.length - 8}`}
                </TextButton>
              )}
            </div>
          )}
          {adding && (
            <div className="pt-1">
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
            </div>
          )}
        </div>

        <div role="region" aria-label="Color rule">
          <RuleRows idPrefix={`g-${group.id}`} rule={group.rule} fallback={group.rule} onChange={(r, merge) => p.setGroupRule(group.id, { ...group.rule, ...r } as ColorRule, merge ? { merge } : undefined)} otherBases={others} />
        </div>

        <div>
          <TextButton
            className="-ml-1.5"
            onClick={() => {
              p.deleteGroup(group.id);
              useCustomizeUi.getState().setContext({ kind: "global" });
            }}
          >
            {group.section ? `Delete group (its parts go back to ${group.section})` : "Delete group (its parts go back to their sections)"}
          </TextButton>
        </div>
      </Blocks>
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
  const id = `group-name-${group.id}`;
  return (
    <>
      <Row label="Name" htmlFor={id}>
        <FieldBox className="min-w-0 flex-1">
          <input
            id={id}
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
      </Row>
      {taken && (
        <p id={`group-name-taken-${group.id}`} role="status" className="pb-1 text-[11.5px] text-danger">
          Another group is called {taken}
        </p>
      )}
    </>
  );
}
