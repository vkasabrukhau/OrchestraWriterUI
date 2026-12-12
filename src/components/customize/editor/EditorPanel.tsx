"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { ArrowLeft, Trash2 } from "lucide-react";
import type { InfoMap } from "@/shared/info-map";
import type { DisplaySettings } from "@/shared/project-file";
import { SECTIONS, type Section } from "@/shared/sections";
import { partColor } from "@/lib/visualizer";
import { groupsOf } from "@/lib/visualizer/scene";
import { displayRules } from "@/lib/visualizer/glow/display-rules";
import { useProject } from "@/lib/store/project";
import { useEditor, usePartActivity } from "@/lib/store/editor";
import { useCustomizeUi, type EditorSectionId } from "@/lib/store/customize-ui";
import { clampPosition } from "@/lib/editor/commands";
import { cx } from "@/lib/utils/format";
import { Slider } from "@/components/ui/Slider";
import { Segmented } from "@/components/ui/Segmented";
import { Toggle } from "@/components/ui/Toggle";
import { Dyn } from "@/components/music/Dyn";
import { FieldBox, ToolButton, bareInput } from "@/components/editor/parts";
import { PanelSection } from "@/components/editor/PanelSection";
import { barNumber } from "@/components/music/bars";
import { HexInput, PercentField } from "./fields";
import { PartsList } from "./PartsList";
import { ColorGroups, GroupContext } from "./ColorGroups";
import { PaletteColor, PaletteSummary, Palettes } from "./palette";
import { LayerContext, MovementSettings, TransformContext } from "./TransformPanel";
import { STAGE_TEXT_MAX, layerStack, stageTextOn } from "@/shared/display";
import { Group, Row } from "./rules";
import { useClipUi } from "@/lib/store/effect-clips";
import { effectDef } from "@/lib/effects/registry";
import { EffectClipContext, EffectsOverview } from "../EffectsPanel";
import { MotifsPanel } from "../MotifsPanel";

/**
 * The Editor panel (ADR 0027, 0029, 0030): one vertical panel of collapsible
 * sections. What it edits follows the selection:
 * - Display (nothing selected): Parts, Color groups, Stage, Movement
 * - Part: a part picked on the Viewer or in the parts list
 * - Group: a color group opened from Color groups
 * - Transform: a transform on one of the Timeline's layers
 * - Layer: a Timeline layer (on/off, opacity, order for all its transforms)
 * - Effect: an effect clip on the Timeline's effects row (ADR 0039)
 */
