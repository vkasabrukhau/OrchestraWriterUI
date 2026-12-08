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
import { Slider } from "@/components/ui/Slider";
import { Segmented } from "@/components/ui/Segmented";
import { FieldBox, bareInput } from "@/components/editor/parts";
import { PaletteColor } from "./palette";

/* Pieces shared by the color groups, the whole-piece movement and transforms (ADR 0030). */

export function Group({ title, region, children, hint }: { title: string; region?: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div role={region ? "region" : undefined} aria-label={region} className="space-y-1.5">
      <h3 className="text-[11.5px] font-medium text-ink-2">{title}</h3>
      {hint && <p className="text-[11.5px] leading-snug text-ink-2">{hint}</p>}
      {children}
    </div>
  );
}

export function Row({ label, children, htmlFor }: { label: string; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="flex min-h-7 items-center gap-2">
      <label htmlFor={htmlFor} className="w-20 shrink-0 truncate text-[12px] text-ink-2">
        {label}
      </label>
      <div className="flex min-w-0 flex-1 items-center gap-2">{children}</div>
    </div>
  );
}

export function LinkButton({ children, onClick, disabled, className }: { children: ReactNode; onClick: () => void; disabled?: boolean; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cx("text-[12px] font-medium text-brass-3 hover:underline disabled:cursor-default disabled:text-ink-4 disabled:no-underline", className)}
    >
      {children}
    </button>
  );
}

