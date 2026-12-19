/**
 * Outils de hauteur musicale : conversions fréquence <-> MIDI, noms de notes,
 * et comparaison tolérante aux octaves (modulo 12) en cents.
 */

export const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"] as const;
export const NOTE_NAMES_FR = ["Do", "Do#", "Ré", "Ré#", "Mi", "Fa", "Fa#", "Sol", "Sol#", "La", "La#", "Si"] as const;

/** Fréquence (Hz) -> numéro MIDI fractionnaire (A4 = 440 Hz = 69). */
export function freqToMidi(freq: number): number {
  return 69 + 12 * Math.log2(freq / 440);
}

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/** Classe de hauteur 0..11 (0 = Do), accepte un MIDI fractionnaire. */
export function pitchClass(midi: number): number {
  return ((Math.round(midi) % 12) + 12) % 12;
}

export function noteName(midi: number, withOctave = false): string {
  const pc = pitchClass(midi);
  const name = NOTE_NAMES[pc];
  return withOctave ? `${name}${Math.floor(Math.round(midi) / 12) - 1}` : name;
}

/**
 * Écart signé minimal, en cents, entre la note chantée et la note cible,
 * calculé sur le cercle des 12 demi-tons : le résultat est dans [-600, 600[.
 * Exemple : cible C4 (60), chanté C3 (48) ou C5 (72) -> 0 cent.
 * Positif = le joueur chante trop haut, négatif = trop bas.
 */
export function pitchClassDiffCents(sungMidi: number, targetMidi: number): number {
  const diff = (sungMidi - targetMidi) * 100;
  const wrapped = ((((diff + 600) % 1200) + 1200) % 1200) - 600;
  return wrapped;
}

export type Grade = "perfect" | "good" | "ok" | "miss";

/** Seuils de justesse (cents, valeur absolue). */
export const GRADE_THRESHOLDS = { perfect: 25, good: 50, ok: 85 } as const;

/** Part des points accordée selon la note obtenue. */
export const GRADE_POINTS: Record<Grade, number> = { perfect: 1, good: 0.7, ok: 0.3, miss: 0 };

export function gradeFromCents(cents: number): Grade {
  const a = Math.abs(cents);
  if (a <= GRADE_THRESHOLDS.perfect) return "perfect";
  if (a <= GRADE_THRESHOLDS.good) return "good";
  if (a <= GRADE_THRESHOLDS.ok) return "ok";
  return "miss";
}

/** Niveau RMS -> dBFS (borné à -100 dB pour le silence numérique). */
export function rmsToDb(rms: number): number {
  return rms > 1e-5 ? 20 * Math.log10(rms) : -100;
}
