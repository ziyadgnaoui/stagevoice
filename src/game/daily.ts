import { create } from "zustand";
import { DEMO_SONGS } from "../data/songs";
import type { Song } from "../data/types";
import type { ScoreSnapshot } from "./scoring";

/**
 * Défi du jour : une chanson de démo et un objectif, identiques pour tout le monde le même jour
 * (tirés du calendrier), et une série de jours réussis d'affilée.
 */

export type DailyGoalKind = "accuracy" | "combo" | "perfect" | "breaths";

export interface DailyChallenge {
  day: string;
  songId: string;
  songTitle: string;
  kind: DailyGoalKind;
  value: number;
  text: string;
}

export interface DailyState {
  lastDone: string | null;
  streak: number;
  best: number;
}

const KEY = "stagevoice.daily";

/** Date locale AAAA-MM-JJ. */
export function dayKey(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Veille d'une date AAAA-MM-JJ (calcul en UTC, sans souci de changement d'heure). */
export function previousDay(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d) - 86400000);
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}-${String(t.getUTCDate()).padStart(2, "0")}`;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const LEVEL = { easy: 0, medium: 1, hard: 2 } as const;

export function challengeFor(day: string, songs: Song[] = DEMO_SONGS): DailyChallenge {
  const h = hash(`stagevoice:${day}`);
  const song = songs[h % songs.length];
  const lvl = LEVEL[song.difficulty];
  const kinds: DailyGoalKind[] = ["accuracy", "combo", "perfect", "breaths"];
  const kind = kinds[(h >>> 8) % kinds.length];
  const singable = song.notes.filter((n) => n.type !== "rest" && n.midi >= 0).length;
  let value: number;
  let text: string;
  switch (kind) {
    case "accuracy":
      value = [80, 75, 70][lvl];
      text = `Précision d'au moins ${value}\u00a0%`;
      break;
    case "combo":
      value = Math.min([16, 14, 12][lvl], Math.max(6, Math.floor(singable / 4)));
      text = `Combo de ${value} notes justes d'affilée`;
      break;
    case "perfect":
      value = Math.max(5, Math.round(singable * [0.35, 0.3, 0.25][lvl]));
      text = `Au moins ${value} notes parfaites`;
      break;
    default:
      value = [4, 4, 3][lvl];
      text = `${value} respirations propres entre les phrases`;
  }
  return { day, songId: song.id, songTitle: song.title, kind, value, text };
}

export function goalMet(c: DailyChallenge, r: { songId: string; snapshot: ScoreSnapshot; breaths: number }): boolean {
  if (r.songId !== c.songId) return false;
  switch (c.kind) {
    case "accuracy":
      return r.snapshot.accuracy >= c.value;
    case "combo":
      return r.snapshot.maxCombo >= c.value;
    case "perfect":
      return r.snapshot.counts.perfect >= c.value;
    default:
      return r.breaths >= c.value;
  }
}

/** Où en est une partie par rapport à l'objectif (même unité que la valeur visée). */
export function goalProgress(c: DailyChallenge, r: { snapshot: ScoreSnapshot; breaths: number }): number {
  switch (c.kind) {
    case "accuracy":
      return Math.floor(r.snapshot.accuracy);
    case "combo":
      return r.snapshot.maxCombo;
    case "perfect":
      return r.snapshot.counts.perfect;
    default:
      return r.breaths;
  }
}

/** Série : +1 si le défi d'hier était réussi, sinon on repart à 1. Rien ne change si déjà réussi aujourd'hui. */
export function completeDay(s: DailyState, day: string): DailyState {
  if (s.lastDone === day) return s;
  const streak = s.lastDone === previousDay(day) ? s.streak + 1 : 1;
  return { lastDone: day, streak, best: Math.max(s.best, streak) };
}

/** Série en cours, vue d'aujourd'hui (perdue si le défi d'hier n'a pas été fait). */
export function currentStreak(s: DailyState, today: string): number {
  return s.lastDone === today || s.lastDone === previousDay(today) ? s.streak : 0;
}

function load(): DailyState {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as DailyState | null;
    if (v && typeof v.streak === "number") return v;
  } catch {
    /* stockage illisible : on repart de zéro */
  }
  return { lastDone: null, streak: 0, best: 0 };
}

interface DailyStore {
  state: DailyState;
  /** Valide le défi du jour si la partie le remplit ; renvoie la nouvelle série, ou null. */
  check(r: { songId: string; snapshot: ScoreSnapshot; breaths: number }, now?: Date): number | null;
}

export const useDaily = create<DailyStore>((set, get) => ({
  state: typeof localStorage === "undefined" ? { lastDone: null, streak: 0, best: 0 } : load(),
  check(r, now = new Date()) {
    const day = dayKey(now);
    const s = get().state;
    if (s.lastDone === day || !goalMet(challengeFor(day), r)) return null;
    const next = completeDay(s, day);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      /* stockage plein ou interdit : la série reste en mémoire */
    }
    set({ state: next });
    return next.streak;
  },
}));
