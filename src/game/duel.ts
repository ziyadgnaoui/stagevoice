import type { Grade } from "../audio/pitchMath";
import { buildLyricLines } from "../data/lyrics";
import { isSingable, type Song } from "../data/types";
import type { NoteVerdict } from "./scoring";

/**
 * Duel à deux : les joueurs chantent une ligne de paroles chacun leur tour, au même micro.
 * Chaque note rapporte ses points au joueur de sa ligne ; à la fin, le plus de points gagne.
 */

export const DUEL_COLORS = ["#ff4fd8", "#33e6ff"] as const;

export interface DuelPlayerStats {
  name: string;
  score: number;
  /** Justesse 0..100, pondérée par la durée des notes (même calcul que la précision du jeu). */
  accuracy: number;
  notes: number;
  perfect: number;
  miss: number;
}

export interface DuelResult {
  players: [DuelPlayerStats, DuelPlayerStats];
  /** Index du gagnant, ou -1 en cas d'égalité. */
  winner: 0 | 1 | -1;
}

/** Joueur (0 ou 1) de chaque note : une ligne de paroles sur deux. -1 pour les silences. */
export function duelParts(song: Song): Int8Array {
  const parts = new Int8Array(song.notes.length).fill(-1);
  buildLyricLines(song).forEach((line, k) => {
    for (const i of line.noteIdx) parts[i] = k % 2;
  });
  return parts;
}

export function cleanName(s: string, fallback: string): string {
  const t = s.replace(/\s+/g, " ").trim().slice(0, 16);
  return t || fallback;
}

export class DuelTally {
  private score = [0, 0];
  private weighted = [0, 0];
  private total = [0, 0];
  private count = [0, 0];
  private perfect = [0, 0];
  private miss = [0, 0];

  constructor(
    private song: Song,
    readonly parts: Int8Array,
    readonly names: [string, string],
  ) {
    song.notes.forEach((n, i) => {
      const p = parts[i];
      if (p >= 0 && isSingable(n)) {
        this.total[p] += n.duration;
        this.count[p]++;
      }
    });
  }

  add(v: NoteVerdict): void {
    const p = this.parts[v.noteIdx];
    if (p < 0) return;
    this.score[p] += v.points;
    this.weighted[p] += v.fraction * this.song.notes[v.noteIdx].duration;
    const g: Grade = v.grade;
    if (g === "perfect") this.perfect[p]++;
    if (g === "miss") this.miss[p]++;
  }

  scores(): [number, number] {
    return [Math.round(this.score[0]), Math.round(this.score[1])];
  }

  result(): DuelResult {
    const stats = [0, 1].map((p) => ({
      name: this.names[p],
      score: Math.round(this.score[p]),
      accuracy: this.total[p] > 0 ? (this.weighted[p] / this.total[p]) * 100 : 0,
      notes: this.count[p],
      perfect: this.perfect[p],
      miss: this.miss[p],
    })) as [DuelPlayerStats, DuelPlayerStats];
    const [a, b] = stats;
    return { players: stats, winner: a.score === b.score ? -1 : a.score > b.score ? 0 : 1 };
  }
}
