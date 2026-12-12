import { describe, expect, it } from "vitest";
import { emptyMotifMap, rediscover } from "@/shared/motifs";
import { rediscoverInWorker } from "@/lib/motifs/worker-client";
import { MOTIF, filler, makeInfoMap, place } from "./helpers";

describe("rediscoverInWorker", () => {
  const im = makeInfoMap([
    { id: "Fl", notes: [...place(MOTIF, 72, 0), ...filler(31, 72, 7, 10), ...place(MOTIF, 74, 20), ...place(MOTIF, 70, 30)] },
  ]);

  it("matches the main-thread result where Worker is unavailable", async () => {
    expect(typeof Worker).toBe("undefined");
    await expect(rediscoverInWorker(emptyMotifMap(), im)).resolves.toEqual(rediscover(emptyMotifMap(), im));
  });

  it("rejects when already cancelled", async () => {
    const ac = new AbortController();
    ac.abort();
    await expect(rediscoverInWorker(emptyMotifMap(), im, ac.signal)).rejects.toMatchObject({ name: "AbortError" });
  });
});
