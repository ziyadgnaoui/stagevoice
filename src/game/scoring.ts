import { GRADE_POINTS, gradeFromCents, pitchClassDiffCents, type Grade } from "../audio/pitchMath";
import type { VoiceSample } from "../audio/voice";
import { isSingable, type Song, type SongNote } from "../data/types";

/**
 * Moteur de score (pur, sans dépendance au rendu : testable unitairement).
 *
 * - Chaque note chantable vaut une part de 10 000 points proportionnelle à sa durée.
 * - À chaque image où le joueur chante pendant une note, on compare sa hauteur à la
 *   cible modulo 12 et on accumule la part de points du palier (Parfait 100 %,
 *   Juste 70 %, Acceptable 30 %, Faux 0 %).
 * - À la fin de la note, sa réussite moyenne donne un verdict, met à jour le combo
 *   et le multiplicateur (x1, x2 dès 8 notes, x4 dès 16).
 * - Score affiché = points × multiplicateur (+ bonus notes dorées et respirations).
 *   La précision (0-100 %) ne compte que les points de base, sans bonus.
 * - Silences / respirations : se taire n'est jamais pénalisé hors des notes ;
 *   une respiration propre (sous le noise gate) donne un petit bonus.
 */

export const COMBO_X2 = 8;
export const COMBO_X4 = 16;
const BASE_TOTAL = 10000;
/** On tolère ~15 % de la note non chantée (latence de détection, attaque). */
const NOTE_COVERAGE = 0.85;
const BREATH_MIN = 0.25;
/** Voix minimale (s) dans la phrase qui précède : se taire toute la chanson ne fait pas des « respirations ». */
const PHRASE_VOICED_MIN = 0.3;
/** Tolérance de calage : une voix jusqu'à 60 ms en avance ou 150 ms en retard compte pour la note. */
export const TIMING_EARLY = 0.06;
export const TIMING_LATE = 0.15;
/** Part de note qu'on peut ne pas chanter (attaque, détection) : au plus 85 %, et 70 ms de marge sur les notes courtes. */
const SHORT_NOTE_SLACK = 0.07;
const BREATH_BONUS = 15;

/** Variation de hype par seconde selon le palier chanté en direct. */
const HYPE_RATE: Record<Grade, number> = { perfect: 0.025, good: 0.012, ok: -0.01, miss: -0.06 };
/** Variation de hype ponctuelle au verdict d'une note. */
const HYPE_NOTE: Record<Grade, number> = { perfect: 0.012, good: 0.006, ok: -0.01, miss: -0.05 };
const QUALITY: Record<Grade, number> = { perfect: 1, good: 0.6, ok: 0.05, miss: -1 };

export interface NoteVerdict {
  noteIdx: number;
  grade: Grade;
  fraction: number;
  points: number;
  at: number;
}

export interface ScoreSnapshot {
  score: number;
  baseScore: number;
  combo: number;
  maxCombo: number;
  multiplier: number;
  hype: number;
  counts: Record<Grade, number>;
  accuracy: number;
}

export function rankFor(accuracy: number): "S" | "A" | "B" | "C" | "D" {
  if (accuracy >= 90) return "S";
  if (accuracy >= 75) return "A";
  if (accuracy >= 60) return "B";
  if (accuracy >= 40) return "C";
  return "D";
}

export class ScoreEngine {
  readonly notes: SongNote[];
  private notePoints: number[];
  private acc: number[];
  private sung: number[];
  private finalized: boolean[];
  private nextToFinalize = 0;
  private cursor = 0;
  private winCursor = 0;

  score = 0;
  baseScore = 0;
  combo = 0;
  maxCombo = 0;
  hype = 0.3;
  /** Qualité lissée -1 (faux) .. 1 (parfait), pilote l'aura. */
  quality = 0;
  counts: Record<Grade, number> = { perfect: 0, good: 0, ok: 0, miss: 0 };
  verdicts: NoteVerdict[] = [];
  breaths = 0;

