"use client";

import type { InfoMap } from "@/shared/info-map";
import type { DisplaySettings } from "@/shared/project-file";
import { useProject } from "@/lib/store/project";
import { usePlayback } from "@/lib/store/playback";
import { useProjectTiming } from "@/lib/store/useProjectTiming";
import { ScoreView } from "@/components/music/ScoreView";

/**
 * The Score panel (ADR 0031): the engraved score in Customize, following
 * playback bar by bar; click a bar to start there. It shows every part, so
 * hiding parts on the stage doesn't re-engrave it. Mounted only while the
 * panel is open (it starts minimized), so it costs nothing until opened.
 */
export function ScorePanel({ infoMap, display }: { infoMap: InfoMap; display: DisplaySettings }) {
  const projectId = useProject((s) => s.projectId);
  const { measureAt, seekMeasure } = useProjectTiming();
  // re-render on bar changes only, not every frame
  const measure = usePlayback((s) => measureAt(s.time));
  if (!projectId) return null;
  return (
    <ScoreView
      key={projectId}
      projectId={projectId}
      infoMap={infoMap}
      currentMeasure={measure}
      onSeekMeasure={seekMeasure}
      reducedMotion={display.reducedMotion}
      fill
      className="min-h-0 flex-1"
    />
  );
}
