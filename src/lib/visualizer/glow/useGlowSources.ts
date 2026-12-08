"use client";

import { useEffect, useMemo, useState } from "react";
import type { InfoMap } from "@/shared/info-map";
import { scoreToRecordingTime } from "@/shared/sync";
import { api } from "@/lib/api";
import { useProject } from "@/lib/store/project";
import { useProjectTiming } from "@/lib/store/useProjectTiming";
import { featuresFor, NEUTRAL_DRIVE, type AudioDrive } from "./features";
import { prepareEvents, type GlowEvents } from "./prepare";
import { GlowTrack } from "./track";

export interface GlowSources {
  events: GlowEvents;
  drive: AudioDrive;
  track: GlowTrack;
  /**
   * "neutral": no uploaded recording (generated playback) · "loading": the
   * recording is being decoded/analyzed (neutral until it is ready) ·
   * "ready": recording features applied · "unavailable": no decoded PCM here
   * (mock API) or analysis failed (neutral)
   */
  audio: "neutral" | "loading" | "ready" | "unavailable";
}

/**
 * The scene inputs for the open project: note events on the transport clock
 * (through the applied alignment when a recording is aligned) and the
 * recording's features from the shared decoded buffer. Display edits never
 * re-run either; an applied-marker change remaps the events and reuses the
 * features.
 */
export function useGlowSources(infoMap: InfoMap): GlowSources {
  const projectId = useProject((s) => s.projectId);
  const hasRecording = useProject((s) => s.summary?.hasRecording ?? false);
  const audioUrl = useProject((s) => s.audioUrl);
  const { aligned } = useProjectTiming();

  const events = useMemo(
    () => prepareEvents(infoMap, hasRecording && aligned.length > 0 ? (s: number) => scoreToRecordingTime(infoMap, aligned, s) : null),
    [infoMap, aligned, hasRecording],
  );

  const [state, setState] = useState<{ key: string; drive: AudioDrive; audio: GlowSources["audio"] }>({ key: "", drive: NEUTRAL_DRIVE, audio: "neutral" });
  // the object path names the recording (a new upload gets a new path); the
  // query string is a presigned signature that is renewed when it expires
  const recording = audioUrl?.split("?")[0] ?? "";
  const key = hasRecording && projectId ? `${projectId}|${recording}` : "";

  useEffect(() => {
    if (!key || !projectId) return;
    const controller = new AbortController();
    let current = true;
    (async () => {
      try {
        const buffer = await api.loadRecordingBuffer(projectId, controller.signal);
        if (!current) return;
        if (!buffer) {
          setState({ key, drive: NEUTRAL_DRIVE, audio: "unavailable" });
          return;
        }
        const features = await featuresFor(buffer, controller.signal);
        // a newer recording or project replaced this one while it was analyzed
        if (current) setState({ key, drive: features, audio: "ready" });
      } catch (err) {
        if (!current || (err instanceof Error && err.name === "AbortError")) return;
        console.warn("Recording features unavailable; using neutral intensity.", err);
        setState({ key, drive: NEUTRAL_DRIVE, audio: "unavailable" });
      }
    })();
    return () => {
      current = false;
      controller.abort();
    };
  }, [key, projectId]);

  const drive = key && state.key === key ? state.drive : NEUTRAL_DRIVE;
  const audio: GlowSources["audio"] = !key ? "neutral" : state.key === key ? state.audio : "loading";
  const track = useMemo(() => new GlowTrack(events, drive), [events, drive]);
  return useMemo(() => ({ events, drive, track, audio }), [events, drive, track, audio]);
}
