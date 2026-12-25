import type { Difficulty, Song, SongNote } from "../data/types";
import { placeLyrics, type AlignStats, type LyricNote } from "./align";
import { resampleLinear } from "./dsp";
import { extractMelody } from "./melody";
import { cleanupNotes, estimateKey, estimateTuning, fixOctaves, quantizeNotes, segmentNotes, snapToScale, type KeyEstimate } from "./notes";
import { segmentRap } from "./rap";
import { ANALYSIS_SR, computeSpectrogram } from "./spectrum";
import { estimateTempo } from "./tempo";

export interface AudioChannels {
  left: Float32Array;
  right: Float32Array | null;
  sampleRate: number;
}

export interface TranscribeInput {
  /** Signal analysé pour la mélodie : le morceau complet, ou une piste voix isolée. */
  voice: AudioChannels;
  /** Morceau complet, si `voice` est une piste isolée (sert au tempo). */
  mix?: AudioChannels | null;
}

export interface TranscribeOptions {
  /** `voice` ne contient que le chant (a cappella / piste séparée). */
  isolated: boolean;
  /** Paroles (une ligne par phrase), facultatives. */
  lyrics: string;
  /** Aimanter les notes sur la grille du tempo. */
  snap: boolean;
  /**
   * "rap" : découpage en syllabes d'après l'énergie de la voix, notes libres notées sur le
   * rythme (la hauteur n'est qu'indicative). Par défaut : chant (hauteur + rythme).
   */
  style?: "sung" | "rap";
}

export type TranscribeStage = "spectre" | "melodie" | "tempo" | "notes" | "paroles";

export interface TranscribeResult {
  notes: LyricNote[];
  bpm: number;
  beatOffset: number;
  tempoConfidence: number;
  key: KeyEstimate;
  /** Écart d'accordage du chanteur (cents). */
  tuningCents: number;
  duration: number;
  /** Courbe de hauteur détectée (MIDI, NaN hors voix) et ligne mélodique brute, pour l'éditeur. */
  contour: { fps: number; midi: Float32Array; raw: Float32Array };
  stats: {
    voicedRatio: number;
    syllables: number;
    align: AlignStats | null;
    /** Lignes de paroles synchronisées (LRC) utilisées pour l'alignement, 0 sinon. */
    timedLines: number;
    /** Décalage (s) appliqué automatiquement à un LRC venant d'une autre version du morceau. */
    lyricsShift: number;
    elapsedMs: number;
  };
}

/** Avance mesurée sur signaux de synthèse : la fenêtre d'analyse de 93 ms détecte la voix un peu tôt. */
const ONSET_BIAS = 0.0;

function prepare(ch: AudioChannels): { left: Float32Array; right: Float32Array | null } {
  if (ch.sampleRate === ANALYSIS_SR) return { left: ch.left, right: ch.right };
  return {
    left: resampleLinear(ch.left, ch.sampleRate, ANALYSIS_SR),
    right: ch.right ? resampleLinear(ch.right, ch.sampleRate, ANALYSIS_SR) : null,
  };
}

/**
 * Chaîne complète « fichier audio -> partition jouable » :
 * spectre (voix au centre, batterie retirée) -> ligne mélodique (saillance harmonique + Viterbi)
 * -> voisement -> notes (paliers de demi-tons) -> octaves, tonalité, nettoyage -> tempo et grille
 * -> paroles alignées.
 */
