import { median, otsuThreshold } from "./dsp";
import type { Spectrogram } from "./spectrum";

/** Plage de hauteurs suivie : Mi2 (82 Hz) .. Do6 (1047 Hz), au dixième de demi-ton. */
export const MIDI_LO = 40;
export const MIDI_HI = 84;
export const BINS_PER_SEMITONE = 10;
export const NB = (MIDI_HI - MIDI_LO) * BINS_PER_SEMITONE + 1;

const HARMONICS = 16;
const ALPHA = 0.8;
const MAX_PEAKS = 40;
const KERNEL = 5; // demi-largeur du noyau (en dixièmes de demi-ton) : ±50 cents

/** Pondération « physiologique » : écrase la basse et l'extrême aigu, garde 150 Hz–3 kHz. */
function loudnessWeight(f: number): number {
  if (f < 150) return Math.pow(f / 150, 1.5);
  if (f > 3000) return 3000 / f;
  return 1;
}

const KERNEL_TABLE = (() => {
  const t = new Float64Array(2 * KERNEL * 20 + 1);
  for (let i = 0; i < t.length; i++) {
    const d = (i - KERNEL * 20) / (KERNEL * 20);
    t[i] = Math.cos((d * Math.PI) / 2) ** 2;
  }
  return t;
})();

/**
 * Fonction de saillance par sommation harmonique (inspirée de Melodia, Salamon & Gómez 2012) :
 * chaque pic spectral vote pour les fondamentales dont il pourrait être une harmonique.
 * Renvoie une matrice frames × NB.
 */
export function computeSalience(spec: Spectrogram, progress?: (p: number) => void): Float32Array {
  const { frames, bins: K, vocal, sr, frameSize } = spec;
  const binHz = sr / frameSize;
  const sal = new Float32Array(frames * NB);
  const pf = new Float64Array(K);
  const pa = new Float64Array(K);
  const hOff = new Float64Array(HARMONICS + 1);
  const hW = new Float64Array(HARMONICS + 1);
  for (let h = 1; h <= HARMONICS; h++) {
    hOff[h] = 12 * BINS_PER_SEMITONE * Math.log2(h);
    hW[h] = Math.pow(ALPHA, h - 1);
  }
  const fMin = 440 * Math.pow(2, (MIDI_LO - 69) / 12) * 0.97;
  for (let f = 0; f < frames; f++) {
    const row = f * K;
    let fmax = 0;
    for (let k = 1; k < K - 1; k++) if (vocal[row + k] > fmax) fmax = vocal[row + k];
    if (fmax < 1e-6) continue;
    const thr = fmax * 0.01;
    let np = 0;
    for (let k = 2; k < K - 1; k++) {
      const v = vocal[row + k];
      if (v > thr && v > vocal[row + k - 1] && v >= vocal[row + k + 1]) {
        const a = Math.log(vocal[row + k - 1] + 1e-12);
        const b = Math.log(v);
        const c = Math.log(vocal[row + k + 1] + 1e-12);
        const den = a - 2 * b + c;
        const p = den < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / den)) : 0;
        const freq = (k + p) * binHz;
        pf[np] = freq;
        pa[np] = Math.exp(b - 0.25 * (a - c) * p) * loudnessWeight(freq);
        np++;
      }
    }
    // On ne garde que les pics les plus forts (tri partiel par sélection).
    if (np > MAX_PEAKS) {
      for (let i = 0; i < MAX_PEAKS; i++) {
        let bi = i;
        for (let j = i + 1; j < np; j++) if (pa[j] > pa[bi]) bi = j;
        if (bi !== i) {
          let t = pa[i];
          pa[i] = pa[bi];
          pa[bi] = t;
          t = pf[i];
          pf[i] = pf[bi];
          pf[bi] = t;
        }
      }
      np = MAX_PEAKS;
    }
    const srow = f * NB;
    for (let i = 0; i < np; i++) {
      const freq = pf[i];
      if (freq < fMin) continue;
      const base = (12 * Math.log2(freq / 440) + 69 - MIDI_LO) * BINS_PER_SEMITONE;
      const amp = pa[i];
      for (let h = 1; h <= HARMONICS; h++) {
        const pos = base - hOff[h];
        if (pos < -KERNEL) break;
        if (pos > NB - 1 + KERNEL) continue;
        const w = amp * hW[h];
        const b0 = Math.max(0, Math.ceil(pos - KERNEL));
        const b1 = Math.min(NB - 1, Math.floor(pos + KERNEL));
        for (let b = b0; b <= b1; b++) {
          sal[srow + b] += w * KERNEL_TABLE[Math.round((b - pos) * 20) + KERNEL * 20];
        }
      }
    }
    if (progress && (f & 511) === 0) progress(f / frames);
  }
  progress?.(1);
  return sal;
}

