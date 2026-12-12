"use client";

import { useState, type ReactNode } from "react";
import { Film, Info } from "lucide-react";
import { api, type ExportMp4Options } from "@/lib/api";
import { cancelJob } from "@/lib/jobs/registry";
import type { ExportResult } from "@/shared/jobs";
import { AUDIO_BITRATE, defaultVideoBitrate, estimateMp4Bytes, mp4ExportUnsupportedReason } from "@/lib/export";

const MAX_IN_MEMORY_MP4_BYTES = 1.5 * 1024 * 1024 * 1024;
import { useProject } from "@/lib/store/project";
import { usePreferences } from "@/lib/store/preferences";
import { formatBytes, formatTime } from "@/lib/utils/format";
import { Button } from "@/components/ui/Button";
import { Segmented } from "@/components/ui/Segmented";
import { Toggle } from "@/components/ui/Toggle";
import { useProjectJob } from "@/components/import/projectJobs";
import { FailureRow, FilenameField, isActive, JobLine, ResultRow, slugify, useElapsed } from "./shared";

type Resolution = ExportMp4Options["resolution"];
type FrameRate = "30" | "60";
type Audio = ExportMp4Options["audio"];

const RESOLUTION_LABEL: Record<Resolution, string> = { "720p": "720p", "1080p": "1080p", "4k": "4K" };

