import type { PitchTrack } from "./melody";

/** Note brute issue de l'analyse, avant paroles. */
export interface DraftNote {
  start: number;
  end: number;
  midi: number;
  /** Hauteur mesurée (MIDI fractionnaire, accordage corrigé). */
  pitch: number;
  /** Confiance 0..1 : stabilité de la hauteur et netteté de la voix. */
  conf: number;
  /** Séparée de la précédente par une attaque de syllabe (pas par un silence). */
  split?: boolean;
}

/** Écart d'accordage global (demi-tons, -0,5..0,5) : moyenne circulaire des parties fractionnaires. */
export function estimateTuning(track: PitchTrack): number {
  let sx = 0;
  let sy = 0;
  for (let t = 0; t < track.frames; t++) {
    if (!track.voiced[t]) continue;
    const frac = track.midi[t] - Math.round(track.midi[t]);
    const w = Math.sqrt(track.strength[t]);
    sx += w * Math.cos(2 * Math.PI * frac);
    sy += w * Math.sin(2 * Math.PI * frac);
  }
  if (sx === 0 && sy === 0) return 0;
  return Math.atan2(sy, sx) / (2 * Math.PI);
}

const MIN_FRAMES = 5; // 58 ms
/** Creux d'énergie (nouvelle syllabe) : au moins DIP_SIDE trames (58 ms) de part et d'autre. */
const DIP_SIDE = 5;
const DIP_DEPTH = 0.65;
const CHANGE_COST = 1.0;

function medianOf(a: Float32Array, i0: number, i1: number): number {
  const s = Array.from(a.subarray(i0, i1)).sort((x, y) => x - y);
  return s.length ? s[s.length >> 1] : NaN;
}

/**
 * Découpe la ligne mélodique en notes :
 * 1) zones voisées, 2) hauteur lissée et repliée à l'octave locale (erreurs d'octave),
 * 3) programmation dynamique en paliers de demi-tons (le vibrato ne crée pas de notes),
 * 4) fusion des fragments trop courts, 5) découpe aux creux d'énergie (nouvelles syllabes).
 */
export function segmentNotes(track: PitchTrack, tuning: number): DraftNote[] {
  const { frames: T, fps, voiced, strength } = track;
  const p = new Float32Array(T);
  for (let t = 0; t < T; t++) p[t] = track.midi[t] - tuning;
  const notes: DraftNote[] = [];
  let t = 0;
  while (t < T) {
    if (!voiced[t]) {
      t++;
      continue;
    }
    let e = t;
    while (e < T && voiced[e]) e++;
    if (e - t >= 4) notes.push(...segmentRegion(p, strength, t, e, fps));
    t = e;
  }
  return notes;
}

