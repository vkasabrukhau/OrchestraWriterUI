/**
 * Web Worker entry for motif discovery. Created by worker-client.ts with
 *   new Worker(new URL("./worker.ts", import.meta.url), { type: "module" })
 * Receives one MotifRequest and posts a result or an error.
 */
import { rediscover } from "@/shared/motifs";
import type { MotifRequest, MotifResponse } from "./protocol";

interface WorkerScope {
  onmessage: ((event: MessageEvent<MotifRequest>) => void) | null;
  postMessage(message: MotifResponse): void;
}

const scope = globalThis as unknown as WorkerScope;

scope.onmessage = (event) => {
  const req = event.data;
  if (!req || req.type !== "rediscover") return;
  try {
    scope.postMessage({ type: "result", map: rediscover(req.map, req.infoMap) });
  } catch (err) {
    scope.postMessage({ type: "error", error: err instanceof Error ? err.message : String(err) });
  }
};