export function EditorPanel({ infoMap, display }: { infoMap: InfoMap; display: DisplaySettings }) {
  const selectedId = useEditor((s) => s.selectedId);
  const context = useCustomizeUi((s) => s.context);
  const part = selectedId ? infoMap.instruments.find((i) => i.id === selectedId) : undefined;
  const group = context.kind === "group" ? groupsOf(infoMap, display).groups.find((g) => g.id === context.id) : undefined;
  const transform = context.kind === "transform" ? display.transforms?.find((t) => t.id === context.id) : undefined;
  const layer = context.kind === "layer" ? layerStack(display).find((x) => x.layer.id === context.id)?.layer : undefined;
  const effect = context.kind === "effect" ? display.effectClips?.find((c) => c.id === context.id) : undefined;

  // undo (or a delete elsewhere) can take away what the panel was showing: fall back to Display
  const missing = (context.kind === "group" && !group) || (context.kind === "transform" && !transform) || (context.kind === "layer" && !layer) || (context.kind === "effect" && !effect);
  useEffect(() => {
    if (missing) useCustomizeUi.getState().setContext({ kind: "global" });
  }, [missing]);

  const titleRef = useRef<HTMLHeadingElement>(null);
  const toGlobal = () => {
    useEditor.getState().select(null);
    useClipUi.getState().select(null);
    useCustomizeUi.getState().setContext({ kind: "global" });
    // the back button goes away: keep focus in the panel
    requestAnimationFrame(() => titleRef.current?.focus());
  };

  let title = "Display";
  let kind = "";
  let actions: ReactNode = null;
  let body: ReactNode;
  if (part) {
    title = part.name;
    kind = "Part";
    body = <PartContext infoMap={infoMap} display={display} id={part.id} />;
  } else if (group) {
    title = group.name;
    kind = "Color group";
    body = <GroupContext infoMap={infoMap} display={display} group={group} />;
  } else if (transform) {
    title = transform.name;
    kind = "Transform";
    actions = (
      <ToolButton
        label="Delete transform"
        size="sm"
        onClick={() => {
          useProject.getState().removeTransform(transform.id);
          toGlobal();
        }}
      >
        <Trash2 size={13} aria-hidden />
      </ToolButton>
    );
    body = <TransformContext infoMap={infoMap} display={display} clip={transform} />;
  } else if (layer) {
    title = layer.name;
    kind = "Layer";
    actions = (
      <ToolButton
        label="Delete layer and its transforms"
        size="sm"
        onClick={() => {
          useProject.getState().removeLayer(layer.id);
          toGlobal();
        }}
      >
        <Trash2 size={13} aria-hidden />
      </ToolButton>
    );
    body = <LayerContext infoMap={infoMap} display={display} layer={layer} />;
  } else if (effect) {
    title = effect.name;
    kind = effectDef(effect.effect).name;
    body = <EffectClipContext infoMap={infoMap} clip={effect} />;
  } else {
    body = <Sections infoMap={infoMap} display={display} />;
  }
  const global = !part && !group && !transform && !layer && !effect;

  return (
    <aside className="flex min-h-0 flex-1 flex-col bg-paper" aria-labelledby="editor-panel-title">
      <div className="flex h-9 shrink-0 items-center gap-1.5 border-b border-line px-2">
        {!global && (
          <>
            <button
              type="button"
              onClick={toGlobal}
              title={selectedId ? "Back to the whole display (Esc)" : "Back to the whole display"}
              className="focus-round flex h-6.5 shrink-0 items-center gap-1 rounded-[var(--radius-sm)] px-1.5 text-[12px] text-ink-2 hover:bg-paper-3 hover:text-ink"
            >
              <ArrowLeft size={13} aria-hidden />
              Display
            </button>
            <span aria-hidden className="text-ink-4">
              /
            </span>
          </>
        )}
        <h2 ref={titleRef} tabIndex={-1} id="editor-panel-title" className={cx("min-w-0 truncate text-[12px] font-semibold text-ink outline-none", global && "pl-1")}>
          {title}
        </h2>
        {kind && <span className="shrink-0 text-[11.5px] text-ink-2">{kind}</span>}
        <span className="ml-auto" />
        {actions}
      </div>
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">{body}</div>
    </aside>
  );
}

function Sections({ infoMap, display }: { infoMap: InfoMap; display: DisplaySettings }) {
  const open = useCustomizeUi((s) => s.openSections);
  const toggle = useCustomizeUi((s) => s.toggleSection);
  const section = (id: EditorSectionId, title: string, children: ReactNode, summary?: ReactNode) => (
    <PanelSection id={`editor-${id}`} title={title} summary={summary} open={open.includes(id)} onToggle={(solo) => toggle(id, solo)}>
      {children}
    </PanelSection>
  );
  const hidden = infoMap.instruments.length - display.visibleParts.length;
  const groupCount = groupsOf(infoMap, display).groups.length;
  const m = display.movement;
  const moving = m && (m.shake !== 1 || m.together !== 1 || m.pull);
  const clipCount = display.effectClips?.length ?? 0;
  const kept = useProject((s) => s.motifs?.motifs.filter((x) => x.status === "accepted").length ?? 0);
  return (
    <>
      {section("parts", "Parts", <PartsList infoMap={infoMap} display={display} />, hidden > 0 ? `${hidden} hidden` : `${infoMap.instruments.length}`)}
      {section("colors", "Color groups", <ColorGroups infoMap={infoMap} display={display} />, `${groupCount}`)}
      {section("palettes", "Palettes", <Palettes infoMap={infoMap} display={display} />, <PaletteSummary />)}
      {section("stage", "Stage", <StageSettings display={display} />)}
      {section("movement", "Movement", <MovementSettings infoMap={infoMap} display={display} />, moving ? "Changed" : undefined)}
      {section("effects", "Effects", <EffectsOverview infoMap={infoMap} />, clipCount > 0 ? `${clipCount}` : undefined)}
      {section("motifs", "Motifs", <MotifsPanel infoMap={infoMap} />, kept > 0 ? `${kept} kept` : undefined)}
    </>
  );
}

