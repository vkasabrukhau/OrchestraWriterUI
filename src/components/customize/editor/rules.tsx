"use client";

import { useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowLeftRight, Crosshair, Search } from "lucide-react";
import type { InfoMap } from "@/shared/info-map";
import type { DisplaySettings } from "@/shared/project-file";
import { SECTION_ORDER, type Section } from "@/shared/sections";
import { PULL_MAX, type BrightnessRow, type By, type ColorRule, type HueRow, type Pull, type SaturationRow, type Target } from "@/shared/display";
import { groupsOf } from "@/lib/visualizer/scene";
import { hueEnds, hueFromEnds, hueTurned, ruleStrip } from "@/lib/visualizer/glow/color-rule";
import { hueRangeOverlaps } from "@/lib/editor/group-colors";
import { useCustomizeUi, type PickTarget } from "@/lib/store/customize-ui";
import { cx } from "@/lib/utils/format";
import { Segmented } from "@/components/ui/Segmented";
import { Toggle } from "@/components/ui/Toggle";
import { EditorButton, FieldBox, bareInput } from "@/components/editor/parts";
import { Blocks, Caption, Row, SliderRow, Stack, SwitchRow, TextButton, segmentedFull, tickBox, underControls } from "./fields";
import { PaletteColor } from "./palette";

/* Pieces shared by the color groups, the whole-piece movement and transforms (ADR 0030). */

const pct = (v: number) => `${Math.round(v * 100)}%`;

// EditorPanel.tsx still imports these from here
export { Row };

/** A titled group of rows (the Stage section still uses it). */
export function Group({ title, region, children, hint }: { title: string; region?: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div role={region ? "region" : undefined} aria-label={region} className="space-y-1.5">
      <h3 className="text-[11px] font-medium text-ink-3">{title}</h3>
      {hint && <p className="text-[11.5px] leading-snug text-ink-3">{hint}</p>}
      {children}
    </div>
  );
}

const BY_LABEL: Record<By, string> = { none: "Nothing", pitch: "Pitch", instrument: "Instrument", dynamic: "Dynamic" };
const ENDS: Record<By, [string, string]> = { none: ["", ""], pitch: ["low", "high"], instrument: ["first part", "last part"], dynamic: ["pp", "fff"] };

function BySelect({ id, label, value, onChange, first = "Nothing" }: { id: string; label: string; value: By; onChange: (by: By) => void; first?: string }) {
  return (
    <FieldBox className="flex-1 pr-1.5">
      <select id={id} value={value} onChange={(e) => onChange(e.target.value as By)} aria-label={label} className={cx(bareInput, "cursor-pointer")}>
        {(["none", "pitch", "instrument", "dynamic"] as By[]).map((b) => (
          <option key={b} value={b}>
            {b === "none" ? first : BY_LABEL[b]}
          </option>
        ))}
      </select>
    </FieldBox>
  );
}

/** The colors a rule makes, end to end, with what the ends mean. */
export function RuleStrip({ rule, base, compact }: { rule: ColorRule; base: string; compact?: boolean }) {
  const by = rule.hue.by !== "none" ? rule.hue.by : rule.saturation.by;
  const colors = useMemo(() => (by === "none" ? [base] : ruleStrip(rule, base, 9)), [rule, base, by]);
  const [lo, hi] = ENDS[by];
  return (
    <div className="space-y-1" aria-hidden>
      {/* the hairline keeps a pale color's edge on the paper */}
      <div className={cx("flex overflow-hidden rounded-full ring-1 ring-line", compact ? "h-2.5" : "h-3")}>
        {colors.map((c, i) => (
          <span key={i} className="flex-1" style={{ background: c }} />
        ))}
      </div>
      {by !== "none" && !compact && (
        <div className="flex justify-between text-[11px] text-ink-3">
          <span>{lo}</span>
          <span>{hi}</span>
        </div>
      )}
    </div>
  );
}

/**
 * A hue range by its two ends (ADR 0034): the colors at the low and high end,
 * swap, and the long way round the color wheel. Picking an end turns a
 * ± spread into ends; "Use ± spread" goes back.
 */
