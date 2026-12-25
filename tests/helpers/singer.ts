/**
 * Synthèse de test : une « chanteuse » (source harmonique + formants, vibrato, glissandos,
 * consonnes) et un accompagnement stéréo (batterie, basse, nappes), pour mesurer la
 * transcription sur des signaux dont on connaît la partition exacte.
 */
export interface RefNote {
  start: number;
  duration: number;
  midi: number;
}

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) / 4294967296) * 2 - 1;
  };
}

const VOWELS: [number, number, number][] = [
  [800, 1200, 2500], // a
  [450, 1900, 2550], // é
  [300, 2200, 2900], // i
  [500, 900, 2400], // o
  [320, 800, 2300], // ou
];

function formantGain(f: number, F: [number, number, number]): number {
  const bw = [90, 110, 160];
  let g = 0.02;
  for (let k = 0; k < 3; k++) {
    const x = (f - F[k]) / bw[k];
    g += (k === 0 ? 1 : k === 1 ? 0.7 : 0.35) / (1 + x * x);
  }
  return g;
}

export function renderVoice(notes: RefNote[], sr: number, duration: number, opts: { vibrato?: number; seed?: number; detune?: number } = {}): Float32Array {
  const n = Math.ceil(duration * sr);
  const out = new Float32Array(n);
  const rand = rng(opts.seed ?? 7);
  const vib = opts.vibrato ?? 35;
  const sorted = [...notes].sort((a, b) => a.start - b.start);
  let phase = new Float64Array(40);
  sorted.forEach((note, idx) => {
    const prev = idx > 0 ? sorted[idx - 1] : null;
    const legato = prev && note.start - (prev.start + prev.duration) < 0.06;
    const i0 = Math.floor(note.start * sr);
    const i1 = Math.min(n, Math.floor((note.start + note.duration) * sr));
    const vowel = VOWELS[idx % VOWELS.length];
    const intonation = rand() * 8 + (opts.detune ?? 0); // cents
    const rate = 5.2 + rand() * 0.6;
    let jitter = 0;
    if (!legato) phase = new Float64Array(40);
    const consonant = rand() > -0.4; // ~70 % des syllabes commencent par une consonne
    for (let i = i0; i < i1; i++) {
      const t = (i - i0) / sr;
      const left = (i1 - i) / sr;
      jitter = 0.995 * jitter + rand() * 0.6;
      const vibDepth = vib * Math.min(1, Math.max(0, (t - 0.2) / 0.15));
      let midi = note.midi + (intonation + jitter + vibDepth * Math.sin(2 * Math.PI * rate * t)) / 100;
      if (legato && prev && t < 0.05) midi = prev.midi + (midi - prev.midi) * (t / 0.05);
      const f0 = 440 * Math.pow(2, (midi - 69) / 12);
      const att = Math.min(1, t / 0.025);
      const rel = Math.min(1, left / 0.04);
      const env = att * rel * (0.85 + 0.15 * Math.sin(2 * Math.PI * 0.7 * t));
      let s = 0;
      for (let h = 1; h < 40; h++) {
        const fh = f0 * h;
        if (fh > 7500) break;
        phase[h] += (2 * Math.PI * fh) / sr;
        if (phase[h] > 1e4) phase[h] -= 2 * Math.PI * Math.floor(phase[h] / (2 * Math.PI));
        s += (Math.sin(phase[h]) * formantGain(fh, vowel)) / Math.pow(h, 0.6);
      }
      let noise = rand() * 0.01;
      if (consonant && t < 0.03) noise += rand() * 0.25 * (1 - t / 0.03);
      out[i] += (s * 0.25 + noise) * env;
    }
  });
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]));
  if (peak > 0) for (let i = 0; i < n; i++) out[i] *= 0.5 / peak;
  return out;
}

export interface Backing {
  left: Float32Array;
  right: Float32Array;
}

