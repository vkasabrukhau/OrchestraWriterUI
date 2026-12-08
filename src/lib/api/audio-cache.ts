/**
 * Small LRU of decoded recordings keyed by project id, so an upload, the
 * alignment worker, the visualizer's recording features and the MP4 export
 * share one decode. Decoded PCM is large (~10 MB per minute of stereo
 * 44.1 kHz), hence the tight cap.
 *
 * Each project has a generation that moves whenever its recording is
 * replaced or removed. A download started under an older generation still
 * returns its buffer to its own caller but never publishes it here, so a
 * stale decode cannot become "the" recording after a replacement.
 */
const MAX_ENTRIES = 3;
const cache = new Map<string, AudioBuffer>();
const generations = new Map<string, number>();

export function getCachedAudio(projectId: string): AudioBuffer | null {
  const hit = cache.get(projectId);
  if (!hit) return null;
  // refresh recency
  cache.delete(projectId);
  cache.set(projectId, hit);
  return hit;
}

export function cacheAudio(projectId: string, buffer: AudioBuffer): void {
  cache.delete(projectId);
  cache.set(projectId, buffer);
  while (cache.size > MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

/** Current recording generation of a project (0 until its recording first changes). */
export function audioGeneration(projectId: string): number {
  return generations.get(projectId) ?? 0;
}

/** Publish a decode only if no replacement or removal happened since `generation` was read. */
export function cacheAudioIfCurrent(projectId: string, buffer: AudioBuffer, generation: number): boolean {
  if (audioGeneration(projectId) !== generation) return false;
  cacheAudio(projectId, buffer);
  return true;
}

/** The recording changed or went away: drop the decode and outdate in-flight loads. */
export function evictAudio(projectId: string): void {
  cache.delete(projectId);
  generations.set(projectId, audioGeneration(projectId) + 1);
}

export function clearAudioCache(): void {
  cache.clear();
  for (const id of generations.keys()) generations.set(id, audioGeneration(id) + 1);
}