function HueEnds({ idPrefix, hue, onChange }: { idPrefix: string; hue: HueRow; onChange: (h: HueRow, merge?: string) => void }) {
  const [low, high] = hueEnds(hue);
  const [lo, hi] = ENDS[hue.by];
  const ends = Boolean(hue.low && hue.high);
  return (
    <>
      <Row label={`At ${lo}`}>
        <PaletteColor value={low} onChange={(c) => onChange(hueFromEnds(hue, c, high), `${idPrefix}:hue-low`)} onPick={(c) => onChange(hueFromEnds(hue, c, high))} label={`Color at ${lo}`} />
      </Row>
      <Row label={`At ${hi}`}>
        <PaletteColor value={high} onChange={(c) => onChange(hueFromEnds(hue, low, c), `${idPrefix}:hue-high`)} onPick={(c) => onChange(hueFromEnds(hue, low, c))} label={`Color at ${hi}`} />
        <span className="ml-auto flex items-center">
          <TextButton onClick={() => onChange(hueFromEnds(hue, high, low))} className="-mr-1.5">
            <ArrowLeftRight size={12} aria-hidden />
            Swap ends
          </TextButton>
        </span>
      </Row>
      <SwitchRow
        label="Long way round"
        hint="The ends set the color; each part keeps its own shade, and depth still shows the dynamic. Long way round blends through the other side of the color wheel."
        checked={Boolean(hue.long)}
        onChange={(long) => onChange(hueFromEnds(hue, low, high, long))}
      />
      {ends && (
        <div className="flex min-h-7 items-center">
          <TextButton onClick={() => onChange({ base: hue.base, by: hue.by, spread: Math.min(180, Math.round(hue.spread / 5) * 5) })} className="-ml-1.5">
            Use ± spread
          </TextButton>
        </div>
      )}
    </>
  );
}

/**
 * The three rule rows (hue, saturation, depth). In a transform each row
 * may be left "as is" (`optional`): then it shows a switch and is missing from
 * the partial rule.
 */
