import { beforeEach, describe, expect, it } from "vitest";
import { audioGeneration, cacheAudio, cacheAudioIfCurrent, clearAudioCache, evictAudio, getCachedAudio } from "@/lib/api/audio-cache";

const buf = (tag: string) => ({ tag }) as unknown as AudioBuffer;

describe("decoded-audio cache publication", () => {
  beforeEach(() => clearAudioCache());

  it("a download that started before a replacement does not publish its decode", () => {
    const gen = audioGeneration("p1"); // load of recording A starts
    evictAudio("p1"); // B registered
    const b = buf("B");
    cacheAudio("p1", b);
    expect(cacheAudioIfCurrent("p1", buf("A"), gen)).toBe(false);
    expect(getCachedAudio("p1")).toBe(b);
  });

  it("a download that started before a removal does not resurrect the recording", () => {
    const gen = audioGeneration("p1");
    evictAudio("p1");
    expect(cacheAudioIfCurrent("p1", buf("A"), gen)).toBe(false);
    expect(getCachedAudio("p1")).toBeNull();
  });

  it("an undisturbed download publishes", () => {
    const gen = audioGeneration("p2");
    const a = buf("A");
    expect(cacheAudioIfCurrent("p2", a, gen)).toBe(true);
    expect(getCachedAudio("p2")).toBe(a);
  });

  it("generations are per project", () => {
    const g2 = audioGeneration("p2");
    evictAudio("p1");
    expect(audioGeneration("p2")).toBe(g2);
  });
});