export function transcribe(
  input: TranscribeInput,
  opts: TranscribeOptions,
  progress?: (stage: TranscribeStage, p: number) => void,
): TranscribeResult {
  const t0 = Date.now();
  const voice = prepare(input.voice);
  const spec = computeSpectrogram(voice.left, voice.right, ANALYSIS_SR, { centerExtract: !opts.isolated, hpss: !opts.isolated }, (p) =>
    progress?.("spectre", p),
  );
  const track = extractMelody(spec, opts.isolated, (p) => progress?.("melodie", p));
  progress?.("tempo", 0);
  let onset = spec.onset;
  if (input.mix) {
    const mix = prepare(input.mix);
    onset = computeSpectrogram(mix.left, mix.right, ANALYSIS_SR, { centerExtract: false, hpss: false }).onset;
  }
  const fps = spec.sr / spec.hop;
  const tempo = estimateTempo(onset, fps);
  progress?.("tempo", 1);

  progress?.("notes", 0);
  const tuning = estimateTuning(track);
  const rap = opts.style === "rap";
  let notes = rap ? segmentRap(track, spec, tuning) : segmentNotes(track, tuning);
  fixOctaves(notes);
  const key = estimateKey(notes);
  if (!rap) {
    snapToScale(notes, key);
    notes = cleanupNotes(notes);
  }
  if (ONSET_BIAS) for (const n of notes) n.start = Math.max(0, n.start + ONSET_BIAS);
  if (opts.snap && tempo.confidence > 0.12) quantizeNotes(notes, tempo.bpm, tempo.beatOffset, 4);
  progress?.("notes", 1);

  progress?.("paroles", 0);
  // Texte libre ou paroles synchronisées (LRC, chaque ligne calée sur son horodatage).
  const placed = placeLyrics(notes, opts.lyrics ?? "");
  const lyricNotes = placed.notes;
  if (rap) for (const n of lyricNotes) n.type = "freestyle";
  progress?.("paroles", 1);

  let voicedCount = 0;
  const contour = new Float32Array(track.frames);
  const raw = new Float32Array(track.frames);
  for (let t = 0; t < track.frames; t++) {
    raw[t] = track.midi[t] - tuning;
    contour[t] = track.voiced[t] ? raw[t] : NaN;
    voicedCount += track.voiced[t];
  }
  return {
    notes: lyricNotes,
    bpm: tempo.bpm,
    beatOffset: tempo.beatOffset,
    tempoConfidence: tempo.confidence,
    key,
    tuningCents: Math.round(tuning * 100),
    duration: voice.left.length / ANALYSIS_SR,
    contour: { fps, midi: contour, raw },
    stats: { voicedRatio: voicedCount / Math.max(1, track.frames), syllables: placed.syllables, align: placed.stats, timedLines: placed.timedLines, lyricsShift: placed.shift, elapsedMs: Date.now() - t0 },
  };
}

/** Notes tenues longues et sûres -> notes en or (points doublés), ~6 % des notes. */
function markGolden(notes: SongNote[], conf: number[]): void {
  const cands = notes
    .map((n, i) => ({ i, score: n.duration * conf[i] }))
    .filter((c) => notes[c.i].type === "normal" && notes[c.i].duration >= 0.6 && conf[c.i] >= 0.6)
    .sort((a, b) => b.score - a.score);
  const count = Math.round(notes.length * 0.06);
  for (const c of cands.slice(0, count)) notes[c.i].type = "golden";
}

function difficultyOf(notes: SongNote[]): Difficulty {
  if (notes.length < 2) return "easy";
  const span = notes[notes.length - 1].start - notes[0].start;
  const density = notes.length / Math.max(1, span);
  return density > 2.6 ? "hard" : density > 1.6 ? "medium" : "easy";
}

/** Résultat d'analyse (éventuellement retouché) -> chanson jouable. */
export function toSong(
  notes: LyricNote[],
  meta: { id: string; title: string; artist: string; bpm: number; beatOffset: number; audioFile?: string },
): Song {
  const sorted = [...notes].sort((a, b) => a.start - b.start);
  const songNotes: SongNote[] = sorted.map((n) => ({
    start: round3(n.start),
    duration: round3(Math.max(0.05, n.end - n.start)),
    midi: n.midi,
    lyric: n.lyric,
    type: n.type ?? "normal",
    ...(n.newLine ? { newLine: true } : {}),
  }));
  if (!sorted.some((n) => n.type === "golden")) markGolden(songNotes, sorted.map((n) => n.conf));
  return {
    id: meta.id,
    title: meta.title || "Sans titre",
    artist: meta.artist || "Inconnu",
    bpm: Math.round(meta.bpm * 100) / 100,
    beatOffset: round3(meta.beatOffset),
    difficulty: difficultyOf(songNotes),
    notes: songNotes,
    studio: true,
    ...(meta.audioFile ? { audioFile: meta.audioFile } : {}),
  };
}

function round3(x: number): number {
  return Math.round(x * 1000) / 1000;
}