export function RuleRows({
  idPrefix,
  rule,
  fallback,
  onChange,
  optional,
  otherBases = [],
}: {
  idPrefix: string;
  rule: Partial<ColorRule>;
  /** what an "as is" row starts from when switched on */
  fallback: ColorRule;
  onChange: (rule: Partial<ColorRule>, merge?: string) => void;
  optional?: boolean;
  otherBases?: string[];
}) {
  // a drag of the base color turns set ends from where it started, so they don't lose chroma step by step
  const turnFrom = useRef<{ row: HueRow; timer: ReturnType<typeof setTimeout> } | null>(null);
  const turnDrag = (h: HueRow, c: string): HueRow => {
    const from = turnFrom.current?.row ?? h;
    if (turnFrom.current) clearTimeout(turnFrom.current.timer);
    turnFrom.current = { row: from, timer: setTimeout(() => (turnFrom.current = null), 1000) };
    return hueTurned(from, c);
  };
  const set = <K extends keyof ColorRule>(key: K, row: ColorRule[K] | undefined, merge?: string) => {
    const next = { ...rule };
    if (row === undefined) delete next[key];
    else next[key] = row;
    onChange(next, merge);
  };
  /** the row's "as is" switch (transforms only); `name` is what it changes */
  const toggleRow = <K extends keyof ColorRule>(key: K, name: string) =>
    optional ? (
      <>
        {rule[key] === undefined && <span>As is</span>}
        <Toggle size="sm" checked={rule[key] !== undefined} onChange={(on) => set(key, on ? fallback[key] : undefined)} ariaLabel={`Change ${name}`} />
      </>
    ) : undefined;

  const hue: HueRow | undefined = rule.hue;
  const sat: SaturationRow | undefined = rule.saturation;
  const bri: BrightnessRow | undefined = rule.brightness;
  const full: ColorRule = { ...fallback, ...rule };
  const overlaps = hue ? hueRangeOverlaps(hue.base, hue.spread, otherBases) : false;
  const written = bri?.by === "dynamic" && bri.from === 0 && bri.to === 1;

  return (
    <Blocks>
      <div>
        {(hue || sat) && (
          <div className="pb-1.5">
            <RuleStrip rule={full} base={full.hue.base} />
          </div>
        )}
        <Caption detail={toggleRow("hue", "hue")}>Hue</Caption>
        {hue && (
          <>
            <Row label="Color">
              <PaletteColor value={hue.base} onChange={(c) => set("hue", turnDrag(hue, c), `${idPrefix}:hue-base`)} onPick={(c) => set("hue", hueTurned(hue, c))} label="Hue color" />
            </Row>
            <Row label="Varies by" htmlFor={`${idPrefix}-hue-by`}>
              <BySelect id={`${idPrefix}-hue-by`} label="Hue varies by" value={hue.by} onChange={(by) => set("hue", { ...hue, by, spread: by === "none" ? 0 : hue.spread || 30 })} />
            </Row>
            {hue.by !== "none" && <HueEnds idPrefix={idPrefix} hue={hue} onChange={(h, merge) => set("hue", h, merge)} />}
            {hue.by !== "none" && !(hue.low && hue.high) && (
              <SliderRow
                label="Spread"
                value={hue.spread}
                min={0}
                max={180}
                step={5}
                format={(v) => `±${Math.round(v)}°`}
                onChange={(spread, merge) => set("hue", { ...hue, spread }, merge ? `${idPrefix}:hue-spread` : undefined)}
                reset={30}
              />
            )}
            {(overlaps || hue.spread > 60) && (
              <p className="pt-1 text-[11.5px] leading-snug text-ink-3">
                {overlaps ? "This range reaches another group's color, so the two can be hard to tell apart when many parts play." : "Wide spreads make a group harder to pick out."}
              </p>
            )}
          </>
        )}
      </div>

      <div>
        <Caption detail={toggleRow("saturation", "saturation")}>Saturation</Caption>
        {sat && (
          <>
            <Row label="Varies by" htmlFor={`${idPrefix}-sat-by`}>
              <BySelect id={`${idPrefix}-sat-by`} label="Saturation varies by" value={sat.by} onChange={(by) => set("saturation", { ...sat, by, from: by === "none" ? sat.base : 0.4, to: by === "none" ? sat.base : 1 })} />
            </Row>
            {sat.by === "none" ? (
              <SliderRow label="Amount" value={sat.base} min={0} max={1.5} step={0.05} format={pct} onChange={(v, merge) => set("saturation", { ...sat, base: v, from: v, to: v }, merge ? `${idPrefix}:sat` : undefined)} reset={1} />
            ) : (
              <>
                <SliderRow label={`At ${ENDS[sat.by][0]}`} value={sat.from} min={0} max={1.5} step={0.05} format={pct} onChange={(v, merge) => set("saturation", { ...sat, from: v }, merge ? `${idPrefix}:sat-from` : undefined)} />
                <SliderRow label={`At ${ENDS[sat.by][1]}`} value={sat.to} min={0} max={1.5} step={0.05} format={pct} onChange={(v, merge) => set("saturation", { ...sat, to: v }, merge ? `${idPrefix}:sat-to` : undefined)} />
              </>
            )}
          </>
        )}
      </div>

      <div>
        {/* the stage shows the written dynamic as depth of color (ADR 0048); the saved row is still `brightness` */}
        <Caption detail={toggleRow("brightness", "depth")}>Depth</Caption>
        {bri && (
          <>
            <Row label="Follows" hint={written ? "The written dynamic, pp to fff, as in the score: the louder, the deeper the color." : undefined} htmlFor={`${idPrefix}-bri-by`}>
              <BySelect
                id={`${idPrefix}-bri-by`}
                label="Depth follows"
                first="Fixed"
                value={bri.by}
                onChange={(by) => set("brightness", by === "dynamic" ? { by, from: 0, to: 1 } : by === "none" ? { by, from: 0.6, to: 0.6 } : { by, from: 0.2, to: 1 })}
              />
            </Row>
            {written ? null : bri.by === "none" ? (
              <SliderRow label="Level" value={bri.to} min={0} max={1} step={0.05} format={pct} onChange={(v, merge) => set("brightness", { ...bri, from: v, to: v }, merge ? `${idPrefix}:bri` : undefined)} />
            ) : (
              <>
                <SliderRow
                  label={`At ${ENDS[bri.by][0]}`}
                  value={bri.from}
                  min={0}
                  max={1}
                  step={0.05}
                  format={pct}
                  onChange={(v, merge) => set("brightness", { ...bri, from: Math.min(v, bri.to) }, merge ? `${idPrefix}:bri-from` : undefined)}
                />
                <SliderRow
                  label={`At ${ENDS[bri.by][1]}`}
                  value={bri.to}
                  min={0}
                  max={1}
                  step={0.05}
                  format={pct}
                  onChange={(v, merge) => set("brightness", { ...bri, to: Math.max(v, bri.from) }, merge ? `${idPrefix}:bri-to` : undefined)}
                />
              </>
            )}
            {/* the display stops matching the score here: say so in the open */}
            {!written && <p className="pt-1 text-[11.5px] leading-snug text-ink-3">Not the written dynamic: the legend says so, and these parts’ labels drop the dynamic. Silent parts stay empty.</p>}
          </>
        )}
      </div>
    </Blocks>
  );
}

