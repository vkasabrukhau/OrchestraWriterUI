"use client";

import { useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Copy, CopyPlus, Play, Plus, Scissors } from "lucide-react";
import type { InfoMap } from "@/shared/info-map";
import type { DisplaySettings } from "@/shared/project-file";
import {
  DEFAULT_MOVEMENT,
  DEFAULT_TRANSFORM_LABEL,
  LABEL_SIZE_RANGE,
  LABEL_TEXT_MAX,
  flatRule,
  layerFree,
  layerOf,
  layerStack,
  type ColorRule,
  type Movement,
  type Transform,
  type TransformLabel,
  type TransformLayer,
} from "@/shared/display";
import { useEditor } from "@/lib/store/editor";
import { toast } from "@/components/ui/toast";
import { groupsOf } from "@/lib/visualizer/scene";
import { layerMask } from "@/lib/visualizer/glow/display-rules";
import { layerActions } from "@/lib/editor/layer-actions";
import { useProject } from "@/lib/store/project";
import { usePlayback } from "@/lib/store/playback";
import { useCustomizeUi, type EditorSectionId } from "@/lib/store/customize-ui";
import { useProjectTiming } from "@/lib/store/useProjectTiming";
import { cx } from "@/lib/utils/format";
import { Segmented } from "@/components/ui/Segmented";
import { Toggle } from "@/components/ui/Toggle";
import { FieldBox, bareInput } from "@/components/editor/parts";
import { PanelSection } from "@/components/editor/PanelSection";
import { barNumber } from "@/components/music/bars";
import { Group, PullControls, RuleRows, SliderRow, TargetPicker } from "./rules";
import { PaletteColor } from "./palette";

const pct = (v: number) => `${Math.round(v * 100)}%`;

/** Display → Movement: the whole piece's shake, togetherness and pull. */
export function MovementSettings({ infoMap, display }: { infoMap: InfoMap; display: DisplaySettings }) {
  const m: Movement = { ...DEFAULT_MOVEMENT, ...(display.movement ?? {}) };
  const set = (patch: Partial<Movement>, merge?: string) => useProject.getState().setMovement(patch, merge ? { merge: `movement:${merge}` } : undefined);
  const [some, setSome] = useState(Boolean(m.pullTargets && m.pullTargets.kind !== "all"));
  return (
    <div className="space-y-3">
      {display.reducedMotion && <p className="text-[11.5px] leading-snug text-ink-2">Reduced motion is on: no shaking, and a pull jumps instead of gliding.</p>}
      <SliderRow label="Shake" value={m.shake} min={0} max={2} step={0.05} format={pct} onChange={(shake, merge) => set({ shake }, merge ? "shake" : undefined)} reset={1} />
      <SliderRow label="Together" value={m.together} min={0} max={2} step={0.05} format={pct} onChange={(together, merge) => set({ together }, merge ? "together" : undefined)} reset={1} />
      <p className="text-[11.5px] leading-snug text-ink-2">Shake is how much the glows sway and lift as they play. Together is how much parts playing in harmony lean toward each other.</p>
      <PullControls pull={m.pull} onChange={(pull, merge) => set({ pull }, merge)} pick={{ kind: "movement" }} />
      {m.pull && (
        <div className="pl-5">
          {!some ? (
            <button type="button" onClick={() => setSome(true)} className="text-[12px] font-medium text-brass-3 hover:underline">
              Only some parts…
            </button>
          ) : (
            <TargetPicker infoMap={infoMap} display={display} target={m.pullTargets ?? { kind: "all" }} onChange={(pullTargets) => set({ pullTargets })} label="Pulls" />
          )}
        </div>
      )}
    </div>
  );
}

/** Bar label at a score time (the bar that starts at or before it). */
function barAt(infoMap: InfoMap, t: number): number {
  let i = 0;
  for (let k = 0; k < infoMap.measures.length; k++) if (infoMap.measures[k].startTime <= t + 1e-6) i = k;
  return i;
}

