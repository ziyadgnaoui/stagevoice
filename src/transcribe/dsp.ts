/**
 * Briques de traitement du signal, sans dépendance : FFT, fenêtre de Hann,
 * médiane glissante. Écrites pour tourner vite dans un Web Worker.
 */

/** FFT complexe radix-2, en place. */
export class FFT {
  readonly n: number;
  private readonly rev: Uint32Array;
  private readonly cos: Float64Array;
  private readonly sin: Float64Array;

  constructor(n: number) {
    if (n < 2 || (n & (n - 1)) !== 0) throw new Error("FFT : la taille doit être une puissance de 2");
    this.n = n;
    const bits = Math.round(Math.log2(n));
    this.rev = new Uint32Array(n);
    for (let i = 0; i < n; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      this.rev[i] = r;
    }
    this.cos = new Float64Array(n / 2);
    this.sin = new Float64Array(n / 2);
    for (let i = 0; i < n / 2; i++) {
      this.cos[i] = Math.cos((2 * Math.PI * i) / n);
      this.sin[i] = -Math.sin((2 * Math.PI * i) / n);
    }
  }

  transform(re: Float64Array, im: Float64Array): void {
    const n = this.n;
    const rev = this.rev;
    for (let i = 0; i < n; i++) {
      const j = rev[i];
      if (j > i) {
        let t = re[i];
        re[i] = re[j];
        re[j] = t;
        t = im[i];
        im[i] = im[j];
        im[j] = t;
      }
    }
    const cs = this.cos;
    const sn = this.sin;
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1;
      const step = n / size;
      for (let i = 0; i < n; i += size) {
        for (let j = 0, k = 0; j < half; j++, k += step) {
          const a = i + j;
          const b = a + half;
          const tr = re[b] * cs[k] - im[b] * sn[k];
          const ti = re[b] * sn[k] + im[b] * cs[k];
          re[b] = re[a] - tr;
          im[b] = im[a] - ti;
          re[a] += tr;
          im[a] += ti;
        }
      }
    }
  }
}

export function hann(n: number): Float64Array {
  const w = new Float64Array(n);
  for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
  return w;
}

/**
 * Médiane glissante (fenêtre impaire `w`, bords répliqués) d'une série lue avec un pas
 * `stride` : src[srcOff + i*stride] -> out[outOff + i*stride]. Coût O(count × w).
 */
export function slidingMedian(
  src: Float32Array,
  srcOff: number,
  out: Float32Array,
  outOff: number,
  stride: number,
  count: number,
  w: number,
  sorted: Float64Array,
  ring: Float64Array,
): void {
  const h = w >> 1;
  const at = (i: number) => src[srcOff + (i < 0 ? 0 : i >= count ? count - 1 : i) * stride];
  for (let k = 0; k < w; k++) ring[k] = at(k - h);
  for (let k = 0; k < w; k++) sorted[k] = ring[k];
  sorted.subarray(0, w).sort();
  let head = 0;
  for (let i = 0; i < count; i++) {
    out[outOff + i * stride] = sorted[h];
    const old = ring[head];
    const nv = at(i + h + 1);
    ring[head] = nv;
    head = head + 1 === w ? 0 : head + 1;
    let p = 0;
    while (p < w - 1 && sorted[p] !== old) p++;
    if (nv > old) {
      while (p < w - 1 && sorted[p + 1] < nv) {
        sorted[p] = sorted[p + 1];
        p++;
      }
    } else {
      while (p > 0 && sorted[p - 1] > nv) {
        sorted[p] = sorted[p - 1];
        p--;
      }
    }
    sorted[p] = nv;
  }
}

/** Médiane d'un tableau (copie). */
export function median(values: ArrayLike<number>): number {
  const a = Float64Array.from(values as ArrayLike<number>);
  if (a.length === 0) return NaN;
  a.sort();
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : 0.5 * (a[m - 1] + a[m]);
}

/** Seuil d'Otsu (séparation optimale en deux classes) sur des valeurs pondérées. */
export function otsuThreshold(values: ArrayLike<number>, weights?: ArrayLike<number>, bins = 128): number {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (!Number.isFinite(v)) continue;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  if (!(hi > lo)) return lo;
  const hist = new Float64Array(bins);
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (!Number.isFinite(v)) continue;
    const b = Math.min(bins - 1, Math.floor(((v - lo) / (hi - lo)) * bins));
    hist[b] += weights ? weights[i] : 1;
  }
  let total = 0;
  let sumAll = 0;
  for (let b = 0; b < bins; b++) {
    total += hist[b];
    sumAll += b * hist[b];
  }
  let w0 = 0;
  let sum0 = 0;
  let best = -1;
  let bestB = bins >> 1;
  for (let b = 0; b < bins - 1; b++) {
    w0 += hist[b];
    sum0 += b * hist[b];
    const w1 = total - w0;
    if (w0 <= 0 || w1 <= 0) continue;
    const m0 = sum0 / w0;
    const m1 = (sumAll - sum0) / w1;
    const between = w0 * w1 * (m0 - m1) * (m0 - m1);
    if (between > best) {
      best = between;
      bestB = b;
    }
  }
  return lo + ((bestB + 1) / bins) * (hi - lo);
}

/** Rééchantillonnage linéaire (repli si le signal n'est pas déjà à la bonne fréquence). */
export function resampleLinear(x: Float32Array, from: number, to: number): Float32Array {
  if (from === to) return x;
  const ratio = from / to;
  const n = Math.floor(x.length / ratio);
  const out = new Float32Array(n);
  // Moyenne glissante simple pour limiter le repliement lors d'un sous-échantillonnage.
  const k = Math.max(1, Math.floor(ratio));
  for (let i = 0; i < n; i++) {
    const pos = i * ratio;
    const i0 = Math.floor(pos);
    let acc = 0;
    let c = 0;
    for (let j = 0; j < k; j++) {
      const idx = i0 + j;
      if (idx < x.length) {
        const frac = j === 0 ? pos - i0 : 0;
        acc += idx + 1 < x.length ? x[idx] * (1 - frac) + x[idx + 1] * frac : x[idx];
        c++;
      }
    }
    out[i] = c ? acc / c : 0;
  }
  return out;
}