export interface PitchTrack {
  frames: number;
  /** Trames par seconde. */
  fps: number;
  /** Hauteur MIDI fractionnaire de la ligne mélodique principale (définie partout). */
  midi: Float32Array;
  /** Énergie harmonique de cette ligne (saillance au point suivi). */
  strength: Float32Array;
  /** Score de « présence de voix » (plus haut = plus probable). */
  voicingScore: Float32Array;
  /** Décision finale : 1 = voix présente. */
  voiced: Uint8Array;
}

/** Poids de l'indice « formants » dans la décision voix / pas voix (mix complet). */
const FORMANT_WEIGHT = 1.3;

/** Marge (en écarts types) exigée d'un îlot de voix très court dans un mix. */
const ISLAND_MARGIN = 1.0;

const STEP_COST = 0.04; // coût par dixième de demi-ton parcouru d'une trame à l'autre
const JUMP_COST = 3.5; // coût d'un saut quelconque (changement de note franc)

/**
 * Suivi de la mélodie principale par programmation dynamique (Viterbi) sur la saillance :
 * on cherche le chemin le plus saillant qui reste continu, sauf sauts francs.
 * Transformée de distance L1 en deux passes : O(trames × NB).
 */
export function trackMelody(sal: Float32Array, frames: number): { bin: Uint16Array; midi: Float32Array; strength: Float32Array } {
  const back = new Uint16Array(frames * NB);
  let V = new Float64Array(NB);
  let next = new Float64Array(NB);
  const D = new Float64Array(NB);
  const arg = new Int32Array(NB);
  const e = new Float64Array(NB);
  for (let t = 0; t < frames; t++) {
    const row = t * NB;
    let rmax = 0;
    for (let b = 0; b < NB; b++) if (sal[row + b] > rmax) rmax = sal[row + b];
    const inv = rmax > 0 ? 1 / rmax : 0;
    for (let b = 0; b < NB; b++) e[b] = Math.log(sal[row + b] * inv + 0.02);
    if (t === 0) {
      for (let b = 0; b < NB; b++) {
        V[b] = e[b];
        back[b] = b;
      }
      continue;
    }
    D[0] = V[0];
    arg[0] = 0;
    for (let b = 1; b < NB; b++) {
      const cand = D[b - 1] - STEP_COST;
      if (V[b] >= cand) {
        D[b] = V[b];
        arg[b] = b;
      } else {
        D[b] = cand;
        arg[b] = arg[b - 1];
      }
    }
    for (let b = NB - 2; b >= 0; b--) {
      const cand = D[b + 1] - STEP_COST;
      if (cand > D[b]) {
        D[b] = cand;
        arg[b] = arg[b + 1];
      }
    }
    let gmax = -Infinity;
    let garg = 0;
    for (let b = 0; b < NB; b++)
      if (V[b] > gmax) {
        gmax = V[b];
        garg = b;
      }
    let nmax = -Infinity;
    for (let b = 0; b < NB; b++) {
      let d = D[b];
      let a = arg[b];
      if (gmax - JUMP_COST > d) {
        d = gmax - JUMP_COST;
        a = garg;
      }
      const v = d + e[b];
      next[b] = v;
      back[row + b] = a;
      if (v > nmax) nmax = v;
    }
    for (let b = 0; b < NB; b++) next[b] -= nmax;
    const tmp = V;
    V = next;
    next = tmp;
  }
  const bin = new Uint16Array(frames);
  let cur = 0;
  for (let b = 1; b < NB; b++) if (V[b] > V[cur]) cur = b;
  for (let t = frames - 1; t >= 0; t--) {
    bin[t] = cur;
    cur = back[t * NB + cur];
  }
  const midi = new Float32Array(frames);
  const strength = new Float32Array(frames);
  for (let t = 0; t < frames; t++) {
    const row = t * NB;
    const b = bin[t];
    const y1 = sal[row + b];
    let delta = 0;
    if (b > 0 && b < NB - 1) {
      const y0 = sal[row + b - 1];
      const y2 = sal[row + b + 1];
      const den = y0 - 2 * y1 + y2;
      if (den < 0) delta = Math.max(-0.5, Math.min(0.5, (0.5 * (y0 - y2)) / den));
    }
    midi[t] = MIDI_LO + (b + delta) / BINS_PER_SEMITONE;
    strength[t] = y1;
  }
  return { bin, midi, strength };
}