/** The Transform context: what a clip changes, for whom, over which bars. */
export function TransformContext({ infoMap, display, clip }: { infoMap: InfoMap; display: DisplaySettings; clip: Transform }) {
  const p = useProject.getState();
  const update = (patch: Partial<Omit<Transform, "id">>, merge?: string) => p.updateTransform(clip.id, patch, merge ? { merge: `tf:${clip.id}:${merge}` } : undefined);
  const open = useCustomizeUi((s) => s.openSections);
  const toggle = useCustomizeUi((s) => s.toggleSection);
  const timing = useProjectTiming();
  const { toTransport, seekScoreTime } = timing;
  const measures = infoMap.measures;
  const i0 = barAt(infoMap, clip.start);
  const i1 = Math.max(i0, barAt(infoMap, clip.end - 1e-3));
  const beat = 60 / Math.max(20, infoMap.tempo || 120);
  const { groups, groupOf } = groupsOf(infoMap, display);
  const firstGroup = (() => {
    const t = clip.targets;
    if (t.kind === "groups" && t.ids[0]) return groups.find((g) => g.id === t.ids[0]);
    if (t.kind === "parts" && t.ids[0]) return groups.find((g) => g.id === groupOf[t.ids[0]]);
    return groups[0];
  })();
  const fallback: ColorRule = firstGroup?.rule ?? flatRule("#e2b04c");
  // what it touches, inverted or not, whether its layer is on or off
  const mask = layerMask(infoMap, display, groupOf, clip);
  const count = mask.filter(Boolean).length;
  const plainCount = clip.invert ? mask.length - count : count;
  const stack = layerStack(display);
  const myLayer = layerOf(display, clip);
  const act = layerActions(timing, () => infoMap);
  const changesColor = clip.combine === "replace" ? Boolean(clip.rule && Object.keys(clip.rule).length) : Boolean(clip.shift);
  const changesMovement = Boolean(clip.movement && Object.keys(clip.movement).length);
  const changesSize = clip.size !== undefined;

  const setBars = (from: number, to: number) => {
    const a = Math.max(0, Math.min(measures.length - 1, from));
    const b = Math.max(a, Math.min(measures.length - 1, to));
    const start = measures[a].startTime;
    const end = b + 1 < measures.length ? measures[b + 1].startTime : infoMap.duration;
    update({ start, end: Math.max(end, start + 0.25) });
  };

  const playPassage = () => {
    const before = i0 > 0 ? measures[i0 - 1].startTime : 0;
    const pb = usePlayback.getState();
    pb.setRange({ start: toTransport(before), end: toTransport(clip.end) });
    if (!pb.loop) pb.toggleLoop();
    seekScoreTime(before);
    pb.play();
  };

  const section = (id: EditorSectionId, title: string, on: boolean, setOn: (v: boolean) => void, children: ReactNode) => (
    <PanelSection id={`editor-${id}`} title={title} open={open.includes(id)} onToggle={(solo) => toggle(id, solo)}>
      <div className="space-y-2.5">
        <div className="flex min-h-7 items-center gap-2">
          <span className="flex-1 text-[12px] text-ink">Change {title.toLowerCase()}</span>
          <Toggle size="sm" checked={on} onChange={setOn} ariaLabel={`Change ${title.toLowerCase()}`} />
        </div>
        {on && children}
      </div>
    </PanelSection>
  );

  return (
    <>
      <section aria-label="Transform" className="space-y-3 border-b border-line px-3 py-2.5">
        <ClipName key={clip.id} clip={clip} onCommit={(name) => update({ name })} />
        <Group title="Layer">
          <div className="flex min-h-7 items-center gap-2">
            <FieldBox className="flex-1 pr-1.5">
              <select
                aria-label="Layer"
                value={myLayer}
                onChange={(e) => {
                  if (layerFree(display, e.target.value, clip.start, clip.end, clip.id)) update({ layer: e.target.value });
                  else toast.info("That layer already has a transform on these bars.");
                }}
                className={cx(bareInput, "cursor-pointer")}
              >
                {[...stack].reverse().map(({ layer }) => (
                  <option key={layer.id} value={layer.id} disabled={layer.id !== myLayer && !layerFree(display, layer.id, clip.start, clip.end, clip.id)}>
                    {layer.name}
                    {layer.enabled === false ? " (off)" : ""}
                  </option>
                ))}
              </select>
            </FieldBox>
            <button
              type="button"
              onClick={() => {
                useEditor.getState().select(null);
                useCustomizeUi.getState().setContext({ kind: "layer", id: myLayer });
              }}
              className="shrink-0 text-[12px] font-medium text-brass-3 hover:underline"
            >
              Layer settings
            </button>
          </div>
          <div className="flex flex-wrap gap-1">
            <LayerButton label="Duplicate (⌘D)" onClick={act.duplicate}>
              <CopyPlus size={12} aria-hidden />
              Duplicate
            </LayerButton>
            <LayerButton label="Split at the playhead (⌘K)" onClick={act.split}>
              <Scissors size={12} aria-hidden />
              Split
            </LayerButton>
            <LayerButton label="Copy (⌘C), then paste at the playhead with ⌘V" onClick={act.copy}>
              <Copy size={12} aria-hidden />
              Copy
            </LayerButton>
          </div>
        </Group>
        <Group title="Bars">
          <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-ink-2">
            from bar
            <BarSelect infoMap={infoMap} value={i0} onChange={(v) => setBars(v, Math.max(v, i1))} label="First bar" />
            to bar
            <BarSelect infoMap={infoMap} value={i1} onChange={(v) => setBars(Math.min(i0, v), v)} label="Last bar" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <BeatsField label="Fade in" seconds={clip.fadeIn} beat={beat} max={Math.min(600, (clip.end - clip.start) / 2)} onCommit={(fadeIn) => update({ fadeIn })} />
            <BeatsField label="Fade out" seconds={clip.fadeOut} beat={beat} max={Math.min(600, (clip.end - clip.start) / 2)} onCommit={(fadeOut) => update({ fadeOut })} />
          </div>
          <button type="button" onClick={playPassage} className="flex h-7 items-center gap-1.5 rounded-[var(--radius-sm)] border border-line-strong px-2 text-[12px] text-ink hover:bg-paper-3">
            <Play size={12} aria-hidden />
            Play this passage
          </button>
        </Group>

        <TargetPicker infoMap={infoMap} display={display} target={clip.targets} onChange={(targets) => update({ targets, ...(targets.kind === "all" ? { invert: undefined } : {}) })} />
        <label className={cx("flex min-h-7 items-center gap-2 text-[12px]", clip.targets.kind === "all" || plainCount === 0 ? "text-ink-3" : "text-ink")}>
          <input
            type="checkbox"
            className="accent-brass"
            checked={Boolean(clip.invert)}
            disabled={(clip.targets.kind === "all" || plainCount === 0) && !clip.invert}
            onChange={(e) => update({ invert: e.target.checked || undefined })}
          />
          Invert: every part except these
        </label>
        {count === 0 && <p className="text-[12px] text-ink-2">Applies to no parts.</p>}

        <Group title="Combine" hint={clip.combine === "replace" ? "Replace: for this passage, the settings you turn on below take the place of the parts’ own (their color group and the whole-piece movement), fading in and out." : "Add to: the parts keep their own settings, and this passage adds a change on top: turn the hue, raise or lower saturation and brightness, grow the glow, pull further."}>
          <Segmented
            size="sm"
            ariaLabel="Combine"
            value={clip.combine}
            onChange={(combine) => update({ combine })}
            options={[
              { value: "replace", label: "Replace" },
              { value: "add", label: "Add to" },
            ]}
          />
        </Group>
        {!changesColor && !changesMovement && !changesSize && <p className="rounded-[var(--radius-sm)] bg-paper-2 px-2 py-1.5 text-[12px] text-ink-2">Nothing changes yet. Turn on Color, Movement or Size below.</p>}
      </section>

      {section(
        "t-color",
        "Color",
        changesColor,
        (on) =>
          clip.combine === "replace"
            ? update(on ? { rule: { hue: fallback.hue } } : { rule: undefined })
            : update(on ? { shift: { hue: 30, saturation: 0, brightness: 0 } } : { shift: undefined }),
        clip.combine === "replace" ? (
          <RuleRows idPrefix={`t-${clip.id}`} rule={clip.rule ?? {}} fallback={fallback} optional onChange={(rule, merge) => update({ rule }, merge)} />
        ) : (
          <div className="space-y-1">
            <SliderRow label="Hue turn" value={clip.shift?.hue ?? 0} min={-180} max={180} step={5} format={(v) => `${v > 0 ? "+" : ""}${Math.round(v)}°`} onChange={(hue, merge) => update({ shift: { ...(clip.shift ?? { hue: 0, saturation: 0, brightness: 0 }), hue } }, merge ? "shift-hue" : undefined)} reset={0} />
            <SliderRow label="Saturation" value={clip.shift?.saturation ?? 0} min={-1} max={1} step={0.05} format={(v) => `${v > 0 ? "+" : ""}${Math.round(v * 100)}%`} onChange={(saturation, merge) => update({ shift: { ...(clip.shift ?? { hue: 0, saturation: 0, brightness: 0 }), saturation } }, merge ? "shift-sat" : undefined)} reset={0} />
            <SliderRow label="Brightness" value={clip.shift?.brightness ?? 0} min={-1} max={1} step={0.05} format={(v) => `${v > 0 ? "+" : ""}${Math.round(v * 100)}%`} onChange={(brightness, merge) => update({ shift: { ...(clip.shift ?? { hue: 0, saturation: 0, brightness: 0 }), brightness } }, merge ? "shift-bri" : undefined)} reset={0} />
            {(clip.shift?.brightness ?? 0) !== 0 && <p className="text-[11.5px] leading-snug text-ink-2">Brightness no longer matches the written dynamic here: the legend says so.</p>}
          </div>
        ),
      )}

      {section(
        "t-movement",
        "Movement",
        changesMovement,
        (on) => update({ movement: on ? { pull: { x: 0.5, y: 0.45, strength: 0.5 } } : undefined }),
        <div className="space-y-2">
          <PullControls pull={clip.movement?.pull ?? null} onChange={(pull, merge) => update({ movement: { ...(clip.movement ?? {}), pull } }, merge)} pick={{ kind: "transform", id: clip.id }} />
          <SliderRow
            label="Shake"
            value={clip.movement?.shake ?? 1}
            min={0}
            max={2}
            step={0.05}
            format={pct}
            onChange={(shake, merge) => update({ movement: { ...(clip.movement ?? {}), shake } }, merge ? "shake" : undefined)}
            reset={1}
          />
          <SliderRow
            label="Together"
            value={clip.movement?.together ?? 1}
            min={0}
            max={2}
            step={0.05}
            format={pct}
            onChange={(together, merge) => update({ movement: { ...(clip.movement ?? {}), together } }, merge ? "together" : undefined)}
            reset={1}
          />
        </div>,
      )}

      {section(
        "t-size",
        "Size",
        changesSize,
        (on) => update({ size: on ? 1.3 : undefined }),
        <SliderRow label="Glow size" value={clip.size ?? 1} min={0.3} max={3} step={0.05} format={pct} onChange={(size, merge) => update({ size }, merge ? "size" : undefined)} reset={1} />,
      )}

      <PanelSection id="editor-t-label" title="Label" open={open.includes("t-label")} onToggle={(solo) => toggle("t-label", solo)}>
        <LabelSettings key={clip.id} clip={clip} update={update} />
      </PanelSection>
    </>
  );
}

