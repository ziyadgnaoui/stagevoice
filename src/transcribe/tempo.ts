/**
 * Tempo et grille de temps à partir de la courbe d'attaques (flux spectral) :
 * autocorrélation pondérée (préférence autour de 120 BPM) puis suivi des temps
 * par programmation dynamique (Ellis 2007).
 */
export interface TempoResult {
  bpm: number;
  /** Instant (s) du premier temps de la grille, dans [0, 60/bpm). */
  beatOffset: number;
  /** 0..1 : netteté de la pulsation (faible = pas de batterie claire). */
  confidence: number;
  /** Temps détectés (s). */
  beats: number[];
}

function normalizedEnvelope(onset: Float32Array, fps: number): Float64Array {
  const n = onset.length;
  const w = Math.max(1, Math.round(fps * 0.4));
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i] + onset[i];
  const o = new Float64Array(n);
  let sq = 0;
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - w);
    const b = Math.min(n, i + w + 1);
    const mean = (prefix[b] - prefix[a]) / (b - a);
    const v = Math.max(0, onset[i] - mean);
    o[i] = v;
    sq += v * v;
  }
  const std = Math.sqrt(sq / Math.max(1, n)) || 1;
  for (let i = 0; i < n; i++) o[i] /= std;
  return o;
}

export function estimateTempo(onset: Float32Array, fps: number): TempoResult {
  const n = onset.length;
  const fallback: TempoResult = { bpm: 120, beatOffset: 0, confidence: 0, beats: [] };
  if (n < fps * 4) return fallback;
  const o = normalizedEnvelope(onset, fps);
  const minLag = Math.max(2, Math.floor((60 * fps) / 210));
  const maxLag = Math.min(n - 1, Math.ceil((60 * fps) / 55));
  const ac = new Float64Array(2 * maxLag + 2);
  for (let L = 1; L < ac.length && L < n; L++) {
    let s = 0;
    for (let t = 0; t + L < n; t++) s += o[t] * o[t + L];
    ac[L] = s / (n - L);
  }
  let best = -Infinity;
  let bestL = Math.round((60 * fps) / 120);
  let mean = 0;
  let m2 = 0;
  let count = 0;
  for (let L = minLag; L <= maxLag; L++) {
    const bpm = (60 * fps) / L;
    const prior = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 120) / 0.9, 2));
    const comb = ac[L] + 0.5 * (2 * L < ac.length ? ac[2 * L] : 0) + 0.25 * ac[Math.max(1, Math.round(L / 2))];
    const s = comb * prior;
    mean += ac[L];
    m2 += ac[L] * ac[L];
    count++;
    if (s > best) {
      best = s;
      bestL = L;
    }
  }
  mean /= count;
  const sd = Math.sqrt(Math.max(1e-12, m2 / count - mean * mean));
  // Interpolation parabolique de la période.
  let lag = bestL;
  if (bestL > minLag && bestL < maxLag) {
    const y0 = ac[bestL - 1];
    const y1 = ac[bestL];
    const y2 = ac[bestL + 1];
    const den = y0 - 2 * y1 + y2;
    if (den < 0) lag = bestL + Math.max(-0.5, Math.min(0.5, (0.5 * (y0 - y2)) / den));
  }
  const confidence = Math.max(0, Math.min(1, (ac[bestL] - mean) / (4 * sd)));

  // Suivi des temps (programmation dynamique).
  const P = lag;
  const score = new Float64Array(n);
  const backlink = new Int32Array(n).fill(-1);
  const lo = Math.round(P / 2);
  const hi = Math.round(2 * P);
  for (let t = 0; t < n; t++) {
    let bestPrev = 0;
    let arg = -1;
    for (let d = lo; d <= hi; d++) {
      const p = t - d;
      if (p < 0) break;
      const lr = Math.log(d / P);
      const v = score[p] - 100 * lr * lr;
      if (arg < 0 || v > bestPrev) {
        bestPrev = v;
        arg = p;
      }
    }
    score[t] = o[t] + (arg >= 0 ? Math.max(0, bestPrev) : 0);
    backlink[t] = arg >= 0 && bestPrev > 0 ? arg : -1;
  }
  let end = n - 1;
  for (let t = Math.max(0, n - Math.round(P)); t < n; t++) if (score[t] > score[end]) end = t;
  const frames: number[] = [];
  for (let t = end; t >= 0; t = backlink[t]) {
    frames.push(t);
    if (backlink[t] < 0) break;
  }
  frames.reverse();
  const beats = frames.map((f) => f / fps);
  let period = P / fps;
  let t0 = beats.length ? beats[0] : 0;
  if (beats.length >= 8) {
    // Régression robuste : période = médiane des intervalles proches de P, phase = médiane des résidus.
    const iv = [];
    for (let i = 1; i < beats.length; i++) {
      const d = beats[i] - beats[i - 1];
      if (Math.abs(d - period) < period * 0.25) iv.push(d);
    }
    if (iv.length >= 4) {
      iv.sort((a, b) => a - b);
      period = iv[iv.length >> 1];
    }
    // Affinage par moindres carrés sur les index de temps.
    let idx = 0;
    const pts: [number, number][] = [[0, beats[0]]];
    for (let i = 1; i < beats.length; i++) {
      idx += Math.max(1, Math.round((beats[i] - beats[i - 1]) / period));
      pts.push([idx, beats[i]]);
    }
    const m = pts.length;
    let sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (const [x, y] of pts) {
      sx += x;
      sy += y;
      sxx += x * x;
      sxy += x * y;
    }
    const den = m * sxx - sx * sx;
    if (den > 0) {
      const slope = (m * sxy - sx * sy) / den;
      if (Math.abs(slope - period) < period * 0.05) period = slope;
    }
    const res = pts.map(([x, y]) => y - x * period);
    res.sort((a, b) => a - b);
    t0 = res[res.length >> 1];
  }
  const beatOffset = ((t0 % period) + period) % period;
  return { bpm: 60 / period, beatOffset, confidence, beats };
}
