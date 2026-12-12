"use client";

import { useState } from "react";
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
import { Tooltip } from "@/components/ui/Tooltip";
import { useProjectJob } from "@/components/import/projectJobs";
import { FailureRow, FilenameField, InfoTip, isActive, JobLine, ResultRow, slugify, useElapsed } from "./shared";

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
      await start(() => api.exportMp4({ projectId, filename: name, resolution, frameRate: fps, audio: source }));
    } catch (err) {
      setStartError(err instanceof Error ? err.message : "The render could not start.");
    }
  };

  const blocked = Boolean(unsupported) || (tooLarge && !job);
  const idle = !blocked && !job && !startError;

  return (
    <section className="p-5 md:p-6" aria-labelledby="video-title">
      <div className="flex flex-wrap items-center gap-x-1 gap-y-3">
        <h2 id="video-title" className="text-[15px] font-medium text-ink">
          Video (MP4)
        </h2>
        <InfoTip about="About the video" text="The visualization with audio, rendered with the same stage as Preview. Its caption, keys and notes are set in Customize, under Text on screen." />

        {/* the options name themselves (1080p, 60 fps, the audio source); the group names are tooltips and accessible names */}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Tooltip label="Resolution">
            <Segmented<Resolution>
              ariaLabel="Resolution"
              size="sm"
              value={resolution}
              onChange={setResolution}
              options={(["720p", "1080p", "4k"] as const).map((r) => ({ value: r, label: RESOLUTION_LABEL[r], disabled: running }))}
            />
          </Tooltip>
          <Tooltip label="Frame rate">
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
          </Tooltip>
          <Tooltip label="Audio">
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
          </Tooltip>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-start gap-3">
        <div className="min-w-[220px] flex-1">
          <FilenameField id="video-filename" value={filename} onChange={setCustomName} suffix=".mp4" disabled={running} />
          {/* resolution and frame rate are the selected options above; the length follows the audio source */}
          <p className="tnum mt-2 px-1 text-xs text-ink-3">
            About {formatBytes(estimate)}–{formatBytes(estimateHigh)} · {formatTime(durationSec)}
          </p>
        </div>
        {idle && (
          <Button variant="primary" className="h-11!" leading={<Film size={15} aria-hidden />} onClick={run} disabled={!filename.trim()}>
            Render MP4
          </Button>
        )}
      </div>

      {!idle && (
        <div className="mt-4">
          {blocked ? (
            <p className="flex items-start gap-2 rounded-[var(--radius)] bg-paper-3 p-3 text-[13px] leading-relaxed text-ink-2" role="note">
              <Info size={14} className="mt-0.5 shrink-0 text-ink-3" aria-hidden />
              {unsupported ??
                `This export could reach ${formatBytes(estimateHigh)}, more than the ${formatBytes(MAX_IN_MEMORY_MP4_BYTES)} a browser tab can hold while muxing. Choose a lower resolution or frame rate.`}
            </p>
          ) : (
            <>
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
              {job?.status === "succeeded" && job.result && (
                <ResultRow icon={<Film size={15} />} result={job.result} onAgain={clear} againLabel="Render another" primary />
              )}
              {job?.status === "failed" && <FailureRow error={job.error ?? "The render did not finish."} onRetry={run} />}
            </>
          )}
        </div>
      )}
    </section>
  );
}