/** Text on the stage while this transform is (ADR 0044): what it says, how it looks, where it sits. */
function LabelSettings({ clip, update }: { clip: Transform; update: (patch: Partial<Omit<Transform, "id">>, merge?: string) => void }) {
  const label = clip.label;
  const [draft, setDraft] = useState<string | null>(null);
  const set = (patch: Partial<TransformLabel>, merge?: string) => label && update({ label: { ...label, ...patch } }, merge);
  return (
    <div className="space-y-2.5">
      <div className="flex min-h-7 items-center gap-2">
        <span className="flex-1 text-[12px] text-ink">Show a label</span>
        <Toggle
          size="sm"
          checked={Boolean(label)}
          onChange={(on) => update({ label: on ? { ...DEFAULT_TRANSFORM_LABEL, text: clip.name } : undefined })}
          ariaLabel="Show a label"
        />
      </div>
      {label && (
        <>
          <label className="block space-y-1">
            <span className="text-[11.5px] font-medium text-ink-2">Text</span>
            <textarea
              value={draft ?? label.text}
              rows={2}
              maxLength={LABEL_TEXT_MAX}
              onChange={(e) => {
                setDraft(e.target.value);
                // an empty label isn't saved: the last text stays until there is new text
                if (e.target.value.trim()) set({ text: e.target.value }, "label-text");
              }}
              onBlur={() => setDraft(null)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.stopPropagation();
                  (e.target as HTMLTextAreaElement).blur();
                }
              }}
              aria-label="Label text"
              className="w-full resize-y rounded-[var(--radius-sm)] border border-line-strong bg-paper px-2 py-1.5 text-[12px] text-ink outline-none focus:border-brass"
            />
          </label>
          <div className="flex items-center gap-2">
            <Segmented
              size="sm"
              ariaLabel="Label font"
              value={label.font}
              onChange={(font) => set({ font })}
              options={[
                { value: "serif", label: "Serif" },
                { value: "sans", label: "Sans" },
              ]}
            />
            <StyleButton label="Bold" pressed={label.bold} onClick={() => set({ bold: !label.bold })} className="font-bold">
              B
            </StyleButton>
            <StyleButton label="Italic" pressed={label.italic} onClick={() => set({ italic: !label.italic })} className="font-serif italic">
              I
            </StyleButton>
            <span className="ml-auto">
              <PaletteColor value={label.color} onChange={(color) => set({ color }, "label-color")} onPick={(color) => set({ color })} label="Label color" />
            </span>
          </div>
          <SliderRow label="Size" value={label.size} min={LABEL_SIZE_RANGE.min} max={LABEL_SIZE_RANGE.max} step={1} format={(v) => `${Math.round(v)} px`} onChange={(size, merge) => set({ size: Math.round(size) }, merge ? "label-size" : undefined)} reset={DEFAULT_TRANSFORM_LABEL.size} />
          <div className="flex items-center gap-2">
            <Segmented
              size="sm"
              ariaLabel="Label alignment"
              value={label.align}
              onChange={(align) => set({ align })}
              options={[
                { value: "left", label: "Left" },
                { value: "center", label: "Center" },
                { value: "right", label: "Right" },
              ]}
            />
            <label className="ml-auto flex items-center gap-1.5 text-[12px] text-ink-2">
              Box
              <Toggle size="sm" checked={label.box} onChange={(box) => set({ box })} ariaLabel="Box behind the label" />
            </label>
          </div>
          <div className="flex items-start gap-3">
            <div role="group" aria-label="Label position" className="grid shrink-0 grid-cols-3 gap-0.5 rounded-[var(--radius-sm)] border border-line-strong p-0.5">
              {LABEL_SPOTS.map((spot) => {
                const on = Math.abs(label.x - spot.x) < 0.01 && Math.abs(label.y - spot.y) < 0.01;
                return (
                  <button
                    key={spot.name}
                    type="button"
                    aria-label={spot.name}
                    aria-pressed={on}
                    title={spot.name}
                    onClick={() => set({ x: spot.x, y: spot.y, align: spot.align })}
                    className={cx("h-4 w-6 rounded-[2px]", on ? "bg-brass" : "bg-paper-3 hover:bg-line-strong")}
                  />
                );
              })}
            </div>
            <p className="text-[11.5px] leading-snug text-ink-2">Pick a spot, or drag the label on the stage. It shows while this transform does, fading with it, on the stage and in the video.</p>
          </div>
        </>
      )}
    </div>
  );
}

