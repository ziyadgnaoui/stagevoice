import { FFT, hann, slidingMedian } from "./dsp";

/** Fréquence d'échantillonnage d'analyse (le navigateur rééchantillonne le fichier). */
export const ANALYSIS_SR = 22050;
export const FRAME_SIZE = 2048;
export const HOP = 256;
/** Au-delà, la voix n'apporte plus d'information utile à la hauteur. */
const MAX_FREQ = 5000;

export interface Spectrogram {
  sr: number;
  hop: number;
  frameSize: number;
  frames: number;
  /** Nombre de bandes conservées (0 .. MAX_FREQ). */
  bins: number;
  /** Magnitude « voix » : canal central (si stéréo) puis partie harmonique (HPSS). frames × bins. */
  vocal: Float32Array;
  /** Nouveauté spectrale du mix complet (attaques), une valeur par trame : sert au tempo. */
  onset: Float32Array;
}

export interface SpectrogramOptions {
  /** Atténue ce qui n'est pas au centre de l'image stéréo (la voix lead y est presque toujours). */
  centerExtract: boolean;
  /** Retire la partie percussive (batterie) par filtrage médian. */
  hpss: boolean;
}

function sameSignal(a: Float32Array, b: Float32Array): boolean {
  const step = Math.max(1, Math.floor(a.length / 4000));
  for (let i = 0; i < a.length; i += step) if (Math.abs(a[i] - b[i]) > 1e-6) return false;
  return true;
}

/**
 * Transformée de Fourier à court terme (fenêtre 93 ms, pas 11,6 ms).
 * Les deux canaux sont calculés avec une seule FFT complexe (gauche + i·droite).
 */
export function computeSpectrogram(
  left: Float32Array,
  right: Float32Array | null,
  sr: number,
  opts: SpectrogramOptions,
  progress?: (p: number) => void,
): Spectrogram {
  const N = FRAME_SIZE;
  const H = HOP;
  const frames = Math.max(1, Math.ceil(left.length / H));
  const K = Math.min(N / 2, Math.round((MAX_FREQ * N) / sr) + 1);
  const stereo = !!right && right.length === left.length && !sameSignal(left, right);
  const useCenter = stereo && opts.centerExtract;
  const win = hann(N);
  const fft = new FFT(N);
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  const vocal = new Float32Array(frames * K);
  const onset = new Float32Array(frames);
  const prevLog = new Float32Array(K);
  const sxy = new Float64Array(K);
  const sxx = new Float64Array(K);
  const syy = new Float64Array(K);
  const scale = 4 / N;
  const len = left.length;
  const r = stereo ? right! : null;

  for (let f = 0; f < frames; f++) {
    const c = f * H - N / 2;
    for (let i = 0; i < N; i++) {
      const idx = c + i;
      if (idx >= 0 && idx < len) {
        re[i] = left[idx] * win[i];
        im[i] = r ? r[idx] * win[i] : 0;
      } else {
        re[i] = 0;
        im[i] = 0;
      }
    }
    fft.transform(re, im);
    let flux = 0;
    const row = f * K;
    for (let k = 0; k < K; k++) {
      let mr: number;
      let mi: number;
      let weight = 1;
      if (r) {
        const nk = (N - k) & (N - 1);
        const a = re[k];
        const b = im[k];
        const cc = re[nk];
        const d = im[nk];
        const xr = (a + cc) * 0.5;
        const xi = (b - d) * 0.5;
        const yr = (b + d) * 0.5;
        const yi = (cc - a) * 0.5;
        mr = (xr + yr) * 0.5;
        mi = (xi + yi) * 0.5;
        if (useCenter) {
          // Cohérence gauche/droite lissée : ~1 pour une source au centre, ~0 sur les côtés.
          sxy[k] = 0.6 * sxy[k] + 0.4 * (xr * yr + xi * yi);
          sxx[k] = 0.6 * sxx[k] + 0.4 * (xr * xr + xi * xi);
          syy[k] = 0.6 * syy[k] + 0.4 * (yr * yr + yi * yi);
          const psi = Math.max(0, (2 * sxy[k]) / (sxx[k] + syy[k] + 1e-18));
          weight = 0.15 + 0.85 * psi * psi;
        }
      } else {
        mr = re[k];
        mi = im[k];
      }
      const m = Math.sqrt(mr * mr + mi * mi) * scale;
      vocal[row + k] = m * weight;
      const lg = Math.log(1 + 1000 * m);
      const diff = lg - prevLog[k];
      if (diff > 0) flux += diff;
      prevLog[k] = lg;
    }
    onset[f] = flux;
    if (progress && (f & 511) === 0) progress((f / frames) * (opts.hpss ? 0.6 : 1));
  }

  if (opts.hpss && frames > 3) {
    // HPSS (Fitzgerald 2010) : médiane temporelle = harmonique, médiane fréquentielle = percussif.
    const harm = new Float32Array(frames * K);
    const WT = 13;
    const WF = 17;
    const sorted = new Float64Array(Math.max(WT, WF));
    const ring = new Float64Array(Math.max(WT, WF));
    for (let k = 0; k < K; k++) {
      slidingMedian(vocal, k, harm, k, K, frames, WT, sorted, ring);
      if (progress && (k & 63) === 0) progress(0.6 + (k / K) * 0.25);
    }
    const perc = new Float32Array(K);
    for (let f = 0; f < frames; f++) {
      const row = f * K;
      slidingMedian(vocal, row, perc, 0, 1, K, WF, sorted, ring);
      for (let k = 0; k < K; k++) {
        const h = harm[row + k];
        const p = perc[k];
        const h2 = h * h;
        vocal[row + k] *= h2 / (h2 + p * p + 1e-20);
      }
      if (progress && (f & 1023) === 0) progress(0.85 + (f / frames) * 0.15);
    }
  }
  progress?.(1);
  return { sr, hop: H, frameSize: N, frames, bins: K, vocal, onset };
}