/* ------------------------------------------------------------------ */

type TargetKind = Target["kind"];

/** Who something applies to: all parts, sections, color groups or parts. */
export function TargetPicker({ infoMap, display, target, onChange, label = "Applies to" }: { infoMap: InfoMap; display: DisplaySettings; target: Target; onChange: (t: Target) => void; label?: string }) {
  const { groups } = groupsOf(infoMap, display);
  const sections = SECTION_ORDER.filter((s) => infoMap.instruments.some((i) => (display.sections[i.id] ?? i.section) === s));
  const switchKind = (kind: TargetKind) => {
    if (kind === target.kind) return;
    onChange(kind === "all" ? { kind } : { kind, ids: [] } as Target);
  };
  const ids = target.kind === "all" ? [] : (target.ids as string[]);
  const toggle = (id: string, on: boolean) => {
    if (target.kind === "all") return;
    const next = on ? [...ids, id] : ids.filter((x) => x !== id);
    onChange({ kind: target.kind, ids: next } as Target);
  };
  return (
    <div className="space-y-1.5">
      <Stack label={label}>
        <Segmented<TargetKind>
          size="sm"
          ariaLabel={label}
          value={target.kind}
          onChange={switchKind}
          options={[
            { value: "all", label: "All" },
            { value: "sections", label: "Sections" },
            { value: "groups", label: "Groups" },
            { value: "parts", label: "Parts" },
          ]}
          className={segmentedFull}
        />
      </Stack>
      {target.kind === "sections" && (
        <ChipList items={sections.map((s) => ({ id: s, label: s }))} selected={ids} onToggle={toggle} />
      )}
      {target.kind === "groups" && <ChipList items={groups.map((g) => ({ id: g.id, label: g.name }))} selected={ids} onToggle={toggle} />}
      {target.kind === "parts" && <PartChecklist infoMap={infoMap} display={display} selected={ids} onChange={(next) => onChange({ kind: "parts", ids: next })} />}
      {target.kind !== "all" && ids.length === 0 && <p className="text-[11.5px] text-ink-3">Applies to no parts yet: pick some above.</p>}
    </div>
  );
}

function ChipList({ items, selected, onToggle }: { items: { id: string; label: string }[]; selected: string[]; onToggle: (id: string, on: boolean) => void }) {
  return (
    <div className="flex flex-wrap gap-1">
      {items.map((it) => {
        const on = selected.includes(it.id);
        return (
          <button
            key={it.id}
            type="button"
            aria-pressed={on}
            onClick={() => onToggle(it.id, !on)}
            className={cx("press focus-round h-6 rounded-full px-2.5 text-[11.5px] font-medium", on ? "bg-accent text-paper" : "bg-paper-3 text-ink-2 hover:bg-paper-4 hover:text-ink")}
          >
            {it.label}
          </button>
        );
      })}
    </div>
  );
}