/** Rapport entre la ligne suivie et le meilleur concurrent hors octave : une voix seule « domine ». */
function dominance(sal: Float32Array, t: number, b: number): number {
  const row = t * NB;
  const own = sal[row + b];
  let rival = 0;
  for (let k = 0; k < NB; k++) {
    const d = Math.abs(k - b);
    // Exclut le voisinage de la note et de ses octaves/quinte (mêmes harmoniques).
    if (d <= 15 || Math.abs(d - 120) <= 15 || Math.abs(d - 190) <= 12 || Math.abs(d - 240) <= 15) continue;
    if (sal[row + k] > rival) rival = sal[row + k];
  }
  return own / (rival + own * 0.05 + 1e-12);
}

/**
 * Énergie des harmoniques de la hauteur suivie dans la zone 1–4 kHz (formants de la voix).
 * Une voix y est très présente ; une basse ou une nappe qui « gagnent » pendant un silence
 * du chanteur n'y ont presque rien.
 */
function formantSupport(spec: Spectrogram, t: number, midi: number): number {
  const { bins: K, vocal, sr, frameSize } = spec;
  const binHz = sr / frameSize;
  const row = t * K;
  const k0 = Math.ceil(1000 / binHz);
  const k1 = Math.min(K - 2, Math.floor(4000 / binHz));
  const f0 = 440 * Math.pow(2, (midi - 69) / 12);
  let harm = 0;
  for (let h = Math.ceil(1000 / f0); h * f0 <= 4000; h++) {
    const c = Math.round((h * f0) / binHz);
    if (c < k0 || c > k1) continue;
    let m = 0;
    for (let k = c - 1; k <= c + 1; k++) m = Math.max(m, vocal[row + k]);
    harm += m * m;
  }
  return harm;
}

/**
 * Décide où la voix est présente. Score par trame : énergie harmonique (log, normalisée
 * sur la chanson) + domination de la ligne suivie ; seuil automatique (Otsu), puis
 * nettoyage (trous ≤ 35 ms comblés, îlots < 50 ms supprimés).
 */
