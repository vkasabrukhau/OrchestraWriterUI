"use client";

import { useMemo } from "react";
import type { InfoMap } from "@/shared/info-map";
import { peaksFromInfoMap, resamplePeaks } from "@/lib/audio/decode";

/**
 * Peaks for the transport scrubber: the recording's peaks (server `audioPeaks`
 * or peaksFromAudioBuffer) resampled to `bars`, or, with no recording, the
 * score envelope for generated playback (written dynamics).
 */
export function useWaveform({ peaks, infoMap }: { peaks?: number[] | null; infoMap: InfoMap }, bars = 420): number[] {
  return useMemo(() => (peaks && peaks.length > 0 ? resamplePeaks(peaks, bars) : peaksFromInfoMap(infoMap, bars)), [peaks, infoMap, bars]);
}
