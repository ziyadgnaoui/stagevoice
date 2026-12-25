import { isSingable, type SongNote } from "../data/types";

/**
 * Enregistrement de la prestation (une mesure par image) et « profil vocal » de fin de partie :
 * justesse, stabilité, rythme, souffle, endurance, expressivité (vibrato), tessiture et conseils.
 */
export interface PerfFrame {
  /** Temps de la partition auquel correspond la voix (latence déduite). */
  t: number;
  /** Hauteur chantée brute (MIDI fractionnaire, octave réelle) ou NaN. */
  sung: number;
  /** Note visée (MIDI) ou NaN hors note. */
  target: number;
}

export class PerformanceRecorder {
  readonly frames: PerfFrame[] = [];
  push(t: number, sung: number | null, target: number | null): void {
    const last = this.frames[this.frames.length - 1];
    if (last && t - last.t < 0.012) return;
    this.frames.push({ t, sung: sung ?? NaN, target: target ?? NaN });
  }
}

export interface VocalProfile {
  /** Scores 0..100 par axe. */
  axes: { key: string; label: string; value: number }[];
  /** Tessiture chantée (MIDI, 5e et 95e centiles) ou null. */
  range: [number, number] | null;
  voiceType: string | null;
  /** Écart moyen signé (cents) : < 0 = trop bas. */
  biasCents: number;
  /** Décalage moyen des attaques (ms) : > 0 = en retard. */
  timingMs: number;
  vibratoRate: number | null;
  tips: string[];
  strength: string;
}

const clamp = (x: number, a = 0, b = 100) => Math.max(a, Math.min(b, x));
const pcDiff = (sung: number, target: number) => {
  const d = (sung - target) * 100;
  return ((((d + 600) % 1200) + 1200) % 1200) - 600;
};

function percentile(sorted: number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * p)))];
}

const VOICE_TYPES: [number, string][] = [
  [50, "Basse"],
  [55, "Baryton"],
  [60, "Ténor"],
  [64, "Alto"],
  [68, "Mezzo-soprano"],
  [200, "Soprano"],
];

