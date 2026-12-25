import { getAudioContext } from "./context";

/**
 * Test de latence automatique.
 *
 * Le jeu compare la voix détectée à la partition : il doit savoir de combien
 * la voix arrive en retard sur la musique (sortie audio + entrée micro + analyse).
 * On joue une série de clics et on écoute le micro :
 * - avec des haut-parleurs, le micro entend les clics eux-mêmes (aller-retour exact) ;
 * - avec un casque, le joueur tape dans ses mains (ou dit « ta ») sur chaque clic :
 *   il se cale sur ce qu'il entend, exactement comme quand il chante.
 * Dans les deux cas, l'écart clic → son capté est le retard à compenser.
 */

export const CLICK_COUNT = 8;
const CLICK_INTERVAL = 0.75;
const FIRST_CLICK_DELAY = 0.6;
/** Fenêtre de recherche autour de chaque clic (s). */
const SEARCH_BEFORE = 0.12;
const SEARCH_AFTER = 0.55;
/** Délai propre à l'analyse de hauteur (fenêtre YIN + filtre médian), en s. */
export const ANALYSIS_DELAY = 0.03;

/**
 * Cherche l'attaque d'un son dans `buf` (dernier échantillon = `endTime`, temps
 * AudioContext) autour de l'instant `clickTime`. Renvoie le temps d'arrivée, ou null.
 * Enveloppe d'énergie par blocs de 1 ms sur le signal dérivé (coupe les graves) ;
 * seuil = bruit de fond + 8 écarts-types et au moins 25 % du pic.
 */
export function findOnset(buf: Float32Array, sr: number, endTime: number, clickTime: number): number | null {
  const startTime = endTime - buf.length / sr;
  const block = Math.max(16, Math.round(sr / 1000));
  const from = Math.max(1, Math.floor((clickTime - SEARCH_BEFORE - startTime) * sr));
  const to = Math.min(buf.length, Math.floor((clickTime + SEARCH_AFTER - startTime) * sr));
  if (to - from < block * 20) return null;
  const env: number[] = [];
  for (let i = from; i + block <= to; i += block) {
    let e = 0;
    for (let j = i; j < i + block; j++) {
      const d = buf[j] - buf[j - 1];
      e += d * d;
    }
    env.push(e / block);
  }
  // Bruit de fond : les 40 % de blocs les plus calmes.
  const sorted = [...env].sort((a, b) => a - b);
  const calm = sorted.slice(0, Math.max(5, Math.floor(sorted.length * 0.4)));
  const mean = calm.reduce((s, v) => s + v, 0) / calm.length;
  const sd = Math.sqrt(calm.reduce((s, v) => s + (v - mean) ** 2, 0) / calm.length);
  const peak = sorted[sorted.length - 1];
  const thr = Math.max(mean + 8 * sd, mean * 6, peak * 0.25);
  if (peak < 1e-9 || peak < mean * 20) return null;
  for (let k = 0; k < env.length; k++) {
    if (env[k] >= thr) {
      // Affinage à l'échantillon : premier dépassement de 30 % du pic local.
      const i0 = from + k * block;
      let localPeak = 0;
      for (let j = i0; j < Math.min(to, i0 + block * 3); j++) localPeak = Math.max(localPeak, Math.abs(buf[j] - buf[j - 1]));
      let idx = i0;
      for (let j = Math.max(from, i0 - block); j < i0 + block; j++) {
        if (Math.abs(buf[j] - buf[j - 1]) >= localPeak * 0.3) {
          idx = j;
          break;
        }
      }
      return startTime + idx / sr;
    }
  }
  return null;
}

/** Latence estimée sans mesure : sortie audio annoncée par le système + entrée/analyse (~50 ms). */
export function estimatedLatency(): number {
  const ctx = getAudioContext();
  return (ctx.outputLatency || 0) + (ctx.baseLatency || 0) + 0.05;
}

/**
 * Convertit une mesure en réglage « compensation de latence » (ms), le jeu
 * ajoutant ce réglage à `estimatedLatency()`.
 */
