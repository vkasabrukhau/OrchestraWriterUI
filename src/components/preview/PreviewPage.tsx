"use client";

import { membersColor } from "@/lib/visualizer/scene";
import { useCallback, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Maximize2, SlidersHorizontal, Type, Waves } from "lucide-react";
import { Popover } from "radix-ui";
import { StageTextSettings } from "@/components/visualizer/StageTextSettings";
import { EFFECT_TYPES, type EffectType } from "@/shared/effect-clips";
import { EffectVisibility } from "@/components/effects/EffectVisibility";
import { DYNAMIC_INDEX, type Dynamic } from "@/shared/dynamics";
import { SECTION_ORDER } from "@/shared/sections";
import type { DisplaySettings } from "@/shared/project-file";
import type { InfoMap } from "@/shared/info-map";
import type { ProjectSummary } from "@/shared/domain";
import { useProject } from "@/lib/store/project";
import { usePlayback } from "@/lib/store/playback";
import { useProjectTiming } from "@/lib/store/useProjectTiming";
import { partColor } from "@/lib/visualizer";
import { cx } from "@/lib/utils/format";
import { Stage } from "@/components/visualizer/Stage";
import { showAllParts } from "@/lib/editor/show-all";
import { useWaveform } from "@/components/visualizer/useWaveform";
import { useGlowSources } from "@/lib/visualizer/glow/useGlowSources";
import { Transport } from "@/components/music/Transport";
import { ScoreView } from "@/components/music/ScoreView";
import { Dyn } from "@/components/music/Dyn";
import { DynamicLegend } from "@/components/music/DynamicLegend";
import { NeedsScore } from "@/components/music/NeedsScore";
import { barBeatText, barNumber } from "@/components/music/bars";
import { Button } from "@/components/ui/Button";
import { Toggle } from "@/components/ui/Toggle";
import { Tooltip } from "@/components/ui/Tooltip";
import { Dot } from "@/components/shell/PageHeader";
import { PendingMarkersNotice } from "@/components/sync/PendingMarkersNotice";

type PartFrame = { id: string; playing: boolean; dynamic: Dynamic; level: number };

/** The page's collapsible panels (the spec's visualizer, score viewer and orchestra viewer), in page order. */
const PANELS = [
  { key: "stage", name: "Visualizer" },
  { key: "score", name: "Score" },
  { key: "orchestra", name: "Orchestra viewer" },
] as const;
type PanelKey = (typeof PANELS)[number]["key"];

export function PreviewPage({ projectId }: { projectId: string }) {
  const summary = useProject((s) => s.summary);
  const infoMap = useProject((s) => s.infoMap);
  const display = useProject((s) => s.display);
  if (!summary || !infoMap || !display) return <NeedsScore projectId={projectId} title="Preview" />;
  return <PreviewView projectId={projectId} summary={summary} infoMap={infoMap} display={display} />;
}

