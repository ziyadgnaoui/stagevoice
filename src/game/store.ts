import { create } from "zustand";
import { DEMO_SONGS } from "../data/songs";
import type { Song } from "../data/types";
import type { ArtistId } from "./artists";
import { loadLibrary, loadScores, saveLibrary, saveScores, deleteAudio, type BestScores } from "./persist";
import { loadHistory, pushAttempt, useTrophies, type Attempt } from "./progress";
import { challengeFor, dayKey, goalProgress, useDaily } from "./daily";
import { buildWarmup, loadRange, saveRange, WARMUP_ID } from "./warmup";
import type { DuelResult } from "./duel";
import type { VocalProfile } from "./performance";
import type { ScoreSnapshot } from "./scoring";

export type Screen = "menu" | "artist" | "song" | "calibration" | "playing" | "results" | "studio";

export interface Settings {
  inputMode: "mic" | "debug";
  micDeviceId: string;
  gain: number;
  noiseGateDb: number;
  calibrated: boolean;
  autoSing: boolean;
  autoErrorCents: number;
  detuneCents: number;
  guideVolume: number;
  musicVolume: number;
  /** Réglage fin de la compensation de latence micro (ms), ajouté à l'estimation automatique. */
  latencyMs: number;
  /** Qualité graphique : "high" active le halo lumineux (bloom). */
  graphics: "high" | "low";
  /** Coach vocal : courts conseils pendant la chanson. */
  coach: boolean;
  /** Duel à deux : une ligne de paroles chacun son tour. */
  duel: boolean;
  duelNames: [string, string];
}

export interface GameResult extends ScoreSnapshot {
  songId: string;
  artistId: ArtistId;
  rank: string;
  breaths: number;
  isBest: boolean;
  previousBest: number | null;
  totalNotes: number;
  profile?: VocalProfile;
  /** Courbe chantée (temps, hauteur brute) sous-échantillonnée pour le graphique de fin. */
  trace?: { t: number; sung: number }[];
  /** Partie précédente sur la même chanson (pour mesurer la progression). */
  previousAttempt?: Attempt | null;
  /** Trophées débloqués par cette partie. */
  newTrophies?: string[];
  /** Partie en duel : résultats de chaque joueur. */
  duel?: DuelResult;
  /** Défi du jour réussi par cette partie : série de jours en cours. */
  dailyStreak?: number;
  /** Partie sur la chanson du jour sans réussir le défi : où en était le joueur. */
  dailyNear?: { got: number; need: number; text: string; unit: string };
}

const DEFAULT_SETTINGS: Settings = {
  inputMode: "mic",
  micDeviceId: "",
  gain: 1.5,
  noiseGateDb: -45,
  calibrated: false,
  autoSing: false,
  autoErrorCents: 18,
  detuneCents: 0,
  guideVolume: 0.35,
  musicVolume: 0.8,
  latencyMs: 0,
  graphics: "high",
  coach: true,
  duel: false,
  duelNames: ["Joueur 1", "Joueur 2"],
};

const SETTINGS_KEY = "stagevoice.settings";

function loadSettings(): Settings {
  try {
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "{}") as Partial<Settings>) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

interface GameStore {
  screen: Screen;
  /** Écran où revenir après la calibration. */
  calibrationReturn: Screen;
  artistId: ArtistId;
  songId: string;
  imported: Song[];
  /** Échauffement vocal, calé sur la dernière tessiture mesurée. */
  warmup: Song;
  bestScores: BestScores;
  settings: Settings;
  result: GameResult | null;
  /** Incrémenté à chaque partie pour réinitialiser la scène. */
  runId: number;

  go(screen: Screen): void;
  /** Recalcule l'échauffement d'après la dernière tessiture mesurée. */
  refreshWarmup(): void;
  openCalibration(returnTo: Screen): void;
  setArtist(id: ArtistId): void;
  setSong(id: string): void;
  updateSettings(p: Partial<Settings>): void;
  init(): Promise<void>;
  addSong(song: Song): Promise<void>;
  removeSong(id: string): Promise<void>;
  recordResult(r: Omit<GameResult, "isBest" | "previousBest" | "previousAttempt" | "newTrophies" | "dailyStreak" | "dailyNear">): Promise<void>;
  startRun(): void;
}

