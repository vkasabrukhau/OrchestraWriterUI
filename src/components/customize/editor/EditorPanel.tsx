"use client";

import { useRef, type ReactNode } from "react";
import { ArrowLeft, Trash2 } from "lucide-react";
import type { InfoMap } from "@/shared/info-map";
import type { DisplaySettings } from "@/shared/project-file";
import { DEFAULT_SECTION_COLORS, SECTIONS, SECTION_ORDER, type Section } from "@/shared/sections";
import { partColor } from "@/lib/visualizer";
import { useProject } from "@/lib/store/project";
import { useEditor, usePartActivity } from "@/lib/store/editor";
import { useCustomizeUi, type EditorSectionId, type TransformClip } from "@/lib/store/customize-ui";
import { clampPosition } from "@/lib/editor/commands";
import { SHOW_LATER_PHASE } from "@/lib/editor/later-phase";
import { cx } from "@/lib/utils/format";
import { Slider } from "@/components/ui/Slider";
import { Segmented } from "@/components/ui/Segmented";
import { Toggle } from "@/components/ui/Toggle";
import { Dyn } from "@/components/music/Dyn";
import { FieldBox, ToolButton, bareInput } from "@/components/editor/parts";
import { PanelSection } from "@/components/editor/PanelSection";
import { barNumber } from "@/components/music/bars";
import { ColorSwatch } from "../ColorSwatch";
import { HexInput, PercentField } from "./fields";
import { PartsList } from "./PartsList";

/**
 * The Editor panel (ADR 0027): one vertical panel of collapsible sections,
 * like the Sync sidebar. What it edits follows the selection:
 * - Display (nothing selected): Parts, Colors and Stage for the whole piece
 * - Part: a part picked on the Viewer or in the parts list
 * - Transform: a clip on the Timeline, with the same sections plus its mode
 * - Effect: a short effect on the Timeline
 *
 * Only MVP controls are shown (ADR 0029). Mappings, movement, effects and the
 * Timeline's clips are later phase: their code is kept behind
 * `SHOW_LATER_PHASE`; hue stays the section, brightness the written dynamic.
 */
