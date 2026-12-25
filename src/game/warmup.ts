import { noteName } from "../audio/pitchMath";
import type { Song, SongNote } from "../data/types";

/**
 * Échauffement vocal d'une minute, généré et calé sur la tessiture mesurée lors de la dernière
 * chanson : tenues (do-mi-sol sur « A »), gamme de cinq notes (do ré mi fa sol…), arpège sur
 * vocalises (ma me mi mo mu), chaque exercice remontant d'un demi-ton.
 */

export const WARMUP_ID = "warmup-vocal";
const RANGE_KEY = "stagevoice.range";
const BPM = 92;

/** Tessiture (MIDI bas, haut) mémorisée au dernier profil vocal, ou null. */
export function loadRange(): [number, number] | null {
  try {
    const v = JSON.parse(localStorage.getItem(RANGE_KEY) ?? "null") as unknown;
    if (Array.isArray(v) && v.length === 2 && v.every((x) => typeof x === "number" && x >= 24 && x <= 96) && v[0] < v[1]) return [v[0], v[1]];
  } catch {
    /* stockage illisible ou indisponible */
  }
  return null;
}

export function saveRange(range: [number, number]): void {
  try {
    localStorage.setItem(RANGE_KEY, JSON.stringify(range));
  } catch {
    /* stockage plein ou interdit : on garde la tessiture par défaut */
  }
}

/** Note de départ : quatre demi-tons sous le centre de la tessiture (La3 par défaut). */
export function warmupRoot(range: [number, number] | null): number {
  if (!range) return 57;
  return Math.round(Math.min(67, Math.max(45, (range[0] + range[1]) / 2 - 4)));
}

interface Exercise {
  /** [degré en demi-tons depuis la tonique, durée en temps, syllabe] */
  notes: [number, number, string][];
  golden?: number;
}

const SUSTAIN: Exercise = { notes: [[0, 2, "A"], [4, 2, "A"], [7, 2, "A"], [4, 2, "A"]] };
const SCALE: Exercise = {
  notes: [[0, 1, "Do"], [2, 1, "ré"], [4, 1, "mi"], [5, 1, "fa"], [7, 1, "sol"], [5, 1, "fa"], [4, 1, "mi"], [2, 1, "ré"], [0, 2, "do"]],
};
const ARPEGGIO: Exercise = { notes: [[0, 1, "Ma"], [4, 1, "me"], [7, 1, "mi"], [12, 2, "mo"], [7, 1, "mu"], [4, 1, "mo"], [0, 2, "ma"]], golden: 3 };

/** Chaque bloc dure 12 temps (3 mesures) : l'exercice puis une respiration. */
const PLAN: [Exercise, number][] = [
  [SUSTAIN, 0],
  [SUSTAIN, 2],
  [SCALE, 0],
  [SCALE, 1],
  [SCALE, 2],
  [ARPEGGIO, 0],
  [ARPEGGIO, 2],
];
const BLOCK = 12;
const INTRO = 4;

export function buildWarmup(range: [number, number] | null): Song {
  const root = warmupRoot(range);
  const beat = 60 / BPM;
  const notes: SongNote[] = [];
  const chords: number[][] = [];
  const chordOf = (r: number) => {
    const pc = ((r % 12) + 12) % 12;
    const base = 48 + pc;
    return [36 + pc, base, base + 4, base + 7];
  };
  chords.push(chordOf(root));
  PLAN.forEach(([ex, shift], k) => {
    const r = root + shift;
    let b = INTRO + k * BLOCK;
    ex.notes.forEach(([deg, beats, lyric], i) => {
      notes.push({
        start: Math.round(b * beat * 1000) / 1000,
        duration: Math.round(beats * 0.92 * beat * 1000) / 1000,
        midi: r + deg,
        lyric,
        type: ex.golden === i ? "golden" : "normal",
        ...(i === 0 ? { newLine: true } : {}),
      });
      b += beats;
    });
    const ms = (beats: number) => Math.round(beats * beat * 1000) / 1000;
    const restStart = ms(b);
    const restEnd = ms(INTRO + (k + 1) * BLOCK);
    notes.push({ start: restStart, duration: Math.round((restEnd - restStart) * 1000) / 1000, midi: -1, lyric: "", type: "rest" });
    for (let bar = 0; bar < BLOCK / 4; bar++) chords.push(chordOf(r));
  });
  chords.push(chordOf(root));
  return {
    id: WARMUP_ID,
    title: "Échauffement vocal",
    artist: range ? `Coach · calé sur ta voix (${noteName(range[0], true)}–${noteName(range[1], true)})` : "Coach StageVoice",
    bpm: BPM,
    difficulty: "easy",
    notes,
    backing: { chords, style: "folk" },
    builtin: true,
  };
}
