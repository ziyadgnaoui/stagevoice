import { create } from "zustand";
import { DEMO_SONGS } from "../data/songs";
import type { ArtistId } from "./artists";
import type { VocalProfile } from "./performance";
import type { ScoreSnapshot } from "./scoring";

/**
 * Progression du joueur, gardée sur cet ordinateur (localStorage, qui persiste
 * aussi dans l'app de bureau) :
 * - l'historique des parties par chanson (pour comparer son profil vocal à la fois précédente) ;
 * - les trophées débloqués.
 */

export interface Attempt {
  date: string;
  score: number;
  accuracy: number;
  artistId: ArtistId;
  /** Valeurs des axes du profil vocal, dans l'ordre de `VocalProfile.axes`. */
  axes?: number[];
}

const HISTORY_KEY = "stagevoice.history";
const TROPHY_KEY = "stagevoice.trophies";
const MAX_ATTEMPTS = 12;

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* stockage plein ou indisponible : la progression n'est simplement pas gardée */
  }
}

export function loadHistory(): Record<string, Attempt[]> {
  return read<Record<string, Attempt[]>>(HISTORY_KEY, {});
}

/** Ajoute une partie à l'historique et renvoie la précédente sur la même chanson. */
export function pushAttempt(songId: string, attempt: Attempt): Attempt | null {
  const all = loadHistory();
  const list = all[songId] ?? [];
  const previous = list.length ? list[list.length - 1] : null;
  all[songId] = [...list, attempt].slice(-MAX_ATTEMPTS);
  write(HISTORY_KEY, all);
  return previous;
}

// ─── Trophées ──────────────────────────────────────────────────────────────

export interface TrophyContext {
  snapshot: ScoreSnapshot;
  rank: string;
  breaths: number;
  totalNotes: number;
  profile?: VocalProfile;
  artistId: ArtistId;
  songId: string;
  improvedBest: boolean;
  history: Record<string, Attempt[]>;
  /** Partie jouée en duel à deux. */
  duel?: boolean;
}

export interface Trophy {
  id: string;
  icon: string;
  title: string;
  text: string;
  /** Débloqué à la fin d'une partie si la condition est vraie (sinon : par un événement). */
  check?: (c: TrophyContext) => boolean;
}

const axis = (c: TrophyContext, key: string) => c.profile?.axes.find((a) => a.key === key)?.value ?? 0;

export const TROPHIES: Trophy[] = [
  { id: "first-show", icon: "🎤", title: "Premier concert", text: "Aller au bout d'une chanson.", check: () => true },
  { id: "perfect-ear", icon: "🎯", title: "Oreille d'or", text: "Justesse d'au moins 90 sur une chanson.", check: (c) => axis(c, "accuracy") >= 90 },
  { id: "on-fire", icon: "🔥", title: "Salle en feu", text: "Finir une chanson avec au moins 90 % de hype.", check: (c) => c.snapshot.hype >= 0.9 },
  { id: "combo-x4", icon: "⚡", title: "Combo ×4", text: "Enchaîner 16 notes justes pour atteindre le ×4.", check: (c) => c.snapshot.maxCombo >= 16 },
  { id: "flawless", icon: "💎", title: "Sans fausse note", text: "Aucune note ratée sur une chanson entière.", check: (c) => c.totalNotes >= 20 && c.snapshot.counts.miss === 0 },
  { id: "rank-s", icon: "🏆", title: "Rang S", text: "Obtenir le rang S (90 % de précision).", check: (c) => c.rank === "S" },
  { id: "breath", icon: "🌬️", title: "Maîtrise du souffle", text: "Placer 8 respirations propres dans une chanson.", check: (c) => c.breaths >= 8 },
  { id: "vibrato", icon: "🌊", title: "Vibrato", text: "Expressivité d'au moins 60 (vibrato détecté).", check: (c) => axis(c, "expressivity") >= 60 },
  { id: "progress", icon: "📈", title: "En progrès", text: "Battre son propre record sur une chanson.", check: (c) => c.improvedBest },
  {
    id: "world-tour",
    icon: "🌍",
    title: "Tournée mondiale",
    text: "Chanter avec les 5 artistes.",
    check: (c) => new Set(Object.values(c.history).flatMap((l) => l.map((a) => a.artistId))).size >= 5,
  },
  {
    id: "discography",
    icon: "📀",
    title: "Discographie complète",
    text: "Terminer les 3 chansons de démo.",
    check: (c) => DEMO_SONGS.every((s) => (c.history[s.id]?.length ?? 0) > 0),
  },
  { id: "composer", icon: "🎼", title: "Compositeur", text: "Créer une partition au Studio." },
  { id: "dictation", icon: "🎙️", title: "Dictée", text: "Écrire des notes en chantant (dictée vocale du Studio)." },
  { id: "sound-engineer", icon: "🎧", title: "Ingé son", text: "Réécouter sa prestation." },
  { id: "on-time", icon: "⏱️", title: "Pile à l'heure", text: "Mesurer sa latence dans la calibration." },
  { id: "duel", icon: "⚔️", title: "Duel au sommet", text: "Finir une chanson en duel à deux.", check: (c) => !!c.duel },
];

interface TrophyState {
  unlocked: Record<string, string>;
  /** Trophées débloqués récemment, à annoncer (toast). */
  fresh: string[];
  unlock(id: string): boolean;
  evaluate(c: TrophyContext): string[];
  dismiss(id: string): void;
}

export const useTrophies = create<TrophyState>((set, get) => ({
  unlocked: read<Record<string, string>>(TROPHY_KEY, {}),
  fresh: [],
  unlock(id) {
    if (get().unlocked[id] || !TROPHIES.some((t) => t.id === id)) return false;
    const unlocked = { ...get().unlocked, [id]: new Date().toISOString() };
    write(TROPHY_KEY, unlocked);
    set({ unlocked, fresh: [...get().fresh, id] });
    return true;
  },
  evaluate(c) {
    const won: string[] = [];
    for (const t of TROPHIES) if (t.check && !get().unlocked[t.id] && t.check(c) && get().unlock(t.id)) won.push(t.id);
    return won;
  },
  dismiss(id) {
    set({ fresh: get().fresh.filter((x) => x !== id) });
  },
}));

export const trophyById = (id: string) => TROPHIES.find((t) => t.id === id);