export function EditorPanel({ infoMap, display }: { infoMap: InfoMap; display: DisplaySettings }) {
  const selectedId = useEditor((s) => s.selectedId);
  const context = useCustomizeUi((s) => s.context);
  const transforms = useCustomizeUi((s) => s.transforms);
  const effects = useCustomizeUi((s) => s.effects);
  const part = selectedId ? infoMap.instruments.find((i) => i.id === selectedId) : undefined;
  const transform = context.kind === "transform" ? transforms.find((t) => t.id === context.id) : undefined;
  const effect = context.kind === "effect" ? effects.find((e) => e.id === context.id) : undefined;

  const titleRef = useRef<HTMLHeadingElement>(null);
  const toGlobal = () => {
    useEditor.getState().select(null);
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
  } else if (transform) {
    title = transform.name;
    kind = "Transform";
    actions = (
      <ToolButton label="Delete transform" size="sm" onClick={() => useCustomizeUi.getState().removeTransform(transform.id)}>
        <Trash2 size={13} aria-hidden />
      </ToolButton>
    );
    body = <TransformContext infoMap={infoMap} display={display} clip={transform} />;
  } else if (effect) {
    title = effect.name;
    kind = "Effect";
    actions = (
      <ToolButton label="Delete effect" size="sm" onClick={() => useCustomizeUi.getState().removeEffect(effect.id)}>
        <Trash2 size={13} aria-hidden />
      </ToolButton>
    );
    body = <EffectContext />;
  } else {
    body = <Sections infoMap={infoMap} display={display} live />;
  }
  const global = !part && !transform && !effect;

  return (
    <aside className="flex min-h-0 flex-1 flex-col bg-paper" aria-labelledby="editor-panel-title">
      <div className="flex h-9 shrink-0 items-center gap-1.5 border-b border-line px-2">
        {!global && (
          <>
            <button
              type="button"
              onClick={toGlobal}
              title="Back to the whole display (Esc)"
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

/* ------------------------------------------------------------------ */
/* Basic · Movement · Effects                                           */
/* ------------------------------------------------------------------ */

function Sections({ infoMap, display, live }: { infoMap: InfoMap; display: DisplaySettings; live: boolean }) {
  const open = useCustomizeUi((s) => s.openSections);
  const toggle = useCustomizeUi((s) => s.toggleSection);
  const section = (id: EditorSectionId, title: string, children: ReactNode, summary?: ReactNode) => (
    <PanelSection id={`editor-${id}`} title={title} summary={summary} open={open.includes(id)} onToggle={(solo) => toggle(id, solo)}>
      {children}
    </PanelSection>
  );
  if (!SHOW_LATER_PHASE && live) {
    const hidden = infoMap.instruments.length - display.visibleParts.length;
    return (
      <>
        {section("parts", "Parts", <PartsList infoMap={infoMap} display={display} />, hidden > 0 ? `${hidden} hidden` : `${infoMap.instruments.length}`)}
        {section("colors", "Colors", <Colors infoMap={infoMap} display={display} />)}
        {section("stage", "Stage", <StageSettings display={display} />)}
      </>
    );
  }
  return (
    <>
      {section("basic", "Basic", <Basic infoMap={infoMap} display={display} live={live} />)}
      {section("movement", "Movement", <Movement />)}
      {section("effects", "Effects", <p className="text-[11.5px] text-ink-3">No effects yet.</p>)}
    </>
  );
}

/** Section colors, with the encoding spelled out: color = section, brightness = written dynamic. */
function Colors({ infoMap, display }: { infoMap: InfoMap; display: DisplaySettings }) {
  const { setSectionColor, resetColors } = useProject.getState();
  const present = SECTION_ORDER.filter((s) => infoMap.instruments.some((i) => (display.sections[i.id] ?? i.section) === s));
  const custom = Object.keys(display.colors).length > 0 || present.some((s) => display.sectionColors[s]?.toLowerCase() !== DEFAULT_SECTION_COLORS[s].toLowerCase());
  return (
    <div className="space-y-2.5">
      <p className="text-[12px] leading-snug text-ink-2">Color shows the section. Brightness shows the written dynamic, from pp to fff.</p>
      <Group title="Section colors" region="Section colors">
        {present.map((s) => (
          <Row key={s} label={s}>
            <ColorSwatch shape="square" value={display.sectionColors[s]} onChange={(c) => setSectionColor(s, c, { merge: `section-color:${s}` })} label={`${s} color`} />
          </Row>
        ))}
      </Group>
      <p className="text-[12px] text-ink-2">To color one part on its own, select it.</p>
      <button type="button" onClick={resetColors} disabled={!custom} className="text-[12px] font-medium text-brass-3 hover:underline disabled:cursor-default disabled:text-ink-4 disabled:no-underline">
        Reset all colors
      </button>
    </div>
  );
}

type LabelChoice = "off" | "sections" | "parts";

/** What the stage shows: glow size, labels and guides. The saved ones also apply to Preview and the video. */
function StageSettings({ display }: { display: DisplaySettings }) {
  const { setGlowScale, setShowLabels, setLabelMode, setReducedMotion, resetPositions } = useProject.getState();
  const showSeating = useEditor((s) => s.showSeating);
  const showLegend = useEditor((s) => s.showLegend);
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

      <Group title="Only while editing">
        <SwitchRow label="Seating guide" checked={showSeating} onChange={(v) => useEditor.getState().setShowSeating(v)} />
        <SwitchRow label="Dynamics legend" checked={showLegend} onChange={(v) => useEditor.getState().setShowLegend(v)} />
        <SwitchRow label="Lock positions" hint="Click selects; dragging is off (L)" checked={locked} onChange={(v) => useEditor.getState().setLocked(v)} />
      </Group>

      <button type="button" onClick={resetPositions} className="text-[12px] font-medium text-brass-3 hover:underline">
        Reset all positions
      </button>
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

function Basic({ infoMap, display, live }: { infoMap: InfoMap; display: DisplaySettings; live: boolean }) {
  const { setSectionColor, setGlowScale } = useProject.getState();
  const present = SECTION_ORDER.filter((s) => infoMap.instruments.some((i) => (display.sections[i.id] ?? i.section) === s));
  return (
    <div className="space-y-3.5">
      <Group title="Colors" region="Section colors">
        {present.map((s) => (
          <Row key={s} label={s}>
            <ColorSwatch
              shape="square"
              value={display.sectionColors[s]}
              onChange={(c) => setSectionColor(s, c, { merge: `section-color:${s}` })}
              label={`${s} color`}
              disabled={!live}
            />
          </Row>
        ))}
      </Group>

      <Group title="Shape">
        <Row label="Shape">
          <DisabledSelect value="Glow" />
        </Row>
        <Row label="Size">
          <Slider
            value={display.glowScale}
            onChange={(v) => setGlowScale(v, { merge: "glow" })}
            min={0.6}
            max={1.4}
            step={0.05}
            ariaLabel="Glow size"
            formatValue={(v) => `${Math.round(v * 100)}%`}
            disabled={!live}
            className={cx("h-5 flex-1", !live && "opacity-50")}
          />
        </Row>
      </Group>

      {/* later phase (custom mappings): laid out, not wired; defaults are the MVP encoding */}
      <Group title="Color components">
        <MappingRow label="Hue" source="Section" />
        <MappingRow label="Brightness" source="Dynamics" />
        <MappingRow label="Saturation" source="Fixed" />
      </Group>
    </div>
  );
}

function MappingRow({ label, source }: { label: string; source: string }) {
  return (
    <div className="space-y-1">
      <Row label={label}>
        <DisabledSelect value={source} ariaLabel={`${label} follows`} />
      </Row>
      <Row label="Range">
        <Slider value={1} onChange={() => {}} min={0} max={1} step={0.01} ariaLabel={`${label} range`} disabled className="h-5 flex-1 opacity-50" />
      </Row>
    </div>
  );
}

function Movement() {
  return (
    <div className="space-y-1.5">
      <Row label="Shake">
        <Slider value={0} onChange={() => {}} min={0} max={1} step={0.01} ariaLabel="Shake amount" disabled className="h-5 flex-1 opacity-50" />
      </Row>
      <Row label="Shake with">
        <DisabledSelect value="Dynamics" ariaLabel="Shake with" />
      </Row>
      <Row label="Pull toward">
        <DisabledSelect value="No point" ariaLabel="Pull toward" />
      </Row>
      <Row label="Strength">
        <Slider value={0} onChange={() => {}} min={0} max={1} step={0.01} ariaLabel="Pull strength" disabled className="h-5 flex-1 opacity-50" />
      </Row>
      <Row label="Together">
        <Slider value={0} onChange={() => {}} min={0} max={1} step={0.01} ariaLabel="Move together" disabled className="h-5 flex-1 opacity-50" />
      </Row>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Contexts                                                             */
/* ------------------------------------------------------------------ */

function TransformContext({ infoMap, display, clip }: { infoMap: InfoMap; display: DisplaySettings; clip: TransformClip }) {
  const update = useCustomizeUi((s) => s.updateTransform);
  const bar = (t: number) => {
    const m = infoMap.measures.findLast((x) => x.startTime <= t + 1e-6) ?? infoMap.measures[0];
    return m ? barNumber(infoMap, m.number) : "1";
  };
  return (
    <>
      <div className="space-y-1.5 border-b border-line px-3 py-2.5">
        <Row label="Mode">
          <Segmented
            size="sm"
            ariaLabel="Mode"
            value={clip.mode}
            onChange={(mode) => update(clip.id, { mode })}
            options={[
              { value: "stack", label: "Stack" },
              { value: "override", label: "Override" },
            ]}
          />
        </Row>
        <Row label="Bars">
          <span className="tnum text-[12px] text-ink">
            {bar(clip.start)}–{bar(clip.end)}
          </span>
        </Row>
      </div>
      <Sections infoMap={infoMap} display={display} live={false} />
    </>
  );
}

function EffectContext() {
  return (
    <div className="space-y-1.5 px-3 py-2.5">
      <Row label="Effect">
        <DisabledSelect value="Flash" ariaLabel="Effect" />
      </Row>
    </div>
  );
}

function PartContext({ infoMap, display, id }: { infoMap: InfoMap; display: DisplaySettings; id: string }) {
  const { setPartColor, setPartSection, setPosition, setVisible, soloPart } = useProject.getState();
  const dynamic = usePartActivity((s) => s.activity[id] ?? null);
  const inst = infoMap.instruments.find((i) => i.id === id)!;
  const section: Section = display.sections[id] ?? inst.section;
  const color = partColor(infoMap, display, id);
  const custom = Boolean(display.colors[id]);
  const on = display.visibleParts.includes(id);
  const pos = display.positions[id] ?? { x: 0.5, y: 0.5 };
  const soloed = display.visibleParts.length === 1 && display.visibleParts[0] === id;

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
      <Row label="Section">
        <FieldBox className="flex-1 pr-1.5">
          <select value={section} onChange={(e) => setPartSection(id, e.target.value as Section)} aria-label="Section" className={cx(bareInput, "cursor-pointer")}>
            {SECTIONS.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </FieldBox>
      </Row>
      <Row label="Color">
        <FieldBox className="flex-1">
          <ColorSwatch shape="square" value={color} onChange={(c) => setPartColor(id, c, { merge: `color:${id}` })} label={`${inst.name} color`} />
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
          {custom ? `Use the ${section} color again` : `Uses the ${section} color`}
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2 pt-1">
        <PercentField id="pos-x" label="Position X" hint="from left" value={pos.x} onCommit={(x) => setPosition(id, clampPosition({ x, y: pos.y }))} />
        <PercentField id="pos-y" label="Position Y" hint="from back" value={pos.y} onCommit={(y) => setPosition(id, clampPosition({ x: pos.x, y }))} />
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Small pieces                                                         */
/* ------------------------------------------------------------------ */

function Group({ title, region, children }: { title: string; region?: string; children: ReactNode }) {
  return (
    <div role={region ? "region" : undefined} aria-label={region} className="space-y-1.5">
      <h3 className="text-[11.5px] font-medium text-ink-2">{title}</h3>
      {children}
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-7 items-center gap-2">
      <span className="w-20 shrink-0 truncate text-[12px] text-ink-2">{label}</span>
      <div className="flex min-w-0 flex-1 items-center gap-2">{children}</div>
    </div>
  );
}

/** A select that is laid out but not wired yet (later phase). */
function DisabledSelect({ value, ariaLabel }: { value: string; ariaLabel?: string }) {
  return (
    <FieldBox className="flex-1 opacity-50">
      <select disabled value={value} aria-label={ariaLabel} className={cx(bareInput, "cursor-not-allowed")} onChange={() => {}}>
        <option>{value}</option>
      </select>
    </FieldBox>
  );
}