export function detectVoicing(
  sal: Float32Array,
  track: { bin: Uint16Array; strength: Float32Array; midi: Float32Array },
  spec: Spectrogram,
  isolated: boolean,
): { score: Float32Array; voiced: Uint8Array } {
  const frames = spec.frames;
  const ls = new Float32Array(frames);
  let peak = 0;
  for (let t = 0; t < frames; t++) if (track.strength[t] > peak) peak = track.strength[t];
  const floor = peak * 1e-4 + 1e-9;
  for (let t = 0; t < frames; t++) ls[t] = Math.log(track.strength[t] + floor);
  const active: number[] = [];
  for (let t = 0; t < frames; t++) if (track.strength[t] > peak * 1e-3) active.push(ls[t]);
  const med = active.length ? median(active) : 0;
  const dev = active.length ? median(active.map((v) => Math.abs(v - med))) + 1e-6 : 1;
  // Énergie « formants » normalisée de la même façon (médiane / écart absolu médian).
  const lf = new Float32Array(frames);
  if (!isolated) {
    let fpeak = 0;
    const fs = new Float32Array(frames);
    for (let t = 0; t < frames; t++) {
      fs[t] = formantSupport(spec, t, track.midi[t]);
      if (fs[t] > fpeak) fpeak = fs[t];
    }
    for (let t = 0; t < frames; t++) lf[t] = Math.log(fs[t] + fpeak * 1e-5 + 1e-12);
  }
  const fmed = isolated ? 0 : median(lf);
  const fdev = isolated ? 1 : median(Array.from(lf, (v) => Math.abs(v - fmed))) + 1e-6;
  const raw = new Float32Array(frames);
  for (let t = 0; t < frames; t++) {
    let s = (ls[t] - med) / (1.4826 * dev);
    if (!isolated) {
      s += 0.9 * Math.log(Math.max(0.05, dominance(sal, t, track.bin[t])));
      s += (FORMANT_WEIGHT * (lf[t] - fmed)) / (1.4826 * fdev);
    }
    raw[t] = s;
  }
  // Lissage court (moyenne sur 5 trames ≈ 58 ms).
  const score = new Float32Array(frames);
  for (let t = 0; t < frames; t++) {
    let acc = 0;
    let c = 0;
    for (let k = -2; k <= 2; k++) {
      const i = t + k;
      if (i >= 0 && i < frames) {
        acc += raw[i];
        c++;
      }
    }
    score[t] = acc / c;
  }
  let thr = otsuThreshold(score);
  // Une voix isolée a des silences quasi parfaits : seuil un peu plus permissif.
  if (isolated) thr -= 0.35;
  const voiced = new Uint8Array(frames);
  for (let t = 0; t < frames; t++) voiced[t] = score[t] > thr && track.strength[t] > peak * 2e-3 ? 1 : 0;
  // Comble les micro-coupures (≤ 35 ms) puis retire les îlots trop courts : < 58 ms pour une voix
  // isolée, < 105 ms dans un mix (coups de caisse claire, attaques d'instruments).
  fillRuns(voiced, 0, 3, 1);
  fillRuns(voiced, 1, 4, 0);
  if (!isolated) {
    // Dans un mix, un îlot court (< 105 ms) n'est gardé que s'il est franchement « vocal ».
    for (let i = 0; i < frames; ) {
      if (!voiced[i]) {
        i++;
        continue;
      }
      let j = i;
      let acc = 0;
      while (j < frames && voiced[j]) acc += score[j++];
      if (j - i <= 9 && acc / (j - i) < thr + ISLAND_MARGIN) voiced.fill(0, i, j);
      i = j;
    }
  }
  return { score, voiced };
}

/** Remplace par `to` toute suite de `value` de longueur ≤ maxLen entourée d'autres valeurs. */
function fillRuns(a: Uint8Array, value: number, maxLen: number, to: number): void {
  let i = 0;
  while (i < a.length) {
    if (a[i] !== value) {
      i++;
      continue;
    }
    let j = i;
    while (j < a.length && a[j] === value) j++;
    if (j - i <= maxLen && i > 0 && j < a.length) a.fill(to, i, j);
    i = j;
  }
}

/** Analyse complète : saillance -> ligne mélodique -> voisement. */
export function extractMelody(spec: Spectrogram, isolated: boolean, progress?: (p: number) => void): PitchTrack {
  const sal = computeSalience(spec, (p) => progress?.(p * 0.7));
  const track = trackMelody(sal, spec.frames);
  progress?.(0.85);
  const { score, voiced } = detectVoicing(sal, track, spec, isolated);
  progress?.(1);
  return {
    frames: spec.frames,
    fps: spec.sr / spec.hop,
    midi: track.midi,
    strength: track.strength,
    voicingScore: score,
    voiced,
  };
}