type LabelChoice = "off" | "sections" | "parts";

/** What the stage shows: glow size, labels and guides. The saved ones also apply to Preview and the video. */
function StageSettings({ display }: { display: DisplaySettings }) {
  const { setGlowScale, setShowLabels, setLabelMode, setReducedMotion, resetPositions } = useProject.getState();
  const showSeating = useEditor((s) => s.showSeating);
  const locked = useEditor((s) => s.locked);
  const labels: LabelChoice = display.showLabels ? display.labelMode : "off";
  const setLabels = (v: LabelChoice) => {
    const p = useProject.getState();
    // one undo step
    p.beginGesture();
    if (v === "off") setShowLabels(false);
    else {
      if (!display.showLabels) setShowLabels(true);
      if (display.labelMode !== v) setLabelMode(v);
    }
    p.endGesture();
  };
  const pct = Math.round(display.glowScale * 100);
  return (
    <div className="space-y-3">
      <Group title="Glow size">
        <div className="flex items-center gap-2">
          <Slider
            value={display.glowScale}
            onChange={(v) => setGlowScale(v, { merge: "glow" })}
            min={0.6}
            max={1.4}
            step={0.05}
            ariaLabel="Glow size"
            formatValue={(v) => `${Math.round(v * 100)}%`}
            className="h-5 flex-1"
          />
          <button
            type="button"
            onClick={() => setGlowScale(1)}
            title="Back to 100%"
            aria-label={`Glow size ${pct}%. Reset to 100%`}
            className="tnum w-10 shrink-0 text-right text-[12px] text-ink-2 hover:text-ink"
          >
            {pct}%
          </button>
        </div>
      </Group>

      <Group title="Labels">
        <Segmented<LabelChoice>
          size="sm"
          ariaLabel="Labels"
          value={labels}
          onChange={setLabels}
          options={[
            { value: "off", label: "Off" },
            { value: "sections", label: "Sections" },
            { value: "parts", label: "Every part" },
          ]}
        />
      </Group>

      <Group title="Also in Preview and the video">
        <SwitchRow label="Reduced motion" hint="Fades become instant switches" checked={display.reducedMotion} onChange={setReducedMotion} />
      </Group>

      <StageTextSettings display={display} />

      <Group title="Only while editing">
        <SwitchRow label="Seating guide" checked={showSeating} onChange={(v) => useEditor.getState().setShowSeating(v)} />
        <SwitchRow label="Lock positions" hint="Click selects; dragging is off (L)" checked={locked} onChange={(v) => useEditor.getState().setLocked(v)} />
      </Group>

      <button type="button" onClick={resetPositions} className="text-[12px] font-medium text-brass-3 hover:underline">
        Reset all positions
      </button>
    </div>
  );
}