/** Batterie + basse + nappes d'accords (une liste d'accords MIDI par mesure de 4 temps). */
export function renderBacking(bpm: number, chords: number[][], sr: number, duration: number, seed = 3): Backing {
  const n = Math.ceil(duration * sr);
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  const rand = rng(seed);
  const beat = 60 / bpm;
  const beats = Math.floor(duration / beat);
  const add = (buf: Float32Array, i: number, v: number) => {
    if (i >= 0 && i < n) buf[i] += v;
  };
  for (let b = 0; b < beats; b++) {
    const t = b * beat;
    const i0 = Math.floor(t * sr);
    // Grosse caisse (temps 1 et 3), caisse claire (2 et 4).
    if (b % 2 === 0) {
      let ph = 0;
      for (let k = 0; k < sr * 0.3; k++) {
        const tt = k / sr;
        ph += (2 * Math.PI * (45 + 70 * Math.exp(-tt * 30))) / sr;
        const v = Math.sin(ph) * Math.exp(-tt * 9) * 0.55;
        add(L, i0 + k, v);
        add(R, i0 + k, v);
      }
    } else {
      for (let k = 0; k < sr * 0.18; k++) {
        const tt = k / sr;
        const v = (rand() * 0.45 * Math.exp(-tt * 22) + Math.sin(2 * Math.PI * 190 * tt) * 0.2 * Math.exp(-tt * 30)) * 0.8;
        add(L, i0 + k, v);
        add(R, i0 + k, v);
      }
    }
    // Charleston en croches, légèrement à droite.
    for (const off of [0, beat / 2]) {
      const j0 = Math.floor((t + off) * sr);
      let prev = 0;
      for (let k = 0; k < sr * 0.05; k++) {
        const w = rand();
        const hp = w - prev;
        prev = w;
        const v = hp * 0.12 * Math.exp(-(k / sr) * 80);
        add(L, j0 + k, v * 0.6);
        add(R, j0 + k, v);
      }
    }
  }
  // Basse (noires) et nappes (accords tenus, élargis en stéréo).
  const bar = beat * 4;
  const bars = Math.ceil(duration / bar);
  for (let m = 0; m < bars; m++) {
    const chord = chords[m % chords.length];
    const root = chord[0];
    for (let q = 0; q < 4; q++) {
      const t = m * bar + q * beat;
      const i0 = Math.floor(t * sr);
      const f = 440 * Math.pow(2, (((root % 12) + 36) - 69) / 12);
      for (let k = 0; k < beat * sr * 0.9; k++) {
        const tt = k / sr;
        let s = 0;
        for (let h = 1; h <= 6; h++) s += Math.sin(2 * Math.PI * f * h * tt) / h;
        const v = s * 0.16 * Math.exp(-tt * 3) * Math.min(1, tt / 0.005);
        add(L, i0 + k, v);
        add(R, i0 + k, v);
      }
    }
    chord.forEach((note, ci) => {
      const t0 = m * bar;
      const i0 = Math.floor(t0 * sr);
      const midi = 48 + (((note % 12) + 12) % 12) + (ci === 0 ? 0 : 12);
      const f = 440 * Math.pow(2, (midi - 69) / 12);
      const panL = ci === 0 ? 0.9 : ci === 1 ? 0.25 : 0.7;
      const panR = ci === 0 ? 0.3 : ci === 1 ? 0.95 : 0.6;
      for (let k = 0; k < bar * sr; k++) {
        const tt = k / sr;
        const env = Math.min(1, tt / 0.2) * Math.min(1, (bar - tt) / 0.2) * 0.06;
        let sl = 0;
        let srr = 0;
        for (let h = 1; h <= 5; h++) {
          sl += Math.sin(2 * Math.PI * f * h * tt * 1.0015) / (h * h);
          srr += Math.sin(2 * Math.PI * f * h * tt * 0.9985 + h) / (h * h);
        }
        add(L, i0 + k, sl * env * panL);
        add(R, i0 + k, srr * env * panR);
      }
    });
  }
  return { left: L, right: R };
}

/** Mixe la voix au centre (avec un peu de réverbération décorrélée) sur l'accompagnement. */
export function mix(voice: Float32Array, backing: Backing, sr: number, voiceGain = 1): Backing {
  const n = voice.length;
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  const dL = Math.floor(0.029 * sr);
  const dR = Math.floor(0.041 * sr);
  for (let i = 0; i < n; i++) {
    const v = voice[i] * voiceGain;
    const revL = i >= dL ? voice[i - dL] * 0.12 * voiceGain : 0;
    const revR = i >= dR ? voice[i - dR] * 0.12 * voiceGain : 0;
    L[i] = (backing.left[i] ?? 0) + v + revL;
    R[i] = (backing.right[i] ?? 0) + v + revR;
  }
  return { left: L, right: R };
}

export function rms(x: Float32Array): number {
  let s = 0;
  for (let i = 0; i < x.length; i++) s += x[i] * x[i];
  return Math.sqrt(s / Math.max(1, x.length));
}

export interface NoteScore {
  precision: number;
  recall: number;
  f1: number;
  /** Écart moyen absolu des débuts (s) sur les notes appariées. */
  onsetError: number;
}

/** F-mesure au niveau des notes (début à ±tol s, même classe de hauteur, octave libre). */
export function noteScore(ref: RefNote[], est: { start: number; end: number; midi: number }[], tol = 0.1): NoteScore {
  const used = new Set<number>();
  let matched = 0;
  let err = 0;
  for (const r of ref) {
    let best = -1;
    let bestD = Infinity;
    est.forEach((e, i) => {
      if (used.has(i)) return;
      const d = Math.abs(e.start - r.start);
      const pc = (((e.midi - r.midi) % 12) + 12) % 12;
      if (d <= tol && pc === 0 && d < bestD) {
        best = i;
        bestD = d;
      }
    });
    if (best >= 0) {
      used.add(best);
      matched++;
      err += bestD;
    }
  }
  const precision = est.length ? matched / est.length : 0;
  const recall = ref.length ? matched / ref.length : 0;
  return { precision, recall, f1: precision + recall ? (2 * precision * recall) / (precision + recall) : 0, onsetError: matched ? err / matched : 0 };
}