function segmentRegion(p: Float32Array, strength: Float32Array, a: number, b: number, fps: number): DraftNote[] {
  const n = b - a;
  // Médiane glissante (5 trames) puis repli d'octave par rapport au contexte (±300 ms).
  const ps = new Float32Array(n);
  for (let i = 0; i < n; i++) ps[i] = medianOf(p, Math.max(a, a + i - 2), Math.min(b, a + i + 3));
  const folded = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const ctx = medianOf(ps, Math.max(0, i - 26), Math.min(n, i + 27));
    let v = ps[i];
    while (v - ctx > 8.5) v -= 12;
    while (ctx - v > 8.5) v += 12;
    folded[i] = v;
  }
  let mn = Infinity;
  let mx = -Infinity;
  for (let i = 0; i < n; i++) {
    mn = Math.min(mn, folded[i]);
    mx = Math.max(mx, folded[i]);
  }
  const lo = Math.floor(mn) - 1;
  const S = Math.ceil(mx) + 1 - lo + 1;
  const back = new Int16Array(n * S);
  let V = new Float64Array(S);
  let W = new Float64Array(S);
  const cost = (i: number, s: number) => Math.min(4, (folded[i] - (lo + s)) ** 2);
  for (let s = 0; s < S; s++) V[s] = cost(0, s);
  for (let i = 1; i < n; i++) {
    let best = Infinity;
    let arg = 0;
    for (let s = 0; s < S; s++)
      if (V[s] < best) {
        best = V[s];
        arg = s;
      }
    for (let s = 0; s < S; s++) {
      const stay = V[s];
      const sw = best + CHANGE_COST;
      if (sw < stay) {
        W[s] = sw + cost(i, s);
        back[i * S + s] = arg;
      } else {
        W[s] = stay + cost(i, s);
        back[i * S + s] = s;
      }
    }
    const tmp = V;
    V = W;
    W = tmp;
  }
  const state = new Int16Array(n);
  let cur = 0;
  for (let s = 1; s < S; s++) if (V[s] < V[cur]) cur = s;
  for (let i = n - 1; i >= 0; i--) {
    state[i] = cur;
    cur = back[i * S + cur];
  }
  // Segments de même palier.
  type Seg = { i0: number; i1: number; m: number; split: boolean };
  let segs: Seg[] = [];
  for (let i = 0; i < n; ) {
    let j = i;
    while (j < n && state[j] === state[i]) j++;
    segs.push({ i0: i, i1: j, m: lo + state[i], split: i > 0 });
    i = j;
  }
  // Fusion des fragments trop courts dans le voisin le plus proche en hauteur.
  for (let guard = 0; guard < 1000 && segs.length > 1; guard++) {
    let k = -1;
    for (let i = 0; i < segs.length; i++)
      if (segs[i].i1 - segs[i].i0 < MIN_FRAMES && (k < 0 || segs[i].i1 - segs[i].i0 < segs[k].i1 - segs[k].i0)) k = i;
    if (k < 0) break;
    const s = segs[k];
    const mean = medianOf(folded, s.i0, s.i1);
    const L = k > 0 ? segs[k - 1] : null;
    const R = k < segs.length - 1 ? segs[k + 1] : null;
    const target = !R || (L && Math.abs(L.m - mean) <= Math.abs(R.m - mean)) ? L! : R;
    target.i0 = Math.min(target.i0, s.i0);
    target.i1 = Math.max(target.i1, s.i1);
    segs.splice(k, 1);
  }
  // Fusion des paliers voisins identiques (après absorption).
  const merged: Seg[] = [];
  for (const s of segs) {
    const last = merged[merged.length - 1];
    if (last && last.m === s.m && last.i1 === s.i0) last.i1 = s.i1;
    else merged.push({ ...s });
  }
  segs = merged;
  // Creux d'énergie à l'intérieur d'une note longue = nouvelle syllabe sur la même hauteur.
  const out: Seg[] = [];
  const sm = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let acc = 0;
    let c = 0;
    for (let k = -1; k <= 1; k++) {
      const j = i + k;
      if (j >= 0 && j < n) {
        acc += strength[a + j];
        c++;
      }
    }
    sm[i] = acc / c;
  }
  for (const s of segs) {
    let start = s.i0;
    let first = true;
    if (s.i1 - s.i0 >= 2 * DIP_SIDE + 1) {
      for (let i = s.i0 + DIP_SIDE; i < s.i1 - DIP_SIDE; i++) {
        if (!(sm[i] <= sm[i - 1] && sm[i] <= sm[i + 1])) continue;
        let lm = 0;
        let rm = 0;
        for (let k = Math.max(s.i0, i - 9); k <= i; k++) lm = Math.max(lm, sm[k]);
        for (let k = i; k <= Math.min(s.i1 - 1, i + 9); k++) rm = Math.max(rm, sm[k]);
        if (sm[i] < DIP_DEPTH * Math.min(lm, rm) && i - start >= DIP_SIDE) {
          out.push({ i0: start, i1: i, m: s.m, split: first ? s.split : true });
          start = i;
          first = false;
        }
      }
    }
    out.push({ i0: start, i1: s.i1, m: s.m, split: first ? s.split : true });
  }
  // Fragments faibles en bord de zone : attaque parasite (fusionnée dans la note suivante)
  // ou queue de note polluée par un instrument (supprimée).
  if (out.length > 1) {
    const meanStrength = (s: Seg) => {
      let acc = 0;
      for (let i = s.i0; i < s.i1; i++) acc += sm[i];
      return acc / Math.max(1, s.i1 - s.i0);
    };
    const peak = Math.max(...out.map(meanStrength));
    const last = out[out.length - 1];
    if (last.i1 - last.i0 < 12 && meanStrength(last) < 0.3 * peak) out.pop();
    const first = out[0];
    if (out.length > 1 && first.i1 - first.i0 < 12 && meanStrength(first) < 0.3 * peak && first.m !== out[1].m) {
      out[1].i0 = first.i0;
      out[1].split = first.split;
      out.shift();
    }
  }
  return out.map((s) => {
    const len = s.i1 - s.i0;
    // Hauteur : médiane de la partie centrale (on ignore attaques et glissandos).
    const c0 = s.i0 + Math.floor(len * 0.15);
    const c1 = Math.max(c0 + 1, s.i1 - Math.floor(len * 0.15));
    const pitch = medianOf(folded, c0, c1);
    let dev = 0;
    for (let i = c0; i < c1; i++) dev += Math.abs(folded[i] - s.m);
    dev /= c1 - c0;
    const stability = 1 - Math.min(1, dev / 0.45);
    const conf = Math.max(0, Math.min(1, (0.3 + 0.7 * stability) * (len < 9 ? 0.8 : 1)));
    return {
      start: (a + s.i0) / fps,
      end: (a + s.i1) / fps,
      midi: s.m,
      pitch,
      conf,
      ...(s.split ? { split: true } : {}),
    };
  });
}

