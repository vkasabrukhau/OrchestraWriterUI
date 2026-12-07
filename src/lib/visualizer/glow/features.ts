import type { AudioBufferLike } from "@/lib/audio/decode";
import { percentile } from "./prepare";
import { findPeaks, gaussianSmooth } from "./signal";

/**
 * Recording-wide features for the Orchestra Glow scene, from the decoded PCM:
 * RMS → normalized intensity ("global_volume"), the smoothed ensemble
 * response and ensemble swell times (scene.py lines 107–108 and 310–321,
 * audio.py's RMS). No FFT: per-pitch spectral weighting is deferred.
 *
 * Features are a property of the recording alone. They are computed once per
 * decoded buffer on a fixed 60 Hz grid and never depend on display edits,
 * export frame rate or export selection.
 */

/** Bump when the analysis changes so cached results are not reused. */
export const FEATURES_VERSION = 1;

/** Fixed feature/scene grid, Hz. */
export const GRID_HZ = 60;

/** audio.py: 1024-sample RMS window at 22.05 kHz, hop 441 (20 ms). */
const LIB_RATE = 22050;
const RMS_WINDOW = 1024;
const HOP_SEC = 441 / LIB_RATE;

export interface RecordingFeatures {
  kind: "recording";
  version: number;
  /** seconds of audio analyzed */
  duration: number;
  /** normalized intensity on the 60 Hz grid, 0–1.3 (scene.py global_volume) */
  volume: Float32Array;
  /** smooth(global_volume, 0.45 s) */
  ensemble: Float32Array;
  /** ensemble swell (peak) times, seconds ascending */
  swells: Float64Array;
}

/**
 * The drive for the scene's recording-wide terms. "neutral" is used when there
 * is no uploaded recording (generated playback, score-only, or a recording
 * that is not decoded yet): a fixed mid-level intensity with no swells. An
 * uploaded silent recording is NOT neutral: its intensity is genuinely zero.
 */
export type AudioDrive = RecordingFeatures | { kind: "neutral" };

/**
 * Intensity used when there is no recording to analyze. 0.6 is a typical
 * normalized intensity for orchestral music under the library's p94
 * normalization; it gives the parts a 0.78× strength factor and a dim backdrop.
 */
export const NEUTRAL_VOLUME = 0.6;
export const NEUTRAL_DRIVE: AudioDrive = { kind: "neutral" };

const ABORT = () => Object.assign(new Error("Aborted"), { name: "AbortError" });
/** samples between yields to the event loop */
const YIELD_EVERY = 4_000_000;

/**
 * Analyze a decoded recording. Chunked and cancellable; runs on the main
 * thread (≈ 2–3 operations per sample, no allocation proportional to length
 * beyond the 50 Hz RMS track).
 */
export async function analyzeRecording(buffer: AudioBufferLike, signal?: AbortSignal): Promise<RecordingFeatures> {
  const sr = buffer.sampleRate;
  const n = buffer.length;
  const ch = Math.max(1, buffer.numberOfChannels);
  const data = Array.from({ length: ch }, (_, c) => buffer.getChannelData(c));
  const duration = n / sr;
  // window centered on each hop; at the native rate the 1024-sample window at 22.05 kHz is 1024·sr/22050 samples
  const half = Math.max(1, Math.round((RMS_WINDOW / 2) * (sr / LIB_RATE)));
  const hops = Math.max(1, Math.ceil(duration / HOP_SEC));
  const rms = new Float64Array(hops);
  const inv = 1 / ch;
  let work = 0;
  for (let k = 0; k < hops; k++) {
    const c = Math.round(k * HOP_SEC * sr);
    const a = Math.max(0, c - half);
    const b = Math.min(n, c + half);
    let acc = 0;
    for (let i = a; i < b; i++) {
      let v = 0;
      for (let q = 0; q < ch; q++) v += data[q][i];
      v *= inv;
      acc += v * v;
    }
    // zero padding outside the recording, like audio.py's padded frames
    rms[k] = Math.sqrt(acc / (2 * half));
    work += (b - a) * ch;
    if (work > YIELD_EVERY) {
      work = 0;
      if (signal?.aborted) throw ABORT();
      await new Promise((r) => setTimeout(r, 0));
    }
  }
  if (signal?.aborted) throw ABORT();
  return featuresFromRms(rms, HOP_SEC, duration);
}

