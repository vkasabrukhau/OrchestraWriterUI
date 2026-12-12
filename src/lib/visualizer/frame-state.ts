import type { InfoMap } from "@/shared/info-map";

/** 1-based playback measure at a score time (bar counter, captions, measure highlight). */
export function measureAtScoreTime(infoMap: InfoMap, time: number): number {
  const ms = infoMap.measures;
  let lo = 0;
  let hi = ms.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ms[mid].startTime <= time) lo = mid;
    else hi = mid - 1;
  }
  return ms[lo]?.number ?? 1;
}
