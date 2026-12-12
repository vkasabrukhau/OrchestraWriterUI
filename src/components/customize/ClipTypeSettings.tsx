"use client";

import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, RotateCcw } from "lucide-react";
import {
  DARKNESS_RANGE,
  FEATHER_RANGE,
  HEAD_DISTANCE_RANGE,
  TRAIL_LENGTH_RANGE,
  type PitchTrailClip,
  type RhythmLineClip,
  type SpotlightClip,
} from "@/shared/effect-clips";
import { Slider } from "@/components/ui/Slider";
import { Toggle } from "@/components/ui/Toggle";
import { Segmented } from "@/components/ui/Segmented";
import { EditorButton, PropLabel, PropSection } from "@/components/editor/parts";

/**
 * Settings for the spotlight, rhythm line and pitch trail clips (ADR 0038).
 * Each slider passes a merge key, so one drag is one undo step.
 */

type Edit<T> = (fn: (c: T) => T, merge?: string) => void;

const percent = (v: number) => `${Math.round(v * 100)}%`;

export function SpotlightSettings({ clip, edit }: { clip: SpotlightClip; edit: Edit<SpotlightClip> }) {
  const featherText = (v: number) => (v < 0.08 ? "Tight" : v < 0.14 ? "Medium" : "Wide");
  return (
    <PropSection title="Spotlight" labelledBy="clip-spotlight-title">
      <div>
        <PropLabel detail={percent(clip.darkness)}>Darkness</PropLabel>
        <Slider
          value={clip.darkness}
          onChange={(darkness) => edit((c) => ({ ...c, darkness: Math.round(darkness * 100) / 100 }), "darkness")}
          min={DARKNESS_RANGE.min}
          max={DARKNESS_RANGE.max}
          step={0.01}
          ariaLabel="Darkness"
          formatValue={percent}
          className="h-5"
        />
      </div>
      <div>
        <PropLabel detail={featherText(clip.feather)}>Feather</PropLabel>
        <Slider
          value={clip.feather}
          onChange={(feather) => edit((c) => ({ ...c, feather: Math.round(feather * 1000) / 1000 }), "feather")}
          min={FEATHER_RANGE.min}
          max={FEATHER_RANGE.max}
          step={0.005}
          ariaLabel="Feather"
          formatValue={featherText}
          className="h-5"
        />
      </div>
      <p className="text-[10.5px] leading-relaxed text-ink-3">
        Darkens the stage behind the glows, with a soft opening around each chosen part. Every glow keeps its brightness, so a dimmed part that plays still shows its written dynamic.
      </p>
    </PropSection>
  );
}

export function RhythmLineSettings({ clip, edit }: { clip: RhythmLineClip; edit: Edit<RhythmLineClip> }) {
  return (
    <PropSection title="Rhythm line" labelledBy="clip-rhythm-title">
      <p className="text-[10.5px] leading-relaxed text-ink-3">
        Every visible part lights the line under its seat, in its section&rsquo;s color, when it starts a note. The line takes the conductor point&rsquo;s place while the clip shows.
      </p>
      <div>
        <PropLabel id={`clip-accent-${clip.id}`}>Accent</PropLabel>
        <Segmented
          size="sm"
          value={clip.accent}
          onChange={(accent) => edit((c) => ({ ...c, accent }))}
          options={[
            { value: "beat", label: "Beat strength" },
            { value: "even", label: "Even" },
          ]}
          ariaLabel="Accent"
          className="w-full [&>*]:flex-1"
        />
        <p className="mt-1 text-[10.5px] leading-relaxed text-ink-3">
          {clip.accent === "beat"
            ? "A downbeat lights a wider stretch than an off-beat. Every flash is equally bright, so it never reads as louder."
            : "Every note start lights the same width."}
        </p>
      </div>
      <Toggle
        size="sm"
        label="Hide resting particles"
        description="Only particles answering a note start show, then fade out."
        checked={clip.hideResting}
        onChange={(hideResting) => edit((c) => ({ ...c, hideResting }))}
      />
    </PropSection>
  );
}

const DIRECTIONS = [
  { angle: 0, label: "Right", Icon: ArrowRight },
  { angle: 90, label: "Up", Icon: ArrowUp },
  { angle: 180, label: "Left", Icon: ArrowLeft },
  { angle: 270, label: "Down", Icon: ArrowDown },
] as const;

/** Which way higher notes sit for a trail drifting at `angle` (90° counterclockwise of the drift). */
export function highSide(angle: number): string {
  const a = (((angle + 90) % 360) + 360) % 360;
  const names = ["right", "up and right", "up", "up and left", "left", "down and left", "down", "down and right"];
  return names[Math.round(a / 45) % 8];
}

