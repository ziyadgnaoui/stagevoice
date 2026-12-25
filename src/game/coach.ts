import type { Grade } from "../audio/pitchMath";
import { pitchClassDiffCents } from "../audio/pitchMath";
import { isSingable, type SongNote } from "../data/types";

/**
 * Coach vocal en direct : de courts conseils pendant la chanson, déduits de ce que le jeu
 * entend (justesse moyenne des dernières secondes, silences, notes longues, phrases longues).
 * Les conseils sont rares (au plus un toutes les quelques secondes) pour ne pas distraire.
 */

export type CoachHintId = "higher" | "lower" | "sing" | "hold" | "breathe" | "great";

export interface CoachHint {
  id: CoachHintId;
  icon: string;
  text: string;
}

export const COACH_HINTS: Record<CoachHintId, CoachHint> = {
  higher: { id: "higher", icon: "↑", text: "Un poil plus haut : tu chantes un peu bas" },
  lower: { id: "lower", icon: "↓", text: "Un poil plus bas : tu chantes un peu haut" },
  sing: { id: "sing", icon: "🎤", text: "À toi ! Suis les paroles en bas de l'écran" },
  hold: { id: "hold", icon: "━", text: "Note longue : tiens-la jusqu'au bout" },
  breathe: { id: "breathe", icon: "🌬", text: "Longue phrase : respire maintenant" },
  great: { id: "great", icon: "✨", text: "Superbe série, continue comme ça !" },
};

export interface CoachInput {
  /** Position dans la chanson (s). */
  t: number;
  /** Note active (null pendant un silence). */
  note: SongNote | null;
  /** Hauteur chantée (MIDI) ou null. */
  sung: number | null;
  /** Voix au-dessus du seuil de bruit. */
  voiced: boolean;
}

/** Écart moyen (cents) au-delà duquel on suggère de corriger la justesse. */
const BIAS_CENTS = 40;
/** Fenêtre d'observation de la justesse (s). */
const BIAS_WINDOW = 2.5;
const MIN_GAP = 5;
const SAME_HINT_GAP = 15;
const LONG_NOTE = 1.4;
const LONG_PHRASE = 6;
const PHRASE_GAP = 0.4;

export class VocalCoach {
  /** Écarts mesurés (cents) avec la durée qu'ils représentent : indépendant de la fluidité de l'affichage. */
  private cents: { t: number; c: number; w: number }[] = [];
  private lastAt = -Infinity;
  private lastById = new Map<CoachHintId, number>();
  /** Silence cumulé pendant des notes à chanter depuis la dernière fois où la voix a été entendue (s). */
  private silent = 0;
  private restFor = 0;
  private prevT: number | null = null;
  private streak = 0;
  private pendingGreat = false;
  private holdDone = new Set<number>();
  private breatheDone = new Set<number>();
  /** Débuts des phrases longues (chantées au moins LONG_PHRASE s sans vraie pause). */
  private longPhrases: number[] = [];
  private longNotes: number[] = [];

  constructor(notes: SongNote[]) {
    const sung = notes.filter(isSingable).sort((a, b) => a.start - b.start);
    let phraseStart = -1;
    let phraseEnd = -Infinity;
    for (const n of sung) {
      if (n.duration >= LONG_NOTE && n.type !== "freestyle") this.longNotes.push(n.start);
      if (n.start - phraseEnd > PHRASE_GAP) {
        if (phraseStart >= 0 && phraseEnd - phraseStart >= LONG_PHRASE) this.longPhrases.push(phraseStart);
        phraseStart = n.start;
      }
      phraseEnd = Math.max(phraseEnd, n.start + n.duration);
    }
    if (phraseStart >= 0 && phraseEnd - phraseStart >= LONG_PHRASE) this.longPhrases.push(phraseStart);
  }

  /** Verdict d'une note : une longue série de notes parfaites mérite un encouragement. */
  verdict(grade: Grade): void {
    if (grade === "perfect") {
      this.streak++;
      if (this.streak === 8) this.pendingGreat = true;
    } else this.streak = 0;
  }

  /** À appeler à chaque image ; renvoie un conseil à afficher, ou null. */
  update(x: CoachInput): CoachHint | null {
    const { t } = x;
    const dt = this.prevT === null ? 0 : Math.max(0, Math.min(0.1, t - this.prevT));
    this.prevT = t;
    // Justesse : écart signé (modulo octave) sur les dernières secondes de notes chantées.
    if (x.note && x.note.type !== "freestyle" && x.sung !== null && x.voiced && dt > 0) {
      this.cents.push({ t, c: pitchClassDiffCents(x.sung, x.note.midi), w: dt });
    }
    while (this.cents.length && this.cents[0].t < t - BIAS_WINDOW) this.cents.shift();
    // Silence prolongé pendant des notes à chanter (une vraie pause remet le compteur à zéro).
    if (x.voiced) this.silent = 0;
    else if (x.note) this.silent += dt;
    this.restFor = x.note ? 0 : this.restFor + dt;
    if (this.restFor > 1) this.silent = 0;

    const candidates: CoachHintId[] = [];
    if (this.pendingGreat) candidates.push("great");
    const breathe = this.longPhrases.find((s) => !this.breatheDone.has(s) && t >= s - 1.3 && t <= s - 0.3);
    if (breathe !== undefined && !x.note) {
      this.breatheDone.add(breathe);
      candidates.push("breathe");
    }
    const hold = this.longNotes.find((s) => !this.holdDone.has(s) && t >= s && t <= s + 0.5);
    if (hold !== undefined) {
      this.holdDone.add(hold);
      candidates.push("hold");
    }
    if (this.silent > 1.6) candidates.push("sing");
    // Au moins 1 s de chant mesurée dans la fenêtre (moyenne pondérée par la durée).
    const weight = this.cents.reduce((s, p) => s + p.w, 0);
    if (weight >= 1 && this.cents.length >= 5) {
      const mean = this.cents.reduce((s, p) => s + p.c * p.w, 0) / weight;
      const sd = Math.sqrt(this.cents.reduce((s, p) => s + p.w * (p.c - mean) ** 2, 0) / weight);
      if (Math.abs(mean) > BIAS_CENTS && sd < 110) candidates.push(mean < 0 ? "higher" : "lower");
    }

    for (const id of candidates) {
      if (t - this.lastAt < MIN_GAP) break;
      if (t - (this.lastById.get(id) ?? -Infinity) < SAME_HINT_GAP) continue;
      this.lastAt = t;
      this.lastById.set(id, t);
      if (id === "great") this.pendingGreat = false;
      if (id === "higher" || id === "lower") this.cents = [];
      if (id === "sing") this.silent = 0;
      return COACH_HINTS[id];
    }
    if (this.pendingGreat && t - this.lastAt >= MIN_GAP) this.pendingGreat = false;
    return null;
  }
}
