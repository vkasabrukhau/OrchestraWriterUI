import type { InfoMap } from "@/shared/info-map";
import type { MotifMap } from "@/shared/motifs";

/** Messages between worker-client.ts (page) and worker.ts (Web Worker). */
export interface MotifRequest {
  type: "rediscover";
  infoMap: InfoMap;
  map: MotifMap;
}

export type MotifResponse = { type: "result"; map: MotifMap } | { type: "error"; error: string };