  // État "en direct" de l'image courante
  activeIdx = -1;
  liveGrade: Grade | null = null;
  liveCents: number | null = null;
  inRest = true;
  /** Durée pendant laquelle le joueur tient une note "parfaite" (pour l'animation de vibrato). */
  sustainPerfect = 0;
  private restClean = 0;
  private restNoisy = 0;
  private phraseVoiced = 0;

  constructor(song: Song) {
    this.notes = song.notes;
    const singDur = song.notes.filter(isSingable).reduce((s, n) => s + n.duration, 0) || 1;
    this.notePoints = song.notes.map((n) => (isSingable(n) ? (BASE_TOTAL * n.duration) / singDur : 0));
    this.acc = song.notes.map(() => 0);
    this.sung = song.notes.map(() => 0);
    this.finalized = song.notes.map((n) => !isSingable(n));
  }

  get multiplier(): number {
    return this.combo >= COMBO_X4 ? 4 : this.combo >= COMBO_X2 ? 2 : 1;
  }

  get accuracy(): number {
    return (this.baseScore / BASE_TOTAL) * 100;
  }

  /** Note chantable active à l'instant t (ou -1). */
  private findActive(t: number): number {
    const notes = this.notes;
    while (this.cursor < notes.length && notes[this.cursor].start + notes[this.cursor].duration <= t) this.cursor++;
    for (let i = this.cursor; i < notes.length && notes[i].start <= t; i++) {
      if (isSingable(notes[i]) && t < notes[i].start + notes[i].duration) return i;
    }
    return -1;
  }

  /** Prochaine note chantable (pour afficher la cible pendant un silence). */
  nextSingable(t: number): SongNote | null {
    for (let i = this.cursor; i < this.notes.length; i++) {
      const n = this.notes[i];
      if (isSingable(n) && n.start + n.duration > t) return n;
    }
    return null;
  }

  /** Notes chantables dont la fenêtre de tolérance [début - EARLY, fin + LATE] contient t. */
  private candidates(t: number): number[] {
    const notes = this.notes;
    while (this.winCursor < notes.length && notes[this.winCursor].start + notes[this.winCursor].duration + TIMING_LATE <= t) this.winCursor++;
    const out: number[] = [];
    for (let i = this.winCursor; i < notes.length && notes[i].start - TIMING_EARLY <= t; i++) {
      const n = notes[i];
      if (isSingable(n) && t < n.start + n.duration + TIMING_LATE) out.push(i);
    }
    return out;
  }

  update(t: number, dt: number, voice: VoiceSample): NoteVerdict[] {
    dt = Math.min(dt, 0.1);
    const out: NoteVerdict[] = [];
    this.finalizeUntil(t, out);

    const idx = this.findActive(t);
    this.activeIdx = idx;
    this.liveGrade = null;
    this.liveCents = null;
    const cands = this.candidates(t);

    if (cands.length > 0) {
      if (this.inRest && idx >= 0) this.closeRest();
      if (idx >= 0) this.inRest = false;
      const active = idx >= 0 ? this.notes[idx] : null;
      if (voice.aboveGate && (voice.midi !== null || active?.type === "freestyle")) {
        this.phraseVoiced += dt;
        // 1. Note en cours (stricte) : crédit normal + retour visuel / hype.
        if (active) {
          let grade: Grade = "perfect";
          if (active.type !== "freestyle" && voice.midi !== null) {
            this.liveCents = pitchClassDiffCents(voice.midi, active.midi);
            grade = gradeFromCents(this.liveCents);
          }
          this.liveGrade = grade;
          this.acc[idx] += GRADE_POINTS[grade] * dt;
          this.sung[idx] += dt;
          this.addHype(HYPE_RATE[grade] * dt);
          this.quality += (QUALITY[grade] - this.quality) * Math.min(1, dt * 6);
          this.sustainPerfect = grade === "perfect" ? this.sustainPerfect + dt : 0;
        }
        // 2. Marges de tolérance des notes voisines : une voix un peu en avance ou en
        //    retard (latence, liaison) est créditée à la bonne note, sans jamais pénaliser.
        for (const i of cands) {
          if (i === idx || voice.midi === null) continue;
          const note = this.notes[i];
          const grade: Grade = note.type === "freestyle" ? "perfect" : gradeFromCents(pitchClassDiffCents(voice.midi, note.midi));
          if (grade === "miss") continue;
          this.acc[i] += GRADE_POINTS[grade] * dt;
          this.sung[i] += dt;
          if (!active) {
            this.liveGrade = grade;
            this.quality += (QUALITY[grade] - this.quality) * Math.min(1, dt * 6);
          }
        }
      } else if (idx >= 0) {
        // Muet pendant une note : légère baisse, la qualité revient au neutre.
        this.addHype(-0.02 * dt);
        this.quality += (0 - this.quality) * Math.min(1, dt * 2);
        this.sustainPerfect = 0;
      }
    } else {
      // Silence / respiration : jamais pénalisé.
      this.inRest = true;
      this.sustainPerfect = 0;
      if (voice.aboveGate) this.restNoisy += dt;
      else this.restClean += dt;
      this.quality += (0.2 - this.quality) * Math.min(1, dt * 1.5);
    }
    return out;
  }