/** The text besides the part labels, on the stage, in Preview and in the video (ADR 0045). */
function StageTextSettings({ display }: { display: DisplaySettings }) {
  const title = useProject((s) => s.summary?.title ?? "");
  const set = useProject.getState().setStageText;
  const text = display.stageText ?? {};
  const on = (key: Parameters<typeof stageTextOn>[1]) => stageTextOn(display, key);
  // false is saved; true goes back to the default (absent)
  const flip = (key: Parameters<typeof stageTextOn>[1]) => (v: boolean) => set({ [key]: v ? undefined : false });
  return (
    <Group title="Text on screen">
      <SwitchRow label="Color key" hint={display.showLabels ? "Shows when labels are off" : undefined} checked={on("colorKey")} onChange={flip("colorKey")} />
      <SwitchRow label="Transform notes" hint="What a transform changes" checked={on("notes")} onChange={flip("notes")} />
      <SwitchRow label="Effects key" checked={on("effectsKey")} onChange={flip("effectsKey")} />
      {on("effectsKey") && (
        <WordsField label="Heading" value={text.effectsKeyTitle} placeholder="Motifs or Effects, by what it lists" onChange={(v) => set({ effectsKeyTitle: v }, { merge: "stage-text-key" })} ariaLabel="Effects key heading" />
      )}
      <SwitchRow label="Caption" hint="Title and bar, along the bottom" checked={on("caption")} onChange={flip("caption")} />
      {on("caption") && (
        <>
          <WordsField label="Title" value={text.captionTitle} initial={title} placeholder={title} onChange={(v) => set({ captionTitle: v }, { merge: "stage-text-title" })} ariaLabel="Caption title" />
          <SwitchRow label="Bar number" checked={on("barNumber")} onChange={flip("barNumber")} />
        </>
      )}
      <p className="text-[11.5px] leading-snug text-ink-2">Leave a field empty to drop that text. To reword a line in the effects key, rename its clip.</p>
    </Group>
  );
}

/** Text with a default: unset shows `initial` (or the placeholder); empty means none; "Default" puts it back. */
function WordsField({
  label,
  value,
  initial = "",
  placeholder,
  onChange,
  ariaLabel,
}: {
  label: string;
  value: string | undefined;
  initial?: string;
  placeholder: string;
  onChange: (v: string | undefined) => void;
  ariaLabel: string;
}) {
  return (
    <div className="flex items-center gap-2 pl-3">
      <span className="w-12 shrink-0 text-[11.5px] text-ink-2">{label}</span>
      <FieldBox className="min-w-0 flex-1">
        <input
          type="text"
          value={value ?? initial}
          placeholder={value === "" ? "None" : placeholder}
          maxLength={STAGE_TEXT_MAX}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              (e.target as HTMLInputElement).blur();
            }
          }}
          aria-label={ariaLabel}
          className={bareInput}
        />
      </FieldBox>
      {value !== undefined && (
        <button type="button" onClick={() => onChange(undefined)} className="shrink-0 text-[11.5px] font-medium text-brass-3 hover:underline" title="Back to the default">
          Default
        </button>
      )}
    </div>
  );
}

function SwitchRow({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex min-h-7 items-center gap-2">
      <div className="min-w-0 flex-1">
        <span className="block text-[12px] text-ink">{label}</span>
        {hint && <span className="block text-[11.5px] text-ink-2">{hint}</span>}
      </div>
      <Toggle size="sm" checked={checked} onChange={onChange} ariaLabel={label} />
    </div>
  );
}