function PreviewView({ projectId, summary, infoMap, display }: { projectId: string; summary: ProjectSummary; infoMap: InfoMap; display: DisplaySettings }) {
  const router = useRouter();
  const storePeaks = useProject((s) => s.peaks);
  const setStage = useProject((s) => s.setStage);
  const setShowLabels = useProject((s) => s.setShowLabels);
  const setReducedMotion = useProject((s) => s.setReducedMotion);
  const setShowMotifs = useProject((s) => s.setShowMotifs);
  const motifs = useProject((s) => s.motifs);
  const clipMode = useProject((s) => s.display?.motifMode === "clips");
  const hasClips = useProject((s) => (s.display?.effectClips ?? []).some((c) => c.enabled && c.parts.length > 0));
  // the toggle covers whatever drives the effect: kept motifs, or effect clips (ADR 0036)
  const hasKeptMotifs = clipMode ? hasClips : (motifs?.motifs.some((m) => m.status === "accepted") ?? false);
  // one switch per effect type the project draws (ADR 0040): the clip types in clips mode, note rings for kept motifs
  const clipTypes = useProject((s) => (s.display?.effectClips ?? []).filter((c) => c.enabled && c.parts.length > 0).map((c) => c.effect).join(","));
  const usedTypes = useMemo(() => (clipMode ? EFFECT_TYPES.filter((t) => clipTypes.split(",").includes(t)) : (["note-rings"] as EffectType[])), [clipMode, clipTypes]);
  const { clock, measureAt, seekMeasure, toScore, hasRecording, aligned } = useProjectTiming();
  const peaks = useWaveform({ peaks: storePeaks, infoMap });
  const sources = useGlowSources(infoMap);

  const [measure, setMeasure] = useState(() => measureAt(usePlayback.getState().time));
  const [frame, setFrame] = useState<PartFrame[]>([]);
  const [panels, setPanels] = useState<Record<PanelKey, boolean>>({ stage: true, score: true, orchestra: false });
  const toggle = (k: PanelKey) => setPanels((p) => ({ ...p, [k]: !p[k] }));
  const stageRef = useRef<HTMLDivElement>(null);
  const uid = useId();
  const panelId = (k: PanelKey) => `${uid}-${k}`;

  const onFrame = useCallback((parts: PartFrame[]) => setFrame(parts), []);
  const onMeasure = useCallback((m: number) => setMeasure(m), []);

  const visible = useMemo(() => new Set(display.visibleParts), [display.visibleParts]);
  const total = infoMap.measures.length;
  const confidence =
    summary.averageConfidence ?? (aligned.length > 0 ? aligned.reduce((s, a) => s + a.confidence, 0) / aligned.length : null);

  // "What's playing": strings part by part, other sections grouped (as in the mockup).
  const rows = useMemo(() => {
    const byId = new Map(frame.map((f) => [f.id, f]));
    const out: Array<{ key: string; label: string; color: string; dynamic: Dynamic | null; playing: boolean; level: number }> = [];
    for (const section of SECTION_ORDER) {
      const members = infoMap.instruments.filter((i) => visible.has(i.id) && (display.sections[i.id] ?? i.section) === section);
      if (members.length === 0) continue;
      if (section === "Strings") {
        for (const m of members) {
          const f = byId.get(m.id);
          out.push({ key: m.id, label: m.name, color: partColor(infoMap, display, m.id), dynamic: f?.playing ? f.dynamic : null, playing: !!f?.playing, level: f?.level ?? 0 });
        }
      } else {
        let dyn: Dynamic | null = null;
        let level = 0;
        for (const m of members) {
          const f = byId.get(m.id);
          if (f?.playing && (dyn === null || DYNAMIC_INDEX[f.dynamic] > DYNAMIC_INDEX[dyn])) dyn = f.dynamic;
          level = Math.max(level, f?.level ?? 0);
        }
        out.push({ key: section, label: section, color: membersColor(infoMap, display, members.map((m) => m.id)), dynamic: dyn, playing: dyn !== null, level });
      }
    }
    return out;
  }, [frame, infoMap, display, visible]);

  const goExport = () => {
    setStage("export");
    router.push(`/projects/${projectId}/export`);
  };
  const fullscreen = () => {
    const el = stageRef.current;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen?.();
    else void el.requestFullscreen?.();
  };

  return (
    // One column, no wider than lets the header, the stage, the transport and the row under it fit in the
    // window: the stage is the largest thing on the page (ADR 0048) and nothing sits beside it. Full screen lifts the cap.
    <div className="fade-up mx-auto w-full max-w-[max(36rem,calc((100dvh-15.5rem)*16/9))]">
      <header className="mb-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-4 gap-y-1">
          {/* the page's one heading: the music's own name, so it is set in the serif */}
          <h1 className="display min-w-0 text-[1.375rem]">
            {summary.title} {summary.subtitle && <em>{summary.subtitle}</em>}
          </h1>
          <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-ink-3">
            {summary.movement && (
              <>
                <span>{summary.movement}</span>
                <Dot />
              </>
            )}
            <span className="tnum">
              bar {barNumber(infoMap, measure)} of {total}
            </span>
            <Dot />
            <span className="tnum">
              {display.visibleParts.length} of {infoMap.instruments.length} parts shown
            </span>
            {hasRecording && confidence !== null && (
              <>
                <Dot />
                <span className="tnum">{Math.round(confidence)}% sync confidence</span>
              </>
            )}
            <Dot />
            <span>{hasRecording ? "Uploaded recording" : "Generated from score"}</span>
          </p>
        </div>
        <div className="flex items-center gap-1">
          {/* the step rail above goes to the same two places, so these stay quiet */}
          {hasRecording && (
            <Tooltip label="Edit sync" side="bottom">
              <Button href={`/projects/${projectId}/sync`} variant="ghost" size="icon-sm" aria-label="Edit sync">
                <Waves size={15} aria-hidden />
              </Button>
            </Tooltip>
          )}
          <Tooltip label="Edit display" side="bottom">
            <Button href={`/projects/${projectId}/customize`} variant="ghost" size="icon-sm" aria-label="Edit display">
              <SlidersHorizontal size={15} aria-hidden />
            </Button>
          </Tooltip>
          <Popover.Root>
            <Tooltip label="Caption, keys and notes on the stage and in the video" side="bottom">
              <Popover.Trigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label="Text">
                  <Type size={15} aria-hidden />
                </Button>
              </Popover.Trigger>
            </Tooltip>
            <Popover.Portal>
              <Popover.Content aria-label="Text on screen" className="card pop-in z-50 w-72 p-3" sideOffset={6} align="end" collisionPadding={12}>
                <p className="mb-2 text-[12px] text-ink-3">Text on screen · also in the video</p>
                <StageTextSettings display={display} />
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
          <Button variant="primary" size="sm" className="ml-2" onClick={goExport} trailing={<ArrowRight size={14} />}>
            Continue to Export
          </Button>
        </div>
      </header>
      <PendingMarkersNotice projectId={projectId} />

      <section id={panelId("stage")} aria-label="Visualizer" hidden={!panels.stage}>
        {panels.stage && (
          <div ref={stageRef} className="fade-in relative [&:fullscreen]:flex [&:fullscreen]:items-center [&:fullscreen]:bg-stage">
            <Stage infoMap={infoMap} display={display} title={summary.title} clock={clock} sources={sources} onFrame={onFrame} onMeasure={onMeasure} motifs={motifs} onShowAll={showAllParts} />
          </div>
        )}
      </section>
      {!panels.stage && (
        // keeps the frame clock (bar counter, What's playing) running while the panel is collapsed, without drawing
        <div className="hidden" aria-hidden>
          <Stage infoMap={infoMap} display={display} clock={clock} sources={sources} onFrame={onFrame} onMeasure={onMeasure} labelMode="none" draw={false} />
        </div>
      )}

      <div className={cx("flex items-start gap-1", panels.stage && "mt-2.5")}>
        <Transport className="min-w-0 flex-1" peaks={peaks} positionLabel={(t) => barBeatText(infoMap, toScore(t))} />
        <Tooltip label="Fullscreen">
          {/* mt: centered on the transport's 44 px first row */}
          <Button variant="ghost" size="icon-sm" className="mt-1.5 shrink-0" aria-label="Fullscreen" onClick={fullscreen} disabled={!panels.stage}>
            <Maximize2 size={15} aria-hidden />
          </Button>
        </Tooltip>
      </div>

      {/* what the stage shows, in words: the parts sounding now, and the legend for depth of color */}
      <div className="mt-2.5 flex flex-wrap items-start gap-x-8 gap-y-2">
        <ul aria-label="What's playing" className="flex min-w-0 flex-1 basis-80 flex-wrap items-center gap-x-4 gap-y-1">
          {rows.map((r) => (
            <li key={r.key} className={cx("flex h-6 items-center gap-1.5 text-[13px]", r.playing ? "text-ink" : "text-ink-3", !display.reducedMotion && "transition-colors duration-200")}>
              {/* as on the stage: an empty ring rests, a filled one plays, and the fill deepens with the dynamic */}
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full border-[1.5px]"
                style={{ borderColor: r.color, background: r.playing ? `color-mix(in srgb, ${r.color} ${Math.round(30 + r.level * 70)}%, transparent)` : "transparent" }}
                aria-hidden
              />
              <span className="whitespace-nowrap">{r.label}</span>
              {/* a fixed slot, so the names don't move as the dynamics change */}
              <span className="inline-flex w-6 shrink-0 items-center">{r.dynamic ? <Dyn value={r.dynamic} size="sm" /> : <span className="sr-only">silent</span>}</span>
            </li>
          ))}
        </ul>
        <DynamicLegend inline className="shrink-0" />
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-x-8 gap-y-3">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <ViewSwitch text="Part labels" name="Show part labels" checked={display.showLabels} onChange={setShowLabels} />
          <ViewSwitch text="Reduced motion" name="Reduced motion" checked={display.reducedMotion} onChange={setReducedMotion} />
          {hasKeptMotifs && <ViewSwitch text="Motifs" name="Show motifs" checked={display.showMotifs !== false} onChange={setShowMotifs} />}
        </div>
        <div role="group" aria-label="Panels" className="flex items-center rounded-full bg-paper-3 p-0.5">
          {PANELS.map((p) => (
            <button
              key={p.key}
              type="button"
              aria-expanded={panels[p.key]}
              aria-controls={panelId(p.key)}
              onClick={() => toggle(p.key)}
              className={cx("press focus-round h-7 rounded-full px-3 text-[12px] font-medium", panels[p.key] ? "bg-paper-2 text-ink shadow-sm" : "text-ink-3 hover:text-ink")}
            >
              {p.name}
            </button>
          ))}
        </div>
        {hasKeptMotifs && display.showMotifs !== false && usedTypes.length > 1 && (
          <EffectVisibility types={usedTypes} size="sm" className="grid basis-full grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-x-8" />
        )}
      </div>

      <section id={panelId("score")} aria-label="Score" hidden={!panels.score} className="fade-in mt-8">
        {panels.score && (
          <ScoreView
            key={projectId}
            projectId={projectId}
            infoMap={infoMap}
            currentMeasure={measure}
            onSeekMeasure={seekMeasure}
            reducedMotion={display.reducedMotion}
            visibleParts={visible}
          />
        )}
      </section>

      <section id={panelId("orchestra")} aria-label="Orchestra viewer" hidden={!panels.orchestra} className="fade-in mt-8">
        {panels.orchestra && <OrchestraViewer frame={frame} infoMap={infoMap} display={display} />}
      </section>
    </div>
  );
}

