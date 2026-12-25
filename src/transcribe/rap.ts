import type { PitchTrack } from "./melody";
import type { DraftNote } from "./notes";
import type { Spectrogram } from "./spectrum";

/**
 * Découpage « rap » : dans le rap, la hauteur compte peu et glisse sans cesse ; ce qui compte,
 * c'est le placement des syllabes. On découpe donc la voix en syllabes à partir de son
 * énergie (creux entre deux voyelles, silences des consonnes sourdes), au lieu de chercher
 * des paliers de hauteur. Chaque syllabe devient une note « libre » notée sur le rythme.
 */

/** Durée minimale d'une syllabe (s). */
const MIN_SYL = 0.07;
/** Profondeur minimale d'un creux d'énergie entre deux syllabes (dB). */
const DIP_DB = 2.5;
/** Trous de voisement plus courts que ceci (s) : simple consonne voisée, la syllabe continue. */
const BRIDGE = 0.025;

/** Énergie de la voix par trame (dB), bande 120 Hz - 4 kHz du spectre « voix ». */
export function vocalEnergyDb(spec: Spectrogram): Float32Array {
  const binHz = spec.sr / spec.frameSize;
  const b0 = Math.max(1, Math.floor(120 / binHz));
  const b1 = Math.min(spec.bins, Math.ceil(4000 / binHz));
  const out = new Float32Array(spec.frames);
  for (let t = 0; t < spec.frames; t++) {
    let e = 0;
    const row = t * spec.bins;
    for (let b = b0; b < b1; b++) {
      const m = spec.vocal[row + b];
      e += m * m;
    }
    out[t] = 10 * Math.log10(e + 1e-12);
  }
  // Lissage léger (3 trames ≈ 35 ms) : garde les creux entre syllabes rapides.
  const sm = new Float32Array(out.length);
  for (let t = 0; t < out.length; t++) {
    const a = out[Math.max(0, t - 1)];
    const b = out[Math.min(out.length - 1, t + 1)];
    sm[t] = 0.25 * a + 0.5 * out[t] + 0.25 * b;
  }
  return sm;
}

function median(xs: number[]): number {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[s.length >> 1];
}

/**
 * Coupe une zone voisée [a, b[ aux creux d'énergie assez marqués, récursivement : le creux le
 * plus profond d'abord, tant que chaque morceau garde une durée de syllabe.
 */
function splitAtDips(e: Float32Array, a: number, b: number, minLen: number, out: [number, number][]): void {
  if (b - a < 2 * minLen) {
    out.push([a, b]);
    return;
  }
  let best = -1;
  let bestDepth = DIP_DB;
  for (let t = a + minLen; t < b - minLen; t++) {
    if (!(e[t] <= e[t - 1] && e[t] <= e[t + 1])) continue;
    let left = -Infinity;
    for (let k = a; k < t; k++) left = Math.max(left, e[k]);
    let right = -Infinity;
    for (let k = t + 1; k < b; k++) right = Math.max(right, e[k]);
    const depth = Math.min(left, right) - e[t];
    if (depth > bestDepth) {
      bestDepth = depth;
      best = t;
    }
  }
  if (best < 0) {
    out.push([a, b]);
    return;
  }
  splitAtDips(e, a, best, minLen, out);
  splitAtDips(e, best, b, minLen, out);
}

/** Zones voisées -> syllabes (notes libres), hauteur indicative = médiane de la ligne mélodique. */
export function segmentRap(track: PitchTrack, spec: Spectrogram, tuning: number): DraftNote[] {
  const { frames: T, fps, voiced } = track;
  const e = vocalEnergyDb(spec);
  const bridge = Math.round(BRIDGE * fps);
  const minLen = Math.max(2, Math.round(MIN_SYL * fps));
  // 1. Zones voisées, en comblant les micro-coupures.
  const zones: [number, number][] = [];
  let t = 0;
  while (t < T) {
    while (t < T && !voiced[t]) t++;
    if (t >= T) break;
    const a = t;
    let b = t;
    while (t < T) {
      if (voiced[t]) b = ++t;
      else {
        let g = t;
        while (g < T && !voiced[g]) g++;
        if (g - t <= bridge && g < T) t = g;
        else break;
      }
    }
    if (b - a >= minLen) zones.push([a, b]);
  }
  // 2. Syllabes : creux d'énergie à l'intérieur de chaque zone.
  const notes: DraftNote[] = [];
  for (const [a, b] of zones) {
    const parts: [number, number][] = [];
    splitAtDips(e, a, b, minLen, parts);
    parts.forEach(([s, f], k) => {
      const pitches: number[] = [];
      let strong = 0;
      for (let i = s; i < f; i++) {
        pitches.push(track.midi[i] - tuning);
        strong += track.voicingScore[i] > 0 ? 1 : 0;
      }
      const pitch = median(pitches);
      notes.push({
        start: s / fps,
        end: f / fps,
        midi: Math.round(pitch),
        pitch,
        conf: Math.min(1, 0.4 + (0.6 * strong) / Math.max(1, f - s)),
        ...(k > 0 ? { split: true } : {}),
      });
    });
  }
  return notes;
}