const LABEL_SPOTS: Array<{ name: string; x: number; y: number; align: TransformLabel["align"] }> = [
  { name: "Top left", x: 0.05, y: 0.1, align: "left" },
  { name: "Top center", x: 0.5, y: 0.1, align: "center" },
  { name: "Top right", x: 0.95, y: 0.1, align: "right" },
  { name: "Middle left", x: 0.05, y: 0.5, align: "left" },
  { name: "Center", x: 0.5, y: 0.5, align: "center" },
  { name: "Middle right", x: 0.95, y: 0.5, align: "right" },
  { name: "Bottom left", x: 0.05, y: 0.88, align: "left" },
  { name: "Bottom center", x: 0.5, y: 0.88, align: "center" },
  { name: "Bottom right", x: 0.95, y: 0.88, align: "right" },
];

function StyleButton({ label, pressed, onClick, className, children }: { label: string; pressed: boolean; onClick: () => void; className?: string; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      onClick={onClick}
      className={cx("grid h-7 w-7 place-items-center rounded-[var(--radius-sm)] border text-[13px]", pressed ? "border-brass-3 bg-brass-soft text-ink" : "border-line-strong text-ink-2 hover:bg-paper-3", className)}
    >
      {children}
    </button>
  );
}

function BarSelect({ infoMap, value, onChange, label }: { infoMap: InfoMap; value: number; onChange: (i: number) => void; label: string }) {
  return (
    <FieldBox className="w-20 pr-1">
      <select value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label={label} className={cx(bareInput, "tnum cursor-pointer")}>
        {infoMap.measures.map((m, i) => (
          <option key={m.number} value={i}>
            {barNumber(infoMap, m.number)}
          </option>
        ))}
      </select>
    </FieldBox>
  );
}