export function computeProfile(notes: SongNote[], frames: PerfFrame[], breaths: number): VocalProfile {
  const singable = notes.filter(isSingable).filter((n) => n.type !== "freestyle");
  // Justesse et biais : images où l'on vise une note et où une voix est détectée.
  const diffs: number[] = [];
  for (const f of frames) if (Number.isFinite(f.sung) && Number.isFinite(f.target)) diffs.push(pcDiff(f.sung, f.target));
  const inTune = diffs.filter((d) => Math.abs(d) <= 50).length;
  const accuracy = diffs.length ? (inTune / diffs.length) * 100 : 0;
  const near = diffs.filter((d) => Math.abs(d) <= 100);
  const biasCents = near.length ? near.reduce((a, b) => a + b, 0) / near.length : 0;

  // Stabilité, vibrato, attaques : note par note.
  let fi = 0;
  const stds: number[] = [];
  const onsets: number[] = [];
  let sustained = 0;
  let vibratoNotes = 0;
  const rates: number[] = [];
  const thirds = [
    [0, 0],
    [0, 0],
    [0, 0],
  ];
  const songStart = singable.length ? singable[0].start : 0;
  const songEnd = singable.length ? singable[singable.length - 1].start + singable[singable.length - 1].duration : 1;
  for (const n of singable) {
    const end = n.start + n.duration;
    while (fi < frames.length && frames[fi].t < n.start - 0.15) fi++;
    const seg: PerfFrame[] = [];
    for (let k = fi; k < frames.length && frames[k].t < end; k++) seg.push(frames[k]);
    const cents = seg.filter((f) => f.t >= n.start && Number.isFinite(f.sung)).map((f) => ({ t: f.t, c: pcDiff(f.sung, n.midi) }));
    const first = seg.find((f) => Number.isFinite(f.sung) && Math.abs(pcDiff(f.sung, n.midi)) <= 100);
    if (first && n.duration >= 0.2) onsets.push(first.t - n.start);
    const third = Math.min(2, Math.floor(((n.start - songStart) / Math.max(1e-3, songEnd - songStart)) * 3));
    for (const x of cents) {
      thirds[third][1]++;
      if (Math.abs(x.c) <= 50) thirds[third][0]++;
    }
    if (n.duration >= 0.6 && cents.length >= 20) {
      sustained++;
      const core = cents.filter((x) => x.t > n.start + 0.12 && x.t < end - 0.08 && Math.abs(x.c) < 250);
      if (core.length >= 15) {
        const mean = core.reduce((a, b) => a + b.c, 0) / core.length;
        // Écart lent (justesse qui dérive) séparé de l'oscillation rapide (vibrato).
        const smooth = core.map((_, i) => {
          let acc = 0;
          let c = 0;
          for (let k = Math.max(0, i - 9); k <= Math.min(core.length - 1, i + 9); k++) {
            acc += core[k].c;
            c++;
          }
          return acc / c;
        });
        const drift = Math.sqrt(smooth.reduce((a, b) => a + (b - mean) ** 2, 0) / smooth.length);
        stds.push(drift);
        const fast = core.map((x, i) => x.c - smooth[i]);
        const amp = Math.sqrt(fast.reduce((a, b) => a + b * b, 0) / fast.length);
        let crossings = 0;
        for (let i = 1; i < fast.length; i++) if (Math.sign(fast[i]) !== Math.sign(fast[i - 1])) crossings++;
        const dur = core[core.length - 1].t - core[0].t;
        const rate = dur > 0 ? crossings / 2 / dur : 0;
        if (amp >= 12 && rate >= 3.5 && rate <= 8.5) {
          vibratoNotes++;
          rates.push(rate);
        }
      }
    }
  }
  const stability = stds.length ? clamp(100 - (stds.reduce((a, b) => a + b, 0) / stds.length - 8) * 2.2) : accuracy;
  const sortedOn = [...onsets].sort((a, b) => a - b);
  const timingMs = sortedOn.length ? percentile(sortedOn, 0.5) * 1000 : 0;
  const onTime = onsets.filter((o) => Math.abs(o) <= 0.1).length;
  const rhythm = onsets.length ? (onTime / onsets.length) * 100 : 0;
  const acc3 = thirds.map(([a, b]) => (b ? a / b : NaN));
  const endurance = Number.isFinite(acc3[0]) && Number.isFinite(acc3[2]) ? clamp(85 + (acc3[2] - acc3[0]) * 150) : 70;
  const rests = Math.max(1, countRests(singable));
  const breath = clamp((breaths / rests) * 100);
  const expressivity = sustained ? clamp((vibratoNotes / sustained) * 140) : 0;

  const sung = frames.filter((f) => Number.isFinite(f.sung)).map((f) => f.sung).sort((a, b) => a - b);
  const range: [number, number] | null = sung.length > 30 ? [Math.round(percentile(sung, 0.05)), Math.round(percentile(sung, 0.95))] : null;
  const med = sung.length > 30 ? percentile(sung, 0.5) : NaN;
  const voiceType = Number.isFinite(med) ? VOICE_TYPES.find(([lim]) => med < lim)![1] : null;

  const axes = [
    { key: "accuracy", label: "Justesse", value: Math.round(accuracy) },
    { key: "stability", label: "Stabilité", value: Math.round(stability) },
    { key: "rhythm", label: "Rythme", value: Math.round(rhythm) },
    { key: "breath", label: "Souffle", value: Math.round(breath) },
    { key: "endurance", label: "Endurance", value: Math.round(endurance) },
    { key: "expressivity", label: "Expressivité", value: Math.round(expressivity) },
  ];
  const tips: string[] = [];
  if (!diffs.length) tips.push("Aucune voix détectée : vérifie le micro dans « Calibrer le micro » (gain et seuil de bruit).");
  if (biasCents < -12) tips.push(`Tu chantes en moyenne ${Math.round(-biasCents)} cents trop bas : soutiens le souffle avec le ventre et vise le haut de la note.`);
  else if (biasCents > 12) tips.push(`Tu chantes en moyenne ${Math.round(biasCents)} cents trop haut : relâche la mâchoire et la nuque, ne force pas.`);
  if (onsets.length >= 5 && timingMs > 70) tips.push(`Tes attaques arrivent ~${Math.round(timingMs)} ms en retard : prépare ta respiration un temps avant. Si tu as l'impression d'être pile à l'heure, augmente la compensation de latence.`);
  else if (onsets.length >= 5 && timingMs < -60) tips.push(`Tu pars ~${Math.round(-timingMs)} ms trop tôt : écoute la voix guide et laisse la note arriver.`);
  const weakest = [...axes].filter((a) => a.key !== "expressivity").sort((a, b) => a.value - b.value)[0];
  if (weakest && weakest.value < 70) {
    const advice: Record<string, string> = {
      accuracy: "Justesse à travailler : baisse la musique, monte la voix guide et chante d'abord les notes longues.",
      stability: "Ta voix bouge sur les notes tenues : garde un flux d'air régulier et respire bas (ventre), pas haut (épaules).",
      rhythm: "Rythme à travailler : regarde la piste de notes et attaque chaque syllabe quand elle touche la ligne blanche.",
      breath: "Profite des silences pour respirer sans bruit : chaque respiration propre rapporte un bonus.",
      endurance: "Ta justesse baisse en fin de chanson : économise ton souffle sur les couplets et bois un peu d'eau.",
    };
    if (advice[weakest.key]) tips.push(advice[weakest.key]);
  }
  if (sustained >= 3 && vibratoNotes === 0 && accuracy > 60) tips.push("Pour plus d'expression, essaie un léger vibrato en fin de note tenue (une ondulation douce, environ 5 par seconde).");
  const best = [...axes].sort((a, b) => b.value - a.value)[0];
  return {
    axes,
    range,
    voiceType,
    biasCents: Math.round(biasCents),
    timingMs: Math.round(timingMs),
    vibratoRate: rates.length ? Math.round((rates.reduce((a, b) => a + b, 0) / rates.length) * 10) / 10 : null,
    tips: tips.slice(0, 3),
    strength: best && best.value > 0 ? best.label : "",
  };
}

function countRests(notes: SongNote[]): number {
  let n = 0;
  for (let i = 1; i < notes.length; i++) if (notes[i].start - (notes[i - 1].start + notes[i - 1].duration) >= 0.25) n++;
  return n;
}