export const allSongs = (s: Pick<GameStore, "imported" | "warmup">): Song[] => [...DEMO_SONGS, s.warmup, ...s.imported];

export const useGame = create<GameStore>((set, get) => ({
  screen: "menu",
  calibrationReturn: "menu",
  artistId: "pop",
  songId: DEMO_SONGS[0].id,
  imported: [],
  warmup: buildWarmup(loadRange()),
  bestScores: {},
  settings: loadSettings(),
  result: null,
  runId: 0,

  go: (screen) => set({ screen }),
  openCalibration: (returnTo) => set({ screen: "calibration", calibrationReturn: returnTo }),
  setArtist: (artistId) => set({ artistId }),
  setSong: (songId) => set({ songId }),
  refreshWarmup: () => set({ warmup: buildWarmup(loadRange()) }),
  updateSettings: (p) => {
    const settings = { ...get().settings, ...p };
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    set({ settings });
  },
  init: async () => {
    const [imported, bestScores] = await Promise.all([loadLibrary(), loadScores()]);
    set({ imported, bestScores });
  },
  addSong: async (song) => {
    const imported = [...get().imported.filter((s) => s.id !== song.id), song];
    set({ imported, songId: song.id });
    await saveLibrary(imported);
  },
  removeSong: async (id) => {
    const song = get().imported.find((s) => s.id === id);
    const imported = get().imported.filter((s) => s.id !== id);
    set({ imported, songId: get().songId === id ? DEMO_SONGS[0].id : get().songId });
    await saveLibrary(imported);
    if (song?.audioFile) await deleteAudio(song.audioFile).catch(() => undefined);
  },
  recordResult: async (r) => {
    const prev = get().bestScores[r.songId];
    // Tessiture mesurée au micro sur une vraie chanson : l'échauffement suivant s'y calera.
    if (r.profile?.range && r.songId !== WARMUP_ID && !r.duel && get().settings.inputMode === "mic") saveRange(r.profile.range);
    // Un duel (deux voix) ne compte ni pour les records ni pour la progression individuelle,
    // et une partie à 0 point n'est pas un record.
    const isBest = !r.duel && r.score > 0 && (!prev || r.score > prev.score);
    const previousAttempt = r.duel
      ? null
      : pushAttempt(r.songId, {
          date: new Date().toISOString(),
          score: r.score,
          accuracy: r.accuracy,
          artistId: r.artistId,
          axes: r.profile?.axes.map((a) => a.value),
        });
    // Pas de trophée de performance quand c'est la voix simulée qui chante.
    const auto = get().settings.inputMode === "debug" && get().settings.autoSing;
    const newTrophies = auto
      ? []
      : useTrophies.getState().evaluate({
          snapshot: r,
          rank: r.rank,
          breaths: r.breaths,
          totalNotes: r.totalNotes,
          profile: r.profile,
          artistId: r.artistId,
          songId: r.songId,
          improvedBest: !r.duel && !!prev && r.score > prev.score,
          duel: !!r.duel,
          history: loadHistory(),
        });
    // Défi du jour : en solo, avec une vraie voix.
    const dailyStreak = auto || r.duel ? null : useDaily.getState().check({ songId: r.songId, snapshot: r, breaths: r.breaths });
    const today = challengeFor(dayKey());
    const dailyNear =
      !auto && !r.duel && dailyStreak === null && r.songId === today.songId && useDaily.getState().state.lastDone !== today.day
        ? { got: goalProgress(today, { snapshot: r, breaths: r.breaths }), need: today.value, text: today.text, unit: today.kind === "accuracy" ? "\u00a0%" : "" }
        : null;
    const result: GameResult = {
      ...r,
      isBest,
      previousBest: prev?.score ?? null,
      previousAttempt,
      newTrophies,
      ...(dailyStreak !== null ? { dailyStreak } : {}),
      ...(dailyNear ? { dailyNear } : {}),
    };
    if (isBest) {
      const bestScores = {
        ...get().bestScores,
        [r.songId]: { score: r.score, accuracy: r.accuracy, rank: r.rank, artistId: r.artistId, date: new Date().toISOString() },
      };
      set({ bestScores });
      await saveScores(bestScores);
    }
    set({ result, screen: "results" });
  },
  startRun: () => set({ runId: get().runId + 1, screen: "playing", result: null }),
}));