function BeatsField({ label, seconds, beat, max, onCommit }: { label: string; seconds: number; beat: number; max: number; onCommit: (seconds: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const beats = Math.round((seconds / beat) * 10) / 10;
  const commit = () => {
    if (draft === null) return;
    const n = Number(draft);
    if (Number.isFinite(n) && n >= 0) onCommit(Math.min(max, n * beat));
    setDraft(null);
  };
  return (
    <label className="block space-y-1 text-[11.5px] text-ink-2">
      {label}
      <FieldBox>
        <input
          inputMode="decimal"
          value={draft ?? String(beats)}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
            if (e.key === "Escape") {
              e.stopPropagation();
              setDraft(null);
            }
          }}
          aria-label={`${label}, in beats`}
          className={cx(bareInput, "tnum")}
        />
        <span className="text-[11px] text-ink-3">beats</span>
      </FieldBox>
    </label>
  );
}

function ClipName({ clip, onCommit }: { clip: { name: string }; onCommit: (name: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null && draft.trim() && draft.trim() !== clip.name) onCommit(draft.trim().slice(0, 80));
    setDraft(null);
  };
  return (
    <label className="block space-y-1">
      <span className="text-[11.5px] font-medium text-ink-2">Name</span>
      <FieldBox>
        <input
          value={draft ?? clip.name}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
            if (e.key === "Escape") {
              e.stopPropagation();
              setDraft(null);
            }
          }}
          aria-label="Transform name"
          className={bareInput}
        />
      </FieldBox>
    </label>
  );
}