  /** Clôt toutes les notes (fin de chanson). */
  finish(): NoteVerdict[] {
    const out: NoteVerdict[] = [];
    this.finalizeUntil(Infinity, out);
    return out;
  }

  snapshot(): ScoreSnapshot {
    return {
      score: Math.round(this.score),
      baseScore: Math.round(this.baseScore),
      combo: this.combo,
      maxCombo: this.maxCombo,
      multiplier: this.multiplier,
      hype: this.hype,
      counts: { ...this.counts },
      accuracy: this.accuracy,
    };
  }

  private closeRest(): void {
    // Respiration propre : après avoir chanté la phrase, une pause majoritairement silencieuse et assez longue.
    if (this.phraseVoiced >= PHRASE_VOICED_MIN && this.restClean >= BREATH_MIN && this.restNoisy < this.restClean * 0.5) {
      this.breaths++;
      this.score += BREATH_BONUS * this.multiplier;
      this.addHype(0.01);
    }
    this.restClean = 0;
    this.restNoisy = 0;
    this.phraseVoiced = 0;
  }

  private finalizeUntil(t: number, out: NoteVerdict[]): void {
    while (this.nextToFinalize < this.notes.length) {
      const i = this.nextToFinalize;
      const n = this.notes[i];
      if (this.finalized[i]) {
        this.nextToFinalize++;
        continue;
      }
      if (n.start + n.duration + TIMING_LATE > t) break;
      this.finalized[i] = true;
      this.nextToFinalize++;
      out.push(this.finalizeNote(i, t));
    }
  }

  private finalizeNote(i: number, t: number): NoteVerdict {
    const n = this.notes[i];
    // Qualité moyenne pendant le chant × part de la note effectivement chantée.
    const sung = this.sung[i];
    const quality = sung > 0 ? this.acc[i] / sung : 0;
    const needed = Math.max(0.04, Math.min(n.duration * NOTE_COVERAGE, n.duration - SHORT_NOTE_SLACK));
    const coverage = Math.min(1, sung / needed);
    const fraction = quality * coverage;
    const grade: Grade = fraction >= 0.85 ? "perfect" : fraction >= 0.6 ? "good" : fraction >= 0.2 ? "ok" : "miss";
    this.counts[grade]++;
    if (grade === "perfect" || grade === "good") this.combo++;
    else if (grade === "miss") this.combo = 0;
    this.maxCombo = Math.max(this.maxCombo, this.combo);

    const base = this.notePoints[i] * fraction;
    this.baseScore += base;
    const golden = n.type === "golden" ? 2 : 1;
    const points = base * golden * this.multiplier;
    this.score += points;
    this.addHype(HYPE_NOTE[grade] * (n.type === "golden" ? 2 : 1));
    const v = { noteIdx: i, grade, fraction, points, at: Math.min(t, n.start + n.duration + TIMING_LATE) };
    this.verdicts.push(v);
    return v;
  }

  private addHype(d: number): void {
    this.hype = Math.max(0, Math.min(1, this.hype + d));
  }
}