/** Grid features from an RMS track sampled every `hopSec` (exported for tests and the reference comparison). */
export function featuresFromRms(rms: ArrayLike<number>, hopSec: number, duration: number): RecordingFeatures {
  const count = Math.max(1, Math.ceil(duration * GRID_HZ));
  const grid = new Float64Array(count);
  for (let k = 0; k < count; k++) {
    // np.interp(time, audio.time, audio.rms): clamps at both ends
    const pos = k / GRID_HZ / hopSec;
    const i = Math.floor(pos);
    if (i < 0) grid[k] = rms[0];
    else if (i >= rms.length - 1) grid[k] = rms[rms.length - 1];
    else grid[k] = rms[i] + (rms[i + 1] - rms[i]) * (pos - i);
  }
  const sorted = Float64Array.from(grid).sort();
  const p94 = Math.max(percentile(sorted, 94), 1e-7);
  const volume = new Float64Array(count);
  for (let k = 0; k < count; k++) volume[k] = Math.min(1.3, Math.max(0, grid[k] / p94)) ** 0.65;
  const ensemble = gaussianSmooth(volume, 0.45 * GRID_HZ);
  const peaks = findPeaks(gaussianSmooth(volume, 0.14 * GRID_HZ), { height: 0.72, prominence: 0.12, distance: Math.max(1, Math.floor(GRID_HZ * 0.8)) });
  return {
    kind: "recording",
    version: FEATURES_VERSION,
    duration,
    volume: Float32Array.from(volume),
    ensemble: Float32Array.from(ensemble),
    swells: Float64Array.from(peaks.map((p) => p / GRID_HZ)),
  };
}

/** Value of a grid track at transport time t (linear, clamped like np.interp). */
export function sampleGrid(track: Float32Array, t: number): number {
  const pos = t * GRID_HZ;
  if (!(pos > 0)) return track[0] ?? 0;
  const i = Math.floor(pos);
  if (i >= track.length - 1) return track[track.length - 1] ?? 0;
  return track[i] + (track[i + 1] - track[i]) * (pos - i);
}

/** Normalized intensity at t. */
export function driveVolume(drive: AudioDrive, t: number): number {
  return drive.kind === "recording" ? sampleGrid(drive.volume, t) : NEUTRAL_VOLUME;
}

/** Ensemble response at t. */
export function driveEnsemble(drive: AudioDrive, t: number): number {
  return drive.kind === "recording" ? sampleGrid(drive.ensemble, t) : NEUTRAL_VOLUME;
}

/** Ages of the last two swells at or before t (9 = none), newest first. */
export function swellAges(drive: AudioDrive, t: number): [number, number] {
  if (drive.kind !== "recording") return [9, 9];
  const s = drive.swells;
  let lo = 0;
  let hi = s.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (s[mid] <= t) lo = mid + 1;
    else hi = mid;
  }
  return [lo >= 1 ? t - s[lo - 1] : 9, lo >= 2 ? t - s[lo - 2] : 9];
}

/* ------------------------- per-buffer cache ------------------------- */

interface Entry {
  version: number;
  promise: Promise<RecordingFeatures>;
  waiters: number;
  controller: AbortController;
  settled: boolean;
}
const cache = new WeakMap<object, Entry>();

/**
 * Features for a decoded buffer, shared by Preview and export. Keyed by the
 * buffer object and FEATURES_VERSION; an aborted or failed analysis is not
 * cached. The analysis is cancelled when every caller waiting on it has
 * aborted (callers without a signal keep it alive).
 */
export function featuresFor(buffer: AudioBufferLike, signal?: AbortSignal): Promise<RecordingFeatures> {
  if (signal?.aborted) return Promise.reject(ABORT());
  let entry = cache.get(buffer);
  if (!entry || entry.version !== FEATURES_VERSION) {
    const controller = new AbortController();
    const created: Entry = { version: FEATURES_VERSION, promise: analyzeRecording(buffer, controller.signal), waiters: 0, controller, settled: false };
    created.promise.then(
      () => (created.settled = true),
      () => {
        created.settled = true;
        if (cache.get(buffer) === created) cache.delete(buffer);
      },
    );
    cache.set(buffer, created);
    entry = created;
  }
  const e = entry;
  if (!signal) {
    e.waiters = Infinity;
    return e.promise;
  }
  e.waiters++;
  return new Promise<RecordingFeatures>((resolve, reject) => {
    const onAbort = () => {
      e.waiters--;
      if (e.waiters <= 0 && !e.settled) {
        e.controller.abort();
        if (cache.get(buffer) === e) cache.delete(buffer);
      }
      reject(ABORT());
    };
    signal.addEventListener("abort", onAbort, { once: true });
    e.promise.then(
      (v) => {
        signal.removeEventListener("abort", onAbort);
        resolve(v);
      },
      (err) => {
        signal.removeEventListener("abort", onAbort);
        reject(err);
      },
    );
  });
}