function PartContext({ infoMap, display, id }: { infoMap: InfoMap; display: DisplaySettings; id: string }) {
  const { setPartColor, setPartSection, setPosition, setVisible, soloPart, moveToGroup } = useProject.getState();
  const dynamic = usePartActivity((s) => s.activity[id] ?? null);
  const inst = infoMap.instruments.find((i) => i.id === id)!;
  const section: Section = display.sections[id] ?? inst.section;
  const color = partColor(infoMap, display, id);
  const custom = Boolean(display.colors[id]);
  const on = display.visibleParts.includes(id);
  const pos = display.positions[id] ?? { x: 0.5, y: 0.5 };
  const soloed = display.visibleParts.length === 1 && display.visibleParts[0] === id;
  const { groups, groupOf } = groupsOf(infoMap, display);
  const group = groups.find((g) => g.id === groupOf[id]);
  const index = infoMap.instruments.findIndex((i) => i.id === id);
  const touching = displayRules(infoMap, display).transforms.filter((t) => t.mask[index]);
  const bar = (t: number) => {
    let n = infoMap.measures[0]?.number ?? 1;
    for (const m of infoMap.measures) if (m.startTime <= t + 1e-6) n = m.number;
    return barNumber(infoMap, n);
  };

  return (
    <section aria-label="Selected part" className="space-y-1.5 px-3 py-2.5">
      <p className="flex min-h-6 items-center gap-1.5 text-[12px] text-ink-2">
        {!on ? (
          "Hidden: not on the stage, in Preview or in the video."
        ) : dynamic ? (
          <>
            Playing now <Dyn value={dynamic} size="sm" className="text-ink" />
          </>
        ) : (
          "Not playing at this moment"
        )}
      </p>
      <Row label="Shown">
        <Toggle size="sm" checked={on} onChange={(v) => setVisible(id, v)} ariaLabel={`Show ${inst.name}`} />
        <button type="button" onClick={() => soloPart(id)} className="ml-auto text-[12px] font-medium text-brass-3 hover:underline">
          {soloed ? "Show the other parts" : "Show only this part"}
        </button>
      </Row>
      <Row label="Section" htmlFor="part-section">
        <FieldBox className="flex-1 pr-1.5">
          <select id="part-section" value={section} onChange={(e) => setPartSection(id, e.target.value as Section)} aria-label="Section" className={cx(bareInput, "cursor-pointer")}>
            {SECTIONS.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </FieldBox>
      </Row>
      <Row label="Color group" htmlFor="part-group">
        <FieldBox className="flex-1 pr-1.5">
          <select id="part-group" value={group?.id ?? ""} onChange={(e) => moveToGroup([id], e.target.value)} aria-label="Color group" className={cx(bareInput, "cursor-pointer")}>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </FieldBox>
        {group && (
          <button type="button" onClick={() => {
              useEditor.getState().select(null);
              useCustomizeUi.getState().setContext({ kind: "group", id: group.id });
            }} className="shrink-0 text-[12px] font-medium text-brass-3 hover:underline">
            Edit
          </button>
        )}
      </Row>
      <Row label="Color">
        <FieldBox className="flex-1">
          <PaletteColor value={color} onChange={(c) => setPartColor(id, c, { merge: `color:${id}` })} onPick={(c) => setPartColor(id, c)} label={`${inst.name} color`} />
          <HexInput id="part-hex" value={color} onCommit={(hex) => setPartColor(id, hex)} />
        </FieldBox>
      </Row>
      <div className="flex min-h-5 items-center pl-22 text-[12px]">
        {/* stays in place (disabled) after use, so focus isn't lost */}
        <button
          type="button"
          onClick={() => setPartColor(id, null)}
          disabled={!custom}
          className="text-brass-3 hover:underline disabled:cursor-default disabled:text-ink-2 disabled:no-underline"
        >
          {custom ? `Use the ${group?.name ?? section} color again` : `Uses the ${group?.name ?? section} color`}
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2 pt-1">
        <PercentField id="pos-x" label="Position X" hint="from left" value={pos.x} onCommit={(x) => setPosition(id, clampPosition({ x, y: pos.y }))} />
        <PercentField id="pos-y" label="Position Y" hint="from back" value={pos.y} onCommit={(y) => setPosition(id, clampPosition({ x: pos.x, y }))} />
      </div>
      <div className="space-y-1 pt-2">
        <h3 className="text-[11.5px] font-medium text-ink-2">Transforms on this part</h3>
        {touching.length === 0 ? (
          <p className="text-[12px] text-ink-2">None.</p>
        ) : (
          <ul className="space-y-0.5">
            {touching.map(({ t }) => (
              <li key={t.id}>
                <button
                  type="button"
                  onClick={() => {
                    useEditor.getState().select(null);
                    useCustomizeUi.getState().setContext({ kind: "transform", id: t.id });
                  }}
                  className="text-[12px] text-brass-3 hover:underline"
                >
                  {t.name} · bars {bar(t.start)}–{bar(t.end - 1e-3)}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