function LayerButton({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      onClick={onClick}
      disabled={disabled}
      className="flex h-7 items-center gap-1 rounded-[var(--radius-sm)] border border-line-strong px-2 text-[12px] text-ink hover:bg-paper-3 disabled:opacity-40 disabled:hover:bg-transparent"
    >
      {children}
    </button>
  );
}

/**
 * The Layer view (ADR 0033): a Timeline layer, the track its transforms sit
 * on. On/off, opacity and order apply to all of them.
 */
export function LayerContext({ infoMap, display, layer }: { infoMap: InfoMap; display: DisplaySettings; layer: TransformLayer }) {
  const p = useProject.getState();
  const timing = useProjectTiming();
  const stack = layerStack(display);
  const index = stack.findIndex((x) => x.layer.id === layer.id);
  const items = stack[index]?.transforms ?? [];
  const on = layer.enabled !== false;
  const update = (patch: Partial<Omit<TransformLayer, "id">>, merge?: string) => p.updateLayer(layer.id, patch, merge ? { merge: `layer:${layer.id}:${merge}` } : undefined);
  const addHere = () => {
    const bars = [...infoMap.measures.map((m) => m.startTime), infoMap.duration];
    let i = 0;
    for (let k = 0; k < bars.length - 1; k++) if (bars[k] <= timing.clock() + 1e-6) i = k;
    const id = p.addTransform(bars[i], bars[Math.min(bars.length - 1, i + 4)], layer.id);
    if (!id) return void toast.info("There can be at most 64 transforms on 16 layers.");
    useCustomizeUi.getState().setContext({ kind: "transform", id });
  };
  return (
    <section aria-label="Layer" className="space-y-3 px-3 py-2.5">
      <ClipName key={layer.id} clip={layer} onCommit={(name) => update({ name })} />
      <p className="text-[11.5px] leading-snug text-ink-2">
        Layer {stack.length - index} of {stack.length} from the top. Higher layers apply on top of lower ones; inside a layer, transforms follow each other in time.
      </p>
      <div className="flex min-h-7 items-center gap-2">
        <span className="flex-1 text-[12px] text-ink">On</span>
        <Toggle size="sm" checked={on} onChange={(v) => update({ enabled: v ? undefined : false })} ariaLabel="Layer on" />
      </div>
      <SliderRow label="Opacity" value={layer.opacity ?? 1} min={0} max={1} step={0.05} format={pct} onChange={(opacity, merge) => update({ opacity: opacity >= 1 ? undefined : opacity }, merge ? "opacity" : undefined)} reset={1} />
      <div className="flex flex-wrap gap-1">
        <LayerButton label="Move layer up (⌘])" onClick={() => p.moveLayer(layer.id, index + 1)} disabled={index >= stack.length - 1}>
          <ArrowUp size={12} aria-hidden />
          Up
        </LayerButton>
        <LayerButton label="Move layer down (⌘[)" onClick={() => p.moveLayer(layer.id, index - 1)} disabled={index <= 0}>
          <ArrowDown size={12} aria-hidden />
          Down
        </LayerButton>
        <LayerButton label="A 4-bar transform at the playhead on this layer" onClick={addHere}>
          <Plus size={12} aria-hidden />
          Add transform
        </LayerButton>
      </div>
      <Group title={`Transforms on this layer · ${items.length}`}>
        {items.length === 0 ? (
          <p className="text-[12px] text-ink-2">None yet. Drag across bars on this layer’s row, or Add transform.</p>
        ) : (
          <ul className="space-y-0.5">
            {items.map((t) => (
              <li key={t.id}>
                <button
                  type="button"
                  onClick={() => useCustomizeUi.getState().setContext({ kind: "transform", id: t.id })}
                  className="flex w-full items-center justify-between rounded-[var(--radius-sm)] px-1.5 py-1 text-left text-[12px] text-ink hover:bg-paper-3"
                >
                  <span className="truncate">{t.name}</span>
                  <span className="tnum shrink-0 text-[11px] text-ink-3">
                    bars {barNumber(infoMap, infoMap.measures[barAt(infoMap, t.start)].number)}–{barNumber(infoMap, infoMap.measures[barAt(infoMap, t.end - 1e-3)].number)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Group>
    </section>
  );
}