export function PitchTrailSettings({ clip, edit }: { clip: PitchTrailClip; edit: Edit<PitchTrailClip> }) {
  const deg = (v: number) => `${Math.round(v)}°`;
  const dragged = Object.keys(clip.heads).filter((p) => clip.parts.includes(p)).length;
  return (
    <>
      <PropSection title="Trail" labelledBy="clip-trail-title">
        <div>
          <PropLabel id={`clip-angle-${clip.id}`} detail={deg(clip.angle)}>
            Direction
          </PropLabel>
          <div className="mb-1.5 grid grid-cols-4 gap-1.5" role="group" aria-labelledby={`clip-angle-${clip.id}`}>
            {DIRECTIONS.map(({ angle, label, Icon }) => (
              <EditorButton key={angle} onClick={() => edit((c) => ({ ...c, angle }))} aria-pressed={Math.round(clip.angle) === angle} className={Math.round(clip.angle) === angle ? "bg-paper-3 ring-1 ring-accent" : undefined} title={`Drift ${label.toLowerCase()}`}>
                <Icon size={12} aria-hidden />
                <span className="sr-only">{`Drift ${label.toLowerCase()}`}</span>
              </EditorButton>
            ))}
          </div>
          <Slider value={clip.angle} onChange={(angle) => edit((c) => ({ ...c, angle: Math.round(angle) % 360 }), "angle")} min={0} max={359} step={1} ariaLabel="Trail direction" formatValue={deg} className="h-5" />
          <p className="mt-1 text-[10.5px] leading-relaxed text-ink-3">The trail drifts this way. Higher notes sit toward the {highSide(clip.angle)}.</p>
        </div>
        <div>
          <PropLabel detail={`${clip.length.toFixed(1)} s`}>Trail length</PropLabel>
          <Slider
            value={clip.length}
            onChange={(length) => edit((c) => ({ ...c, length: Math.round(length * 10) / 10 }), "length")}
            min={TRAIL_LENGTH_RANGE.min}
            max={TRAIL_LENGTH_RANGE.max}
            step={0.1}
            ariaLabel="Trail length"
            formatValue={(v) => `${v.toFixed(1)} s`}
            className="h-5"
          />
        </div>
        <div>
          <PropLabel id={`clip-range-${clip.id}`}>Pitch range</PropLabel>
          <Segmented
            size="sm"
            value={clip.range}
            onChange={(range) => edit((c) => ({ ...c, range }))}
            options={[
              { value: "part", label: "Part's range" },
              { value: "fixed", label: "Fixed C2–C7" },
            ]}
            ariaLabel="Pitch range"
            className="w-full [&>*]:flex-1"
          />
          <p className="mt-1 text-[10.5px] leading-relaxed text-ink-3">
            {clip.range === "part" ? "Each part spreads from its own lowest to highest note." : "Every part uses the same range, so heights compare across parts."}
          </p>
        </div>
      </PropSection>

      <PropSection title="Head" detail={dragged > 0 ? `${dragged} dragged` : undefined} labelledBy="clip-head-title">
        <p className="text-[10.5px] leading-relaxed text-ink-3">Where each part&rsquo;s trail starts. Drag a head on the stage to place one part&rsquo;s trail anywhere.</p>
        <div>
          <PropLabel detail={percent(clip.head.distance)}>Distance from glow</PropLabel>
          <Slider
            value={clip.head.distance}
            onChange={(distance) => edit((c) => ({ ...c, head: { ...c.head, distance: Math.round(distance * 1000) / 1000 } }), "head-distance")}
            min={HEAD_DISTANCE_RANGE.min}
            max={HEAD_DISTANCE_RANGE.max}
            step={0.005}
            ariaLabel="Head distance from glow"
            formatValue={percent}
            className="h-5"
          />
        </div>
        <div>
          <PropLabel detail={deg(clip.head.direction)}>Direction from glow</PropLabel>
          <Slider
            value={clip.head.direction}
            onChange={(direction) => edit((c) => ({ ...c, head: { ...c.head, direction: Math.round(direction) % 360 } }), "head-direction")}
            min={0}
            max={359}
            step={1}
            ariaLabel="Head direction from glow"
            formatValue={deg}
            className="h-5"
          />
        </div>
        {dragged > 0 && (
          <EditorButton className="w-full" onClick={() => edit((c) => ({ ...c, heads: {} }))}>
            <RotateCcw size={12} aria-hidden />
            Reset dragged heads
          </EditorButton>
        )}
      </PropSection>
    </>
  );
}