/** Corrige les notes isolées à une octave de leurs voisines (erreur typique des détecteurs). */
export function fixOctaves(notes: DraftNote[]): void {
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < notes.length; i++) {
      const ctx: number[] = [];
      for (let k = Math.max(0, i - 6); k <= Math.min(notes.length - 1, i + 6); k++) if (k !== i) ctx.push(notes[k].midi);
      if (ctx.length < 3) continue;
      ctx.sort((x, y) => x - y);
      const med = ctx[ctx.length >> 1];
      const n = notes[i];
      while (n.midi - med > 9) {
        n.midi -= 12;
        n.pitch -= 12;
      }
      while (med - n.midi > 9) {
        n.midi += 12;
        n.pitch += 12;
      }
    }
  }
}

const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
const NAMES = ["Do", "Do#", "Ré", "Mib", "Mi", "Fa", "Fa#", "Sol", "Lab", "La", "Sib", "Si"];

export interface KeyEstimate {
  tonic: number;
  mode: "major" | "minor";
  name: string;
  /** Classes de hauteur de la gamme. */
  scale: number[];
}

/** Tonalité la plus probable (profils de Krumhansl) d'après la durée chantée de chaque note. */
export function estimateKey(notes: DraftNote[]): KeyEstimate {
  const hist = new Array(12).fill(0);
  for (const n of notes) hist[((n.midi % 12) + 12) % 12] += n.end - n.start;
  let best = { r: -Infinity, tonic: 0, mode: "major" as "major" | "minor" };
  const corr = (prof: number[], tonic: number) => {
    const mx = hist.reduce((a, b) => a + b, 0) / 12;
    const mp = prof.reduce((a, b) => a + b, 0) / 12;
    let num = 0, dx = 0, dy = 0;
    for (let i = 0; i < 12; i++) {
      const x = hist[(i + tonic) % 12] - mx;
      const y = prof[i] - mp;
      num += x * y;
      dx += x * x;
      dy += y * y;
    }
    return num / Math.sqrt(dx * dy || 1);
  };
  for (let tonic = 0; tonic < 12; tonic++) {
    const rM = corr(MAJOR, tonic);
    if (rM > best.r) best = { r: rM, tonic, mode: "major" };
    const rm = corr(MINOR, tonic);
    if (rm > best.r) best = { r: rm, tonic, mode: "minor" };
  }
  const steps = best.mode === "major" ? [0, 2, 4, 5, 7, 9, 11] : [0, 2, 3, 5, 7, 8, 10];
  return {
    tonic: best.tonic,
    mode: best.mode,
    name: `${NAMES[best.tonic]} ${best.mode === "major" ? "majeur" : "mineur"}`,
    scale: steps.map((s) => (s + best.tonic) % 12),
  };
}

/** Une note mesurée entre deux demi-tons est rangée sur celui qui appartient à la gamme. */
export function snapToScale(notes: DraftNote[], key: KeyEstimate): void {
  for (const n of notes) {
    const frac = n.pitch - Math.floor(n.pitch);
    if (frac < 0.3 || frac > 0.7) continue;
    const down = Math.floor(n.pitch);
    const up = down + 1;
    const inDown = key.scale.includes(((down % 12) + 12) % 12);
    const inUp = key.scale.includes(((up % 12) + 12) % 12);
    if (inDown && !inUp) n.midi = down;
    else if (inUp && !inDown) n.midi = up;
  }
}

/** Supprime les fragments trop courts et recolle les notes identiques à peine séparées. */
export function cleanupNotes(notes: DraftNote[], minDur = 0.06): DraftNote[] {
  const out: DraftNote[] = [];
  for (const n of notes) {
    if (n.end - n.start < minDur) continue;
    const last = out[out.length - 1];
    if (last && !n.split && last.midi === n.midi && n.start - last.end < 0.03) {
      last.end = n.end;
      last.conf = Math.min(last.conf, n.conf);
      continue;
    }
    out.push({ ...n });
  }
  return out;
}

/**
 * Aimante les débuts et fins sur la grille du tempo (double-croches) quand l'écart est faible :
 * la partition devient lisible sans trahir un chant volontairement décalé.
 */
export function quantizeNotes(notes: DraftNote[], bpm: number, beatOffset: number, divisions = 4): void {
  const step = 60 / bpm / divisions;
  const snap = (x: number) => {
    const q = beatOffset + Math.round((x - beatOffset) / step) * step;
    return Math.abs(q - x) <= step * 0.4 ? q : x;
  };
  for (const n of notes) {
    const s = snap(n.start);
    let e = snap(n.end);
    if (e - s < step * 0.5) e = s + Math.max(step * 0.5, n.end - n.start);
    n.start = s;
    n.end = e;
  }
  for (let i = 0; i + 1 < notes.length; i++) {
    if (notes[i].end > notes[i + 1].start) notes[i].end = Math.max(notes[i].start + 0.03, notes[i + 1].start);
  }
}
