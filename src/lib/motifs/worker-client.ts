/**
 * Runs motif discovery (rediscover) off the main thread. Discovery takes about
 * 0.1 s on a 17-part, 350-bar score, so this keeps the page responsive on
 * slower machines. Falls back to the main thread where Worker is unavailable
 * (tests, old browsers); the result is identical.
 *
 * Query by example (findSimilar) is fast enough to call directly from
 * "@/shared/motifs".
 */
import type { InfoMap } from "@/shared/info-map";
import { rediscover, type MotifMap } from "@/shared/motifs";
import type { MotifRequest, MotifResponse } from "./protocol";

function abortError(): Error {
  return typeof DOMException !== "undefined"
    ? new DOMException("Motif discovery cancelled", "AbortError")
    : Object.assign(new Error("Motif discovery cancelled"), { name: "AbortError" });
}

export async function rediscoverInWorker(map: MotifMap, infoMap: InfoMap, signal?: AbortSignal): Promise<MotifMap> {
  if (signal?.aborted) throw abortError();
  if (typeof Worker === "undefined") return rediscover(map, infoMap);

  let worker: Worker;
  try {
    worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  } catch {
    return rediscover(map, infoMap);
  }

  return new Promise<MotifMap>((resolve, reject) => {
    let settled = false;
    let heardFromWorker = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener("abort", onAbort);
      worker.terminate();
      fn();
    };
    const onAbort = () => finish(() => reject(abortError()));
    signal?.addEventListener("abort", onAbort, { once: true });

    worker.onmessage = (event: MessageEvent<MotifResponse>) => {
      heardFromWorker = true;
      const msg = event.data;
      if (msg.type === "result") finish(() => resolve(msg.map));
      else finish(() => reject(new Error(msg.error)));
    };
    worker.onerror = (event) => {
      event.preventDefault?.();
      // the worker script failed to load: run on the main thread instead
      if (!heardFromWorker) finish(() => resolve(rediscover(map, infoMap)));
      else finish(() => reject(new Error(event.message || "Motif worker failed")));
    };

    const request: MotifRequest = { type: "rediscover", infoMap, map };
    worker.postMessage(request);
  });
}