/** A switch with a short visible label; `name` is what assistive tech (and the tests) call it. */
function ViewSwitch({ text, name, checked, onChange }: { text: string; name: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-[13px] text-ink-2">
      <span aria-hidden>{text}</span>
      <Toggle size="sm" ariaLabel={name} checked={checked} onChange={onChange} />
    </label>
  );
}

function OrchestraViewer({ frame, infoMap, display }: { frame: PartFrame[]; infoMap: InfoMap; display: DisplaySettings }) {
  const byId = new Map(frame.map((f) => [f.id, f]));
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {SECTION_ORDER.map((section) => {
        const members = infoMap.instruments.filter((i) => (display.sections[i.id] ?? i.section) === section);
        if (members.length === 0) return null;
        return (
          <div key={section}>
            {/* a label, not a heading: the page has one (ADR 0048) */}
            <p className="mb-1.5 flex items-center gap-2 px-2 text-[12px] text-ink-3">
              <span className="h-2 w-2 rounded-full" style={{ background: membersColor(infoMap, display, members.map((m) => m.id)) }} aria-hidden />
              {section}
            </p>
            <ul className="space-y-0.5" aria-label={section}>
              {members.map((m) => {
                const f = byId.get(m.id);
                const hidden = !display.visibleParts.includes(m.id);
                return (
                  <li
                    key={m.id}
                    className={cx("flex items-center justify-between rounded-md px-2 py-1 text-[13px]", f?.playing ? "bg-paper-3 text-ink" : "text-ink-3", hidden && "line-through opacity-50")}
                  >
                    <span>
                      {m.name}
                      {hidden && <span className="sr-only"> (hidden)</span>}
                    </span>
                    {f?.playing && <Dyn value={f.dynamic} size="sm" />}
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