/**
 * « Rappeur » de synthèse : syllabes courtes et enchaînées, hauteur de voix parlée qui glisse
 * (intonation descendante), consonnes sourdes (bruit) en tête de la plupart des syllabes.
 * `start` = début de la syllabe (consonne comprise), `midi` = hauteur moyenne indicative.
 */
export function renderRap(syllables: RefNote[], sr: number, duration: number, seed = 5): Float32Array {
  const n = Math.ceil(duration * sr);
  const out = new Float32Array(n);
  const rand = rng(seed);
  const phase = new Float64Array(40);
  syllables.forEach((syl, idx) => {
    const unvoiced = rand() > -0.2; // ~60 % de consonnes sourdes (t, k, s, ch…)
    const cons = unvoiced ? 0.035 + (rand() + 1) * 0.012 : 0;
    const i0 = Math.floor(syl.start * sr);
    const iv = Math.floor((syl.start + cons) * sr);
    const i1 = Math.min(n, Math.floor((syl.start + syl.duration) * sr));
    const vowel = VOWELS[(idx * 3 + 1) % VOWELS.length];
    const glide = 1 + (rand() + 1) * 0.8; // demi-tons perdus pendant la syllabe
    for (let i = i0; i < iv && i < n; i++) out[i] += rand() * 0.12 * Math.sin((Math.PI * (i - i0)) / Math.max(1, iv - i0));
    const len = Math.max(1, i1 - iv);
    for (let i = iv; i < i1; i++) {
      const x = (i - iv) / len;
      const t = (i - iv) / sr;
      const midi = syl.midi + glide * (0.5 - x) + 0.3 * Math.sin(2 * Math.PI * 3 * t);
      const f0 = 440 * Math.pow(2, (midi - 69) / 12);
      // Voyelle : attaque rapide, décroissance, creux en fin de syllabe.
      const env = Math.min(1, t / 0.012) * Math.pow(Math.sin(Math.PI * Math.min(1, x * 0.85 + 0.15)), 0.6) * (1 - 0.5 * x);
      let s = 0;
      for (let h = 1; h < 40; h++) {
        const fh = f0 * h;
        if (fh > 7000) break;
        phase[h] += (2 * Math.PI * fh) / sr;
        if (phase[h] > 1e4) phase[h] -= 2 * Math.PI * Math.floor(phase[h] / (2 * Math.PI));
        s += (Math.sin(phase[h]) * formantGain(fh, vowel)) / Math.pow(h, 0.7);
      }
      out[i] += s * 0.25 * env + rand() * 0.004;
    }
  });
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]));
  if (peak > 0) for (let i = 0; i < n; i++) out[i] *= 0.5 / peak;
  return out;
}

/** Couplet de rap : phrases de 8 à 12 syllabes enchaînées, séparées par de courtes respirations. */
export function rapVerse(seed = 11, phrases = 6, start = 1): RefNote[] {
  const rand = rng(seed);
  const out: RefNote[] = [];
  let t = start;
  for (let p = 0; p < phrases; p++) {
    const count = 8 + Math.floor((rand() + 1) * 2.5);
    const center = 50 + Math.round(rand() * 2);
    for (let k = 0; k < count; k++) {
      const duration = 0.14 + (rand() + 1) * 0.07;
      out.push({ start: t, duration, midi: center + Math.round(rand() * 1.5) });
      t += duration + Math.max(0, rand() * 0.03);
    }
    t += 0.45 + (rand() + 1) * 0.2;
  }
  return out;
}

/** F-mesure sur les seuls débuts de syllabes (±tol s, hauteur ignorée). */
export function onsetScore(ref: { start: number }[], est: { start: number }[], tol = 0.08): NoteScore {
  const used = new Set<number>();
  let matched = 0;
  let err = 0;
  for (const r of ref) {
    let best = -1;
    let bestD = Infinity;
    est.forEach((e, i) => {
      const d = Math.abs(e.start - r.start);
      if (!used.has(i) && d <= tol && d < bestD) {
        best = i;
        bestD = d;
      }
    });
    if (best >= 0) {
      used.add(best);
      matched++;
      err += bestD;
    }
  }
  const precision = est.length ? matched / est.length : 0;
  const recall = ref.length ? matched / ref.length : 0;
  return { precision, recall, f1: precision + recall ? (2 * precision * recall) / (precision + recall) : 0, onsetError: matched ? err / matched : 0 };
}
