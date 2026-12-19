/**
 * Détection de hauteur YIN (de Cheveigné & Kawahara, 2002).
 * Étapes : différence -> différence normalisée cumulée (CMND) -> seuil absolu
 * -> interpolation parabolique. Renvoie la fréquence et une "clarté" 0..1.
 */

export interface PitchResult {
  freq: number;
  /** 1 - d'(tau) : plus c'est proche de 1, plus le signal est périodique. */
  clarity: number;
}

export interface YinOptions {
  threshold?: number;
  minFreq?: number;
  maxFreq?: number;
}

export class YinDetector {
  private diff: Float32Array;
  private cmnd: Float32Array;

  constructor(private readonly bufferSize: number) {
    const half = Math.floor(bufferSize / 2);
    this.diff = new Float32Array(half);
    this.cmnd = new Float32Array(half);
  }

  detect(buf: Float32Array, sampleRate: number, opts: YinOptions = {}): PitchResult | null {
    const threshold = opts.threshold ?? 0.15;
    const minFreq = opts.minFreq ?? 65; // ~C2, voix grave
    const maxFreq = opts.maxFreq ?? 1100; // ~C#6, voix aiguë
    const n = Math.min(buf.length, this.bufferSize);
    const half = Math.floor(n / 2);
    const tauMin = Math.max(2, Math.floor(sampleRate / maxFreq));
    const tauMax = Math.min(half - 1, Math.ceil(sampleRate / minFreq));
    if (tauMax <= tauMin + 2) return null;

    const diff = this.diff;
    const cmnd = this.cmnd;

    // 1. Fonction de différence d(tau)
    for (let tau = 1; tau <= tauMax; tau++) {
      let sum = 0;
      for (let i = 0; i < half; i++) {
        const d = buf[i] - buf[i + tau];
        sum += d * d;
      }
      diff[tau] = sum;
    }

    // 2. Différence normalisée cumulée
    cmnd[0] = 1;
    let running = 0;
    for (let tau = 1; tau <= tauMax; tau++) {
      running += diff[tau];
      cmnd[tau] = running > 0 ? (diff[tau] * tau) / running : 1;
    }

    // 3. Premier minimum sous le seuil
    let tauEst = -1;
    for (let tau = tauMin; tau <= tauMax; tau++) {
      if (cmnd[tau] < threshold) {
        while (tau + 1 <= tauMax && cmnd[tau + 1] < cmnd[tau]) tau++;
        tauEst = tau;
        break;
      }
    }
    if (tauEst < 0) return null;

    // 4. Interpolation parabolique pour une précision sous-échantillon
    let better = tauEst;
    if (tauEst > 1 && tauEst < tauMax) {
      const s0 = cmnd[tauEst - 1];
      const s1 = cmnd[tauEst];
      const s2 = cmnd[tauEst + 1];
      const denom = 2 * (2 * s1 - s2 - s0);
      if (denom !== 0) better = tauEst + (s2 - s0) / denom;
    }

    const freq = sampleRate / better;
    if (!Number.isFinite(freq) || freq < minFreq || freq > maxFreq) return null;
    return { freq, clarity: Math.max(0, Math.min(1, 1 - cmnd[tauEst])) };
  }
}

/** Niveau RMS d'un buffer. */
export function rms(buf: Float32Array): number {
  let s = 0;
  for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
  return Math.sqrt(s / buf.length);
}
