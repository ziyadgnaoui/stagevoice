/** Échantillon de voix analysé à chaque image (~60 Hz). */
export interface VoiceSample {
  /** Niveau en dBFS après gain. */
  db: number;
  /** Au-dessus du seuil de bruit (noise gate) ? */
  aboveGate: boolean;
  /** Hauteur détectée (MIDI fractionnaire) si la voix est voisée et claire, sinon null. */
  midi: number | null;
  clarity: number;
}

export const SILENT_SAMPLE: VoiceSample = { db: -100, aboveGate: false, midi: null, clarity: 0 };

export interface VoiceSource {
  sample(): VoiceSample;
}