export function compensationFor(roundTrip: number, estimate = estimatedLatency()): number {
  const ms = (roundTrip + ANALYSIS_DELAY - estimate) * 1000;
  return Math.max(-100, Math.min(400, Math.round(ms / 5) * 5));
}

/** Combine les mesures : médiane, avec un indicateur de dispersion (écart absolu médian). */
export function summarizeDelays(delays: number[]): { latency: number; spread: number; count: number } | null {
  const valid = delays.filter((d) => Number.isFinite(d) && d > -0.1 && d < 0.6);
  if (valid.length < Math.ceil(CLICK_COUNT / 2)) return null;
  const s = [...valid].sort((a, b) => a - b);
  const med = s[Math.floor(s.length / 2)];
  const dev = s.map((d) => Math.abs(d - med)).sort((a, b) => a - b);
  const spread = dev[Math.floor(dev.length / 2)];
  // Écarte les valeurs aberrantes puis refait la moyenne des mesures cohérentes.
  const kept = s.filter((d) => Math.abs(d - med) <= Math.max(0.02, 3 * spread));
  // Trop peu de mesures concordantes : bruit ou chant sans rapport avec les clics.
  if (kept.length < Math.ceil(CLICK_COUNT / 2) || spread > 0.04) return null;
  const latency = kept.reduce((a, b) => a + b, 0) / kept.length;
  return { latency, spread, count: kept.length };
}

function clickBuffer(ctx: BaseAudioContext): AudioBuffer {
  // Clic sec et brillant : bruit blanc + sinus 2 kHz, décroissance en 6 ms.
  const len = Math.floor(ctx.sampleRate * 0.03);
  const b = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < len; i++) {
    const t = i / ctx.sampleRate;
    d[i] = (0.6 * (Math.random() * 2 - 1) + 0.6 * Math.sin(2 * Math.PI * 2000 * t)) * Math.exp(-t / 0.006);
  }
  return b;
}

export interface LatencyResult {
  /** Retard total voix/musique mesuré (s), hors analyse. */
  roundTrip: number;
  spread: number;
  count: number;
}

/**
 * Lance la série de clics et mesure. `onClick(i)` est appelé à chaque clic
 * (pour l'animation). `input` = sortie du micro (après gain).
 */
export async function measureLatency(input: AudioNode, onClick?: (i: number, detected: boolean) => void, signal?: AbortSignal): Promise<LatencyResult | null> {
  const ctx = getAudioContext();
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 32768;
  analyser.smoothingTimeConstant = 0;
  input.connect(analyser);
  const out = ctx.createGain();
  out.gain.value = 0.9;
  out.connect(ctx.destination);
  const click = clickBuffer(ctx);
  const t0 = ctx.currentTime + FIRST_CLICK_DELAY;
  const times: number[] = [];
  for (let i = 0; i < CLICK_COUNT; i++) {
    const src = ctx.createBufferSource();
    src.buffer = click;
    src.connect(out);
    const t = t0 + i * CLICK_INTERVAL;
    src.start(t);
    times.push(t);
  }
  const buf = new Float32Array(analyser.fftSize);
  const delays: number[] = [];
  try {
    for (let i = 0; i < CLICK_COUNT; i++) {
      const readAt = times[i] + SEARCH_AFTER + 0.03;
      while (ctx.currentTime < readAt) {
        if (signal?.aborted) return null;
        await new Promise((r) => setTimeout(r, 15));
      }
      analyser.getFloatTimeDomainData(buf);
      const arrival = findOnset(buf, ctx.sampleRate, ctx.currentTime, times[i]);
      if (arrival !== null) delays.push(arrival - times[i]);
      onClick?.(i, arrival !== null);
    }
  } finally {
    input.disconnect(analyser);
    out.disconnect();
  }
  const sum = summarizeDelays(delays);
  return sum ? { roundTrip: sum.latency, spread: sum.spread, count: sum.count } : null;
}
