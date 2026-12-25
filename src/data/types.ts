/** Schéma d'une chanson (format JSON de StageVoice). */

export type NoteType = "normal" | "golden" | "rest" | "freestyle";
export type Difficulty = "easy" | "medium" | "hard";

export interface SongNote {
  /** Début en secondes depuis le début de l'audio. */
  start: number;
  duration: number;
  /** Note MIDI (60 = Do4). -1 pour un silence. */
  midi: number;
  lyric: string;
  type: NoteType;
  /** Optionnel : force un retour à la ligne des paroles avant cette note. */
  newLine?: boolean;
}

/** Accompagnement du synthé de démo (facultatif, chansons intégrées). */
export interface Backing {
  /** Un accord par mesure de 4 temps, notes MIDI. */
  chords: number[][];
  style: "pop" | "folk" | "electro";
  /** Mesure (index) de départ des refrains : la caméra s'emballe. */
  chorusBars?: number[];
}

export interface Song {
  id: string;
  title: string;
  artist: string;
  bpm: number;
  /** Fichier audio local (nom dans la bibliothèque) ; absent = synthé de démo. */
  audioFile?: string;
  difficulty: Difficulty;
  /** Décalage global (s) ajouté aux notes, utile pour caler un MP3. */
  gap?: number;
  notes: SongNote[];
  backing?: Backing;
  /** Instant (s) du premier temps de la grille rythmique (animations calées sur le tempo). */
  beatOffset?: number;
  /** Chanson créée avec le studio (analyse automatique d'un fichier audio). */
  studio?: boolean;
  /** Chanson intégrée (non supprimable). */
  builtin?: boolean;
}

/** Une ligne de paroles affichée à l'écran. */
export interface LyricLine {
  start: number;
  end: number;
  /** Index des notes (dans song.notes) qui composent la ligne. */
  noteIdx: number[];
}

/** Durée totale (fin de la dernière note). */
export function songDuration(song: Song): number {
  return song.notes.reduce((m, n) => Math.max(m, n.start + n.duration), 0);
}

export function isSingable(n: SongNote): boolean {
  return n.type !== "rest" && n.midi >= 0;
}
