import type { PitchTrack } from "../transcribe/melody";
import { cleanupNotes, segmentNotes, type DraftNote } from "../transcribe/notes";

/** Un relevé du micro pendant la dictée : instant de la chanson, hauteur (null = silence), niveau. */
export interface DictationSample {
  t: number;
  midi: number | null;
  db: number;
}

const FPS = 100;
/** Au-delà de cet écart sans relevé, on considère que la voix s'est tue (s), au minimum. */
const HOLD = 0.06;

/**
 * « Dictée vocale » : le joueur chante par-dessus le morceau et le studio écrit
 * les notes. Les relevés du micro (YIN, ~60 par seconde) sont rééchantillonnés à
 * 100 trames/s puis découpés avec le même algorithme que l'analyse automatique
 * (paliers de demi-tons, vibrato ignoré, attaques de syllabes).
 */
export function dictationToNotes(samples: DictationSample[]): DraftNote[] {
  const s = samples.filter((x) => Number.isFinite(x.t)).sort((a, b) => a.t - b.t);
  if (s.length < 4) return [];
  const t0 = s[0].t;
  // Machine lente : relevés plus espacés, on tient chaque hauteur un peu plus longtemps.
  const gaps = s.slice(1).map((x, i) => x.t - s[i].t).sort((a, b) => a - b);
  const hold = Math.min(0.2, Math.max(HOLD, 1.6 * (gaps[gaps.length >> 1] ?? 0)));
  const frames = Math.max(1, Math.ceil((s[s.length - 1].t - t0) * FPS) + 1);
  const midi = new Float32Array(frames);
  const strength = new Float32Array(frames);
  const voicingScore = new Float32Array(frames);
  const voiced = new Uint8Array(frames);
  let k = 0;
  let last = 60;
  for (let f = 0; f < frames; f++) {
    const time = t0 + f / FPS;
    while (k < s.length - 1 && s[k + 1].t <= time) k++;
    const x = s[k];
    if (x.midi !== null && time - x.t <= hold) {
      midi[f] = x.midi;
      last = x.midi;
      voiced[f] = 1;
      strength[f] = Math.max(0.05, Math.min(1, (x.db + 60) / 50));
      voicingScore[f] = 1;
    } else {
      midi[f] = last;
      voicingScore[f] = -1;
    }
  }
  const track: PitchTrack = { frames, fps: FPS, midi, strength, voicingScore, voiced };
  const notes = segmentNotes(track, 0).map((n) => ({ ...n, start: n.start + t0, end: n.end + t0 }));
  return cleanupNotes(notes, 0.08);
}
