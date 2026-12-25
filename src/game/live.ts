import type { Grade } from "../audio/pitchMath";

/**
 * État partagé mis à jour à chaque image par la session de jeu.
 * C'est un simple objet mutable (pas de state React) : la scène 3D et le HUD le
 * lisent dans leurs boucles d'animation sans provoquer de re-rendus React.
 */
export interface LiveState {
  phase: "menu" | "countdown" | "playing" | "paused" | "results";
  songTime: number;
  duration: number;
  bpm: number;
  /** Instant (s) du premier temps de la grille (chansons importées / studio). */
  beatOffset: number;
  /** Retard (s) de la voix détectée sur la musique (compensation de latence en cours). */
  latency: number;
  /** Note cible en cours (ou prochaine pendant un silence), MIDI. */
  targetMidi: number | null;
  /** La note cible est libre / rap : seule la présence de la voix compte, pas sa hauteur. */
  targetFree: boolean;
  /** Note chantée détectée (MIDI fractionnaire) ou null. */
  sungMidi: number | null;
  cents: number | null;
  grade: Grade | null;
  inRest: boolean;
  /** Volume de la voix 0..1 (pour la bouche / le corps du personnage). */
  volume: number;
  hype: number;
  /** -1 (faux) .. 1 (parfait), lissé. */
  quality: number;
  combo: number;
  multiplier: number;
  score: number;
  /** Tenue parfaite en cours (s) : déclenche le vibrato. */
  sustainPerfect: number;
  chorus: boolean;
  /** Horodatage (performance.now) du dernier palier de combo : célébration. */
  celebrateAt: number;
}

export const live: LiveState = {
  phase: "menu",
  songTime: 0,
  duration: 0,
  bpm: 100,
  beatOffset: 0,
  latency: 0,
  targetMidi: null,
  targetFree: false,
  sungMidi: null,
  cents: null,
  grade: null,
  inRest: true,
  volume: 0,
  hype: 0.35,
  quality: 0.2,
  combo: 0,
  multiplier: 1,
  score: 0,
  sustainPerfect: 0,
  chorus: false,
  celebrateAt: -1e9,
};

export function resetLive(): void {
  Object.assign(live, {
    songTime: 0, targetMidi: null, targetFree: false, sungMidi: null, cents: null, grade: null, inRest: true, volume: 0,
    hype: 0.3, quality: 0.2, combo: 0, multiplier: 1, score: 0, sustainPerfect: 0, chorus: false, celebrateAt: -1e9,
  });
}