export function VideoCard({
  projectId,
  defaultName,
  hasRecording,
  durations,
  onExported,
}: {
  projectId: string;
  defaultName: string;
  hasRecording: boolean;
  /** seconds of video for each audio source */
  durations: { uploaded: number; generated: number };
  onExported: () => void;
}) {
  const prefResolution = usePreferences((s) => s.exportResolution);
  const prefFrameRate = usePreferences((s) => s.exportFrameRate);
  const [unsupported] = useState(() => mp4ExportUnsupportedReason());

  const [resolution, setResolution] = useState<Resolution>(prefResolution);
  const [frameRate, setFrameRate] = useState<FrameRate>(String(prefFrameRate) as FrameRate);
  const [audio, setAudio] = useState<Audio>(hasRecording ? "uploaded" : "generated");
  const projectTitle = useProject((s) => s.summary?.title ?? "");
  const [transformNotes, setTransformNotes] = useState(true);
  const [effectsKey, setEffectsKey] = useState(true);
  const [effectsKeyTitle, setEffectsKeyTitle] = useState<string | null>(null);
  const [colorKey, setColorKey] = useState(true);
  const [caption, setCaption] = useState(true);
  const [captionTitle, setCaptionTitle] = useState<string | null>(null);
  const [barNumber, setBarNumber] = useState(true);
  // follows the resolution until the user types a name
  const [customName, setCustomName] = useState<string | null>(null);
  const filename = customName ?? `${defaultName}-${resolution}`;
  const [startError, setStartError] = useState<string | null>(null);

  const { job, start, clear } = useProjectJob<ExportResult>(`${projectId}:mp4`, { onSucceeded: onExported });
  const running = isActive(job);
  const elapsed = useElapsed(job);

  const fps = Number(frameRate) as 30 | 60;
  const source: Audio = hasRecording ? audio : "generated";
  const durationSec = source === "uploaded" ? durations.uploaded : durations.generated;
  // Low end: measured bits per pixel for calm glow imagery; high end: the
  // encoder's own target, which busy scores (many parts changing) approach.
  const estimate = estimateMp4Bytes(durationSec, resolution, fps);
  const estimateHigh = Math.round(((defaultVideoBitrate(resolution, fps) + AUDIO_BITRATE) * durationSec * 1.05) / 8);
  /** The whole MP4 is assembled in memory (ADR 0010); beyond this the tab runs out. */
  const tooLarge = estimateHigh > MAX_IN_MEMORY_MP4_BYTES;

  const run = async () => {
    const name = slugify(filename) || defaultName;
    setCustomName(name);
    setStartError(null);
    try {
      // the render reads display settings and markers from the server copy
      await useProject.getState().saveNow();
      await start(() =>
        api.exportMp4({
          projectId,
          filename: name,
          resolution,
          frameRate: fps,
          audio: source,
          transformNotes,
          effectsKey,
          colorKey,
          caption,
          barNumber,
          // untouched fields keep the defaults: the project title, and "Motifs" or "Effects" by what the key lists
          ...(captionTitle !== null ? { captionTitle } : {}),
          ...(effectsKeyTitle !== null ? { effectsKeyTitle } : {}),
        }),
      );
    } catch (err) {
      setStartError(err instanceof Error ? err.message : "The render could not start.");
    }
  };

  return (
    <section className="card flex flex-col p-6" aria-labelledby="video-title">
      <h2 id="video-title" className="font-serif text-xl text-ink">
        Video (MP4)
      </h2>
      <p className="mt-2 text-sm leading-relaxed text-ink-2">The visualization with audio, rendered with the same stage as Preview.</p>

      <div className="mt-5 space-y-3">
        <SettingRow label="Resolution">
          <Segmented<Resolution>
            ariaLabel="Resolution"
            size="sm"
            value={resolution}
            onChange={setResolution}
            options={(["720p", "1080p", "4k"] as const).map((r) => ({ value: r, label: RESOLUTION_LABEL[r], disabled: running }))}
          />
        </SettingRow>
        <SettingRow label="Frame rate">
          <Segmented<FrameRate>
            ariaLabel="Frame rate"
            size="sm"
            value={frameRate}
            onChange={setFrameRate}
            options={[
              { value: "30", label: "30 fps", disabled: running },
              { value: "60", label: "60 fps", disabled: running },
            ]}
          />
        </SettingRow>
        <SettingRow label="Audio">
          <Segmented<Audio>
            ariaLabel="Audio"
            size="sm"
            value={source}
            onChange={setAudio}
            options={[
              { value: "uploaded", label: "Uploaded recording", disabled: !hasRecording || running },
              { value: "generated", label: "Generated from score", disabled: running },
            ]}
          />
        </SettingRow>
      </div>

      <fieldset className="mt-5 space-y-3 border-t border-line pt-4" disabled={running}>
        <legend className="float-left mb-1 w-full text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-3">Text in the video</legend>
        <SettingRow label="Color key">
          <Toggle size="sm" checked={colorKey} onChange={setColorKey} disabled={running} ariaLabel="Show the color key in the video" />
        </SettingRow>
        <SettingRow label="Transform notes">
          <Toggle size="sm" checked={transformNotes} onChange={setTransformNotes} disabled={running} ariaLabel="Show transform notes in the video" />
        </SettingRow>
        <SettingRow label="Effects key">
          <Toggle size="sm" checked={effectsKey} onChange={setEffectsKey} disabled={running} ariaLabel="Show the effects key in the video" />
        </SettingRow>
        {effectsKey && (
          <TextRow label="Heading" value={effectsKeyTitle} placeholder="Motifs or Effects, by what it lists" onChange={setEffectsKeyTitle} ariaLabel="Effects key heading" />
        )}
        <SettingRow label="Caption">
          <Toggle size="sm" checked={caption} onChange={setCaption} disabled={running} ariaLabel="Show the caption in the video" />
        </SettingRow>
        {caption && (
          <>
            <TextRow label="Title" value={captionTitle ?? projectTitle} placeholder="No title" onChange={setCaptionTitle} ariaLabel="Caption title" />
            <SettingRow label="Bar number">
              <Toggle size="sm" checked={barNumber} onChange={setBarNumber} disabled={running} ariaLabel="Show the bar number in the caption" />
            </SettingRow>
          </>
        )}
        <p className="text-xs leading-relaxed text-ink-3">
          The color key shows when part labels are off. Effects still play without their key; rename a clip in Customize to change its line in the key. Leave a
          field empty to drop that text.
        </p>
      </fieldset>

      <div className="mt-5 flex-1">
        <FilenameField id="video-filename" value={filename} onChange={setCustomName} suffix=".mp4" disabled={running} />
        <p className="tnum mt-2 text-xs text-ink-3">
          About {formatBytes(estimate)}–{formatBytes(estimateHigh)} · {formatTime(durationSec)} at {RESOLUTION_LABEL[resolution]}, {fps} fps
        </p>
      </div>

      <div className="mt-6 space-y-3">
        {unsupported || (tooLarge && !job) ? (
          <p className="flex items-start gap-2 rounded-[var(--radius)] bg-paper-3 p-3 text-[13px] leading-relaxed text-ink-2" role="note">
            <Info size={14} className="mt-0.5 shrink-0 text-ink-3" aria-hidden />
            {unsupported ??
              `This export could reach ${formatBytes(estimateHigh)}, more than the ${formatBytes(MAX_IN_MEMORY_MP4_BYTES)} a browser tab can hold while muxing. Choose a lower resolution or frame rate.`}
          </p>
        ) : (
          <>
            {!job && !startError && (
              <Button variant="primary" leading={<Film size={15} />} onClick={run} disabled={!filename.trim()}>
                Render MP4
              </Button>
            )}
            {startError && <FailureRow error={startError} onRetry={run} />}
            {job && running && (
              <div className="space-y-2">
                <JobLine job={job} trailing={<> · {formatTime(elapsed)} elapsed</>} />
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs text-ink-3">Rendering runs in this tab. Keep it open until the video is ready.</p>
                  <Button variant="ghost" size="sm" onClick={() => cancelJob(job.id)}>
                    Cancel
                  </Button>
                </div>
              </div>
            )}
            {job?.status === "succeeded" && job.result && <ResultRow icon={<Film size={15} />} result={job.result} onAgain={clear} againLabel="Render another" />}
            {job?.status === "failed" && <FailureRow error={job.error ?? "The render did not finish."} onRetry={run} />}
          </>
        )}
      </div>
    </section>
  );
}

function TextRow({ label, value, placeholder, onChange, ariaLabel }: { label: string; value: string | null; placeholder: string; onChange: (v: string) => void; ariaLabel: string }) {
  return (
    <div className="flex items-center justify-between gap-4 pl-3">
      <span className="text-[13px] text-ink-3">{label}</span>
      <input
        type="text"
        value={value ?? ""}
        maxLength={120}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        aria-label={ariaLabel}
        className="h-8 w-56 min-w-0 rounded-[var(--radius-sm)] border border-line-strong bg-paper px-2 text-[13px] text-ink outline-none placeholder:text-ink-3 focus:border-brass disabled:opacity-60"
      />
    </div>
  );
}

function SettingRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <span className="text-[13px] font-medium text-ink-2">{label}</span>
      {children}
    </div>
  );
}
