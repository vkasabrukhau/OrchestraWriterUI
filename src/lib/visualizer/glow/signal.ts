/**
 * Numeric helpers matching the SciPy calls in orchestra_glow/scene.py:
 * gaussian_filter1d (mode "reflect", truncate 4) and find_peaks (height,
 * prominence, distance).
 */

const kernels = new Map<number, Float64Array>();

/** Normalized Gaussian taps for a sigma in samples (scipy: radius = int(4σ + 0.5)). */
export function gaussianKernel(sigma: number): Float64Array {
  const s = Math.max(0.01, sigma);
  const key = Math.round(s * 1e6);
  const hit = kernels.get(key);
  if (hit) return hit;
  const radius = Math.floor(4 * s + 0.5);
  const k = new Float64Array(2 * radius + 1);
  let sum = 0;
  for (let i = -radius; i <= radius; i++) {
    const v = Math.exp(-0.5 * (i / s) ** 2);
    k[i + radius] = v;
    sum += v;
  }
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  kernels.set(key, k);
  return k;
}

/** scipy "reflect" index (d c b a | a b c d | d c b a). */
export function reflectIndex(i: number, n: number): number {
  if (n === 1) return 0;
  const period = 2 * n;
  let j = ((i % period) + period) % period;
  if (j >= n) j = period - 1 - j;
  return j;
}

/** gaussian_filter1d(x, sigma) with mode "reflect". */
export function gaussianSmooth(x: ArrayLike<number>, sigma: number, out?: Float64Array): Float64Array {
  const n = x.length;
  const k = gaussianKernel(sigma);
  const r = (k.length - 1) >> 1;
  const y = out ?? new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let acc = 0;
    if (i - r >= 0 && i + r < n) {
      for (let j = -r; j <= r; j++) acc += k[j + r] * x[i + j];
    } else {
      for (let j = -r; j <= r; j++) acc += k[j + r] * x[reflectIndex(i + j, n)];
    }
    y[i] = acc;
  }
  return y;
}

/**
 * Smooth the interior [from, to) of `x` with a Gaussian, treating `x` as a
 * window of a longer signal (no edge handling: the caller supplies margins of
 * at least the kernel radius). Values outside [from, to) are left as 0.
 */
export function gaussianInterior(x: ArrayLike<number>, sigma: number, from: number, to: number, out?: Float64Array): Float64Array {
  const n = x.length;
  const k = gaussianKernel(sigma);
  const r = (k.length - 1) >> 1;
  const y = out ?? new Float64Array(n);
  for (let i = from; i < to; i++) {
    let acc = 0;
    const a = Math.max(-r, -i);
    const b = Math.min(r, n - 1 - i);
    for (let j = a; j <= b; j++) acc += k[j + r] * x[i + j];
    y[i] = acc;
  }
  return y;
}

export function gaussianRadius(sigma: number): number {
  return (gaussianKernel(sigma).length - 1) >> 1;
}

/** scipy.signal.find_peaks(x, height, prominence, distance). Returns peak indexes ascending. */
export function findPeaks(x: ArrayLike<number>, opts: { height: number; prominence: number; distance: number }): number[] {
  const n = x.length;
  // local maxima with plateaus (midpoint), as _local_maxima_1d
  let peaks: number[] = [];
  let i = 1;
  while (i < n - 1) {
    if (x[i - 1] < x[i]) {
      let ahead = i + 1;
      while (ahead < n - 1 && x[ahead] === x[i]) ahead++;
      if (x[ahead] < x[i]) {
        peaks.push((i + ahead - 1) >> 1);
        i = ahead;
      }
    }
    i++;
  }
  peaks = peaks.filter((p) => x[p] >= opts.height);
  // distance: keep the highest, drop neighbors closer than `distance`
  const distance = Math.ceil(opts.distance);
  if (distance > 1 && peaks.length > 1) {
    const keep = peaks.map(() => true);
    const order = peaks.map((_, j) => j).sort((a, b) => x[peaks[a]] - x[peaks[b]] || a - b);
    for (let o = order.length - 1; o >= 0; o--) {
      const j = order[o];
      if (!keep[j]) continue;
      for (let k = j - 1; k >= 0 && peaks[j] - peaks[k] < distance; k--) keep[k] = false;
      for (let k = j + 1; k < peaks.length && peaks[k] - peaks[j] < distance; k++) keep[k] = false;
    }
    peaks = peaks.filter((_, j) => keep[j]);
  }
  // prominence (wlen = None)
  return peaks.filter((p) => {
    const h = x[p];
    let leftMin = h;
    for (let k = p; k >= 0 && x[k] <= h; k--) leftMin = Math.min(leftMin, x[k]);
    let rightMin = h;
    for (let k = p; k < n && x[k] <= h; k++) rightMin = Math.min(rightMin, x[k]);
    return h - Math.max(leftMin, rightMin) >= opts.prominence;
  });
}