/** Tick parts by name, with a search above 12 parts and a checkbox per section. */
export function PartChecklist({ infoMap, display, selected, onChange }: { infoMap: InfoMap; display: DisplaySettings; selected: string[]; onChange: (ids: string[]) => void }) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const sections = SECTION_ORDER.map((s) => ({
    section: s as Section,
    parts: infoMap.instruments.filter((i) => (display.sections[i.id] ?? i.section) === s && (!q || i.name.toLowerCase().includes(q))),
  })).filter((g) => g.parts.length > 0);
  const set = new Set(selected);
  const setMany = (ids: string[], on: boolean) => {
    const next = new Set(set);
    for (const id of ids) {
      if (on) next.add(id);
      else next.delete(id);
    }
    onChange(infoMap.instruments.map((i) => i.id).filter((id) => next.has(id)));
  };
  return (
    <div className="space-y-1">
      {infoMap.instruments.length > 12 && (
        <FieldBox>
          <Search size={12} className="shrink-0 text-ink-3" aria-hidden />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a part" aria-label="Find a part to tick" className={cx(bareInput, "[&::-webkit-search-cancel-button]:hidden")} />
        </FieldBox>
      )}
      <div className="scroll-thin -mx-1.5 max-h-56 overflow-y-auto">
        {sections.map((g) => {
          const all = g.parts.every((p) => set.has(p.id));
          return (
            <div key={g.section}>
              <label className="flex h-7 cursor-pointer items-center gap-2 rounded-[var(--radius-sm)] px-1.5 text-[12px] font-medium text-ink-2 hover:bg-paper-3">
                <input type="checkbox" checked={all} onChange={(e) => setMany(g.parts.map((p) => p.id), e.target.checked)} className={tickBox} />
                {g.section}
              </label>
              {g.parts.map((p) => (
                <label key={p.id} className="flex h-7 cursor-pointer items-center gap-2 rounded-[var(--radius-sm)] pl-5.5 pr-1.5 text-[12px] text-ink hover:bg-paper-3">
                  <input type="checkbox" checked={set.has(p.id)} onChange={(e) => setMany([p.id], e.target.checked)} className={tickBox} />
                  <span className="truncate">{p.name}</span>
                </label>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */

/** A pull toward a point: on/off, the point (pick on the stage, center, or x/y), and its strength. */
export function PullControls({ pull, onChange, pick }: { pull: Pull | null; onChange: (p: Pull | null, merge?: string) => void; pick: PickTarget }) {
  const picking = useCustomizeUi((s) => s.picking);
  const isPicking = picking !== null && picking.kind === pick.kind && (pick.kind === "movement" || (picking.kind === "transform" && picking.id === pick.id));
  const setPicking = useCustomizeUi((s) => s.setPicking);
  return (
    <>
      <SwitchRow
        label="Pull toward a point"
        hint={`Parts drift toward the point while they play, further the louder the written dynamic, and settle back when they stop. At 100% a loud part goes ${Math.round(PULL_MAX * 100)}% of the way, so parts never pile up. Seats don’t change.`}
        checked={pull !== null}
        onChange={(on) => onChange(on ? { x: 0.5, y: 0.45, strength: 0.5 } : null)}
      />
      {pull && (
        <>
          <Row label="Point">
            <PercentInput label="Point X" axis="X" value={pull.x} onCommit={(x) => onChange({ ...pull, x })} />
            <PercentInput label="Point Y" axis="Y" value={pull.y} onCommit={(y) => onChange({ ...pull, y })} />
          </Row>
          <div className={cx("flex min-h-8 items-center gap-1.5", underControls)}>
            <EditorButton onClick={() => setPicking(isPicking ? null : pick)} aria-pressed={isPicking} variant={isPicking ? "ghost" : "outline"} className={cx("min-w-0", isPicking && "bg-accent-soft")}>
              <Crosshair size={12} className="shrink-0" aria-hidden />
              <span className="truncate">{isPicking ? "Click the stage… (Esc)" : "Pick on stage"}</span>
            </EditorButton>
            <TextButton onClick={() => onChange({ ...pull, x: 0.5, y: 0.45 })}>Center</TextButton>
          </div>
          <SliderRow
            label="Strength"
            value={pull.strength}
            min={0}
            max={1}
            step={0.05}
            format={pct}
            onChange={(strength, merge) => onChange({ ...pull, strength }, merge ? "pull-strength" : undefined)}
            reset={0.5}
          />
        </>
      )}
    </>
  );
}

function PercentInput({ label, axis, value, onCommit }: { label: string; axis: string; value: number; onCommit: (v: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const n = Number(draft);
    if (Number.isFinite(n)) onCommit(Math.min(1, Math.max(0, n / 100)));
    setDraft(null);
  };
  return (
    <FieldBox className="min-w-0 flex-1">
      <span className="text-[11px] text-ink-3" aria-hidden>
        {axis}
      </span>
      <input
        inputMode="decimal"
        value={draft ?? String(Math.round(value * 100))}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
          if (e.key === "Escape") setDraft(null);
        }}
        aria-label={label}
        className={cx(bareInput, "tnum")}
      />
      <span className="text-[11px] text-ink-3" aria-hidden>
        %
      </span>
    </FieldBox>
  );
}