/** A slider with its value beside it; clicking the value puts the default back. */
export function SliderRow({
  label,
  value,
  min,
  max,
  step,
  format,
  onChange,
  reset,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
  onChange: (v: number, merge: boolean) => void;
  reset?: number;
}) {
  return (
    <Row label={label}>
      <Slider value={value} onChange={(v) => onChange(v, true)} min={min} max={max} step={step} ariaLabel={label} formatValue={format} className="h-5 flex-1" />
      <button
        type="button"
        onClick={() => reset !== undefined && onChange(reset, false)}
        disabled={reset === undefined}
        title={reset !== undefined ? `Back to ${format(reset)}` : undefined}
        aria-label={`${label} ${format(value)}${reset !== undefined ? `. Reset to ${format(reset)}` : ""}`}
        className="tnum w-11 shrink-0 text-right text-[12px] text-ink-2 enabled:hover:text-ink"
      >
        {format(value)}
      </button>
    </Row>
  );
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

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
    <div className="space-y-0.5" aria-hidden>
      <div className="flex h-3 overflow-hidden rounded-[var(--radius-xs)] border border-line">
        {colors.map((c, i) => (
          <span key={i} className="flex-1" style={{ background: c }} />
        ))}
      </div>
      {by !== "none" && !compact && (
        <div className="flex justify-between text-[11px] text-ink-2">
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
    <div className="space-y-1.5">
      <Row label={`At ${lo}`}>
        <PaletteColor value={low} onChange={(c) => onChange(hueFromEnds(hue, c, high), `${idPrefix}:hue-low`)} onPick={(c) => onChange(hueFromEnds(hue, c, high))} label={`Color at ${lo}`} />
      </Row>
      <Row label={`At ${hi}`}>
        <PaletteColor value={high} onChange={(c) => onChange(hueFromEnds(hue, low, c), `${idPrefix}:hue-high`)} onPick={(c) => onChange(hueFromEnds(hue, low, c))} label={`Color at ${hi}`} />
      </Row>
      <p className="pl-22 text-[11.5px] leading-snug text-ink-2">The ends set the color; each part keeps its own shade, and brightness still shows the dynamic.</p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pl-22 text-[11.5px]">
        <button type="button" onClick={() => onChange(hueFromEnds(hue, high, low))} className="flex items-center gap-1 text-brass-3 hover:underline">
          <ArrowLeftRight size={11} aria-hidden />
          Swap ends
        </button>
        <label className="flex items-center gap-1.5 text-ink-2">
          <input type="checkbox" checked={Boolean(hue.long)} onChange={(e) => onChange(hueFromEnds(hue, low, high, e.target.checked))} className="h-3.5 w-3.5 accent-brass" />
          Long way round
        </label>
        {ends && (
          <button type="button" onClick={() => onChange({ base: hue.base, by: hue.by, spread: Math.min(180, Math.round(hue.spread / 5) * 5) })} className="text-brass-3 hover:underline">
            Use ± spread
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * The three rule rows (hue, saturation, brightness). In a transform each row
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
  const toggleRow = <K extends keyof ColorRule>(key: K) =>
    optional ? (
      <label className="flex items-center gap-1.5 text-[11.5px] text-ink-2">
        <input type="checkbox" checked={rule[key] !== undefined} onChange={(e) => set(key, e.target.checked ? fallback[key] : undefined)} className="h-3.5 w-3.5 accent-brass" />
        Change
      </label>
    ) : null;

  const hue: HueRow | undefined = rule.hue;
  const sat: SaturationRow | undefined = rule.saturation;
  const bri: BrightnessRow | undefined = rule.brightness;
  const full: ColorRule = { ...fallback, ...rule };
  const overlaps = hue ? hueRangeOverlaps(hue.base, hue.spread, otherBases) : false;

  return (
    <div className="space-y-3">
      {(hue || sat) && <RuleStrip rule={full} base={full.hue.base} />}

      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <h4 className="text-[12px] font-medium text-ink">Hue</h4>
          {toggleRow("hue")}
        </div>
        {hue ? (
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
              <p className="text-[11.5px] leading-snug text-ink-2">
                {overlaps ? "This range reaches another group's color, so the two can be hard to tell apart when many parts play." : "Wide spreads make a group harder to pick out."}
              </p>
            )}
          </>
        ) : (
          <p className="text-[11.5px] text-ink-2">As is</p>
        )}
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <h4 className="text-[12px] font-medium text-ink">Saturation</h4>
          {toggleRow("saturation")}
        </div>
        {sat ? (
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
        ) : (
          <p className="text-[11.5px] text-ink-2">As is</p>
        )}
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <h4 className="text-[12px] font-medium text-ink">Brightness</h4>
          {toggleRow("brightness")}
        </div>
        {bri ? (
          <>
            <Row label="Follows" htmlFor={`${idPrefix}-bri-by`}>
              <BySelect
                id={`${idPrefix}-bri-by`}
                label="Brightness follows"
                first="Fixed"
                value={bri.by}
                onChange={(by) => set("brightness", by === "dynamic" ? { by, from: 0, to: 1 } : by === "none" ? { by, from: 0.6, to: 0.6 } : { by, from: 0.2, to: 1 })}
              />
            </Row>
            {bri.by === "dynamic" && bri.from === 0 && bri.to === 1 ? (
              <p className="text-[11.5px] leading-snug text-ink-2">The written dynamic, pp to fff, as in the score.</p>
            ) : bri.by === "none" ? (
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
            {!(bri.by === "dynamic" && bri.from === 0 && bri.to === 1) && (
              <p className="text-[11.5px] leading-snug text-ink-2">Not the written dynamic: the legend says so, and these parts’ labels drop the dynamic. Silent parts stay dark.</p>
            )}
          </>
        ) : (
          <p className="text-[11.5px] text-ink-2">As is</p>
        )}
      </div>
    </div>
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
    <Group title={label}>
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
      />
      {target.kind === "sections" && (
        <ChipList items={sections.map((s) => ({ id: s, label: s }))} selected={ids} onToggle={toggle} />
      )}
      {target.kind === "groups" && <ChipList items={groups.map((g) => ({ id: g.id, label: g.name }))} selected={ids} onToggle={toggle} />}
      {target.kind === "parts" && <PartChecklist infoMap={infoMap} display={display} selected={ids} onChange={(next) => onChange({ kind: "parts", ids: next })} />}
      {target.kind !== "all" && ids.length === 0 && <p className="text-[11.5px] text-ink-2">Applies to no parts yet: pick some above.</p>}
    </Group>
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
            className={cx("h-6 rounded-full border px-2 text-[11.5px]", on ? "border-ink bg-ink text-paper" : "border-line-strong text-ink-2 hover:text-ink")}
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
    <div className="space-y-1.5">
      {infoMap.instruments.length > 12 && (
        <FieldBox>
          <Search size={12} className="shrink-0 text-ink-3" aria-hidden />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a part" aria-label="Find a part to tick" className={bareInput} />
        </FieldBox>
      )}
      <div className="max-h-56 space-y-1 overflow-y-auto pr-1">
        {sections.map((g) => {
          const all = g.parts.every((p) => set.has(p.id));
          return (
            <div key={g.section}>
              <label className="flex h-6 items-center gap-1.5 text-[12px] font-semibold text-ink-2">
                <input type="checkbox" checked={all} onChange={(e) => setMany(g.parts.map((p) => p.id), e.target.checked)} className="h-3.5 w-3.5 accent-brass" />
                {g.section}
              </label>
              {g.parts.map((p) => (
                <label key={p.id} className="flex h-6 items-center gap-1.5 pl-4 text-[12px] text-ink">
                  <input type="checkbox" checked={set.has(p.id)} onChange={(e) => setMany([p.id], e.target.checked)} className="h-3.5 w-3.5 accent-brass" />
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
    <div className="space-y-1.5">
      <label className="flex min-h-7 items-center gap-2 text-[12px] text-ink">
        <input type="checkbox" checked={pull !== null} onChange={(e) => onChange(e.target.checked ? { x: 0.5, y: 0.45, strength: 0.5 } : null)} className="h-3.5 w-3.5 accent-brass" />
        Pull toward a point
      </label>
      {pull && (
        <>
          <div className="flex flex-wrap items-center gap-2 pl-5">
            <button
              type="button"
              onClick={() => setPicking(isPicking ? null : pick)}
              aria-pressed={isPicking}
              className={cx(
                "flex h-7 items-center gap-1.5 rounded-[var(--radius-sm)] border px-2 text-[12px]",
                isPicking ? "border-brass bg-brass-soft text-ink" : "border-line-strong text-ink hover:bg-paper-3",
              )}
            >
              <Crosshair size={12} aria-hidden />
              {isPicking ? "Click the stage… (Esc)" : "Pick on stage"}
            </button>
            <LinkButton onClick={() => onChange({ ...pull, x: 0.5, y: 0.45 })}>Center</LinkButton>
          </div>
          <div className="grid grid-cols-2 gap-2 pl-5">
            <PercentInput label="Point X" value={pull.x} onCommit={(x) => onChange({ ...pull, x })} />
            <PercentInput label="Point Y" value={pull.y} onCommit={(y) => onChange({ ...pull, y })} />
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
          <p className="pl-1 text-[11.5px] leading-snug text-ink-2">Parts drift toward the point while they play, further the louder the written dynamic, and settle back when they stop. At 100% a loud part goes {Math.round(PULL_MAX * 100)}% of the way, so parts never pile up. Seats don’t change.</p>
        </>
      )}
    </div>
  );
}

function PercentInput({ label, value, onCommit }: { label: string; value: number; onCommit: (v: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const n = Number(draft);
    if (Number.isFinite(n)) onCommit(Math.min(1, Math.max(0, n / 100)));
    setDraft(null);
  };
  return (
    <label className="flex items-center gap-1.5 text-[12px] text-ink-2">
      {label}
      <FieldBox className="w-16">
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
        <span className="text-[11px] text-ink-3">%</span>
      </FieldBox>
    </label>
  );
}
