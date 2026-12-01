"use client";

import type { ReactNode } from "react";
import { ArrowLeft, Eye, EyeOff, Trash2 } from "lucide-react";
import type { InfoMap } from "@/shared/info-map";
import type { DisplaySettings } from "@/shared/project-file";
import { SECTIONS, SECTION_ORDER, type Section } from "@/shared/sections";
import { partColor } from "@/lib/visualizer";
import { useProject } from "@/lib/store/project";
import { useEditor } from "@/lib/store/editor";
import { useCustomizeUi, type EditorSectionId, type TransformClip } from "@/lib/store/customize-ui";
import { clampPosition } from "@/lib/editor/commands";
import { cx } from "@/lib/utils/format";
import { Slider } from "@/components/ui/Slider";
import { Segmented } from "@/components/ui/Segmented";
import { FieldBox, ToolButton, bareInput } from "@/components/editor/parts";
import { PanelSection } from "@/components/editor/PanelSection";
import { barNumber } from "@/components/music/bars";
import { ColorSwatch } from "../ColorSwatch";
import { HexInput, PercentField } from "./fields";

/**
 * The Editor panel (ADR 0027): one vertical panel of collapsible sections,
 * like the Sync sidebar. What it edits follows the selection:
 * - Global (Main track): Basic, Movement, Effects for the whole piece
 * - Part: a part picked on the Viewer
 * - Transform: a clip on the Timeline, with the same sections plus its mode
 * - Effect: a short effect on the Timeline
 *
 * Only the MVP controls are live (section colors, glow size, the part's
 * fields). Mappings, movement and effects are laid out but disabled until
 * their ADR (later phase): hue stays the section, brightness the written
 * dynamic.
 */
export function EditorPanel({ infoMap, display }: { infoMap: InfoMap; display: DisplaySettings }) {
  const selectedId = useEditor((s) => s.selectedId);
  const context = useCustomizeUi((s) => s.context);
  const transforms = useCustomizeUi((s) => s.transforms);
  const effects = useCustomizeUi((s) => s.effects);
  const part = selectedId ? infoMap.instruments.find((i) => i.id === selectedId) : undefined;
  const transform = context.kind === "transform" ? transforms.find((t) => t.id === context.id) : undefined;
  const effect = context.kind === "effect" ? effects.find((e) => e.id === context.id) : undefined;

  const toGlobal = () => {
    useEditor.getState().select(null);
    useCustomizeUi.getState().setContext({ kind: "global" });
  };

  let title = "Main";
  let kind = "Whole piece";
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
          <ToolButton label="Back to Main" size="sm" onClick={toGlobal}>
            <ArrowLeft size={13} aria-hidden />
          </ToolButton>
        )}
        <h2 id="editor-panel-title" className={cx("min-w-0 truncate text-[12px] font-semibold text-ink", global && "pl-1")}>
          {title}
        </h2>
        <span className="shrink-0 text-[11px] text-ink-3">{kind}</span>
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
  const section = (id: EditorSectionId, title: string, children: ReactNode) => (
    <PanelSection id={`editor-${id}`} title={title} open={open.includes(id)} onToggle={(solo) => toggle(id, solo)}>
      {children}
    </PanelSection>
  );
  return (
    <>
      {section("basic", "Basic", <Basic infoMap={infoMap} display={display} live={live} />)}
      {section("movement", "Movement", <Movement />)}
      {section("effects", "Effects", <p className="text-[11.5px] text-ink-3">No effects yet.</p>)}
    </>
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
              className={cx(!live && "pointer-events-none opacity-45")}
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
  const { setPartColor, setPartSection, setPosition, setVisible } = useProject.getState();
  const inst = infoMap.instruments.find((i) => i.id === id)!;
  const section: Section = display.sections[id] ?? inst.section;
  const color = partColor(infoMap, display, id);
  const custom = Boolean(display.colors[id]);
  const on = display.visibleParts.includes(id);
  const pos = display.positions[id] ?? { x: 0.5, y: 0.5 };

  return (
    <section aria-label="Selected part" className="space-y-1.5 px-3 py-2.5">
      <h2 className="sr-only">{inst.name}</h2>
      <Row label="Visible">
        <button
          type="button"
          onClick={() => setVisible(id, !on)}
          aria-label={on ? `Hide ${inst.name}` : `Show ${inst.name}`}
          aria-pressed={on}
          className="grid h-6.5 w-6.5 place-items-center rounded-[var(--radius-sm)] text-ink-2 hover:bg-paper-3 hover:text-ink"
        >
          {on ? <Eye size={14} aria-hidden /> : <EyeOff size={14} aria-hidden className="text-ink-3" />}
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
        {custom && (
          <button type="button" onClick={() => setPartColor(id, null)} className="shrink-0 text-[11px] text-brass-3 hover:underline">
            Reset
          </button>
        )}
      </Row>
      <div className="grid grid-cols-2 gap-2 pt-1">
        <PercentField id="pos-x" label="Position X" value={pos.x} onCommit={(x) => setPosition(id, clampPosition({ x, y: pos.y }))} />
        <PercentField id="pos-y" label="Position Y" value={pos.y} onCommit={(y) => setPosition(id, clampPosition({ x: pos.x, y }))} />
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
      <h3 className="text-[11px] font-medium text-ink-3">{title}</h3>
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
