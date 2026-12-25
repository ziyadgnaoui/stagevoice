import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ArtistId } from "../src/game/artists";
import type { Attempt, TrophyContext } from "../src/game/progress";

// localStorage minimal en mémoire (les tests tournent sous Node).
const mem = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
});

const { pushAttempt, loadHistory, useTrophies, TROPHIES } =
  await import("../src/game/progress");
const { DEMO_SONGS } = await import("../src/data/songs");

const axes = (accuracy: number, expressivity: number) => [
  { key: "accuracy", label: "Justesse", value: accuracy },
  { key: "stability", label: "Stabilité", value: 70 },
  { key: "rhythm", label: "Rythme", value: 70 },
  { key: "breath", label: "Souffle", value: 70 },
  { key: "endurance", label: "Endurance", value: 70 },
  { key: "expressivity", label: "Expressivité", value: expressivity },
];

describe("progression et trophées", () => {
  beforeEach(() => {
    mem.clear();
    useTrophies.setState({ unlocked: {}, fresh: [] });
  });

  it("garde l'historique par chanson et renvoie la partie précédente", () => {
    const a = {
      date: "2026-12-25",
      score: 1000,
      accuracy: 50,
      artistId: "pop" as const,
      axes: [1, 2, 3, 4, 5, 6],
    };
    expect(pushAttempt("s1", a)).toBeNull();
    expect(pushAttempt("s1", { ...a, score: 2000 })?.score).toBe(1000);
    for (let i = 0; i < 20; i++) pushAttempt("s1", { ...a, score: i });
    expect(loadHistory().s1.length).toBe(12);
    expect(loadHistory().s2).toBeUndefined();
  });

  it("débloque une seule fois une première partie modeste", () => {
    const ctx: TrophyContext = {
      snapshot: {
        score: 900,
        baseScore: 900,
        combo: 0,
        maxCombo: 3,
        multiplier: 1,
        hype: 0.3,
        counts: { perfect: 1, good: 2, ok: 3, miss: 9 },
        accuracy: 30,
      },
      rank: "D",
      breaths: 1,
      totalNotes: 15,
      profile: { axes: axes(40, 0) } as never,
      artistId: "pop" as const,
      songId: "x",
      improvedBest: false,
      history: {},
    };
    expect(useTrophies.getState().evaluate(ctx)).toEqual(["first-show"]);
    expect(useTrophies.getState().evaluate(ctx)).toEqual([]);
  });

  it("récompense une prestation brillante", () => {
    const artists: ArtistId[] = ["rock", "pop", "soul"];
    const history: Record<string, Attempt[]> = Object.fromEntries(
      DEMO_SONGS.map((s, i) => [
        s.id,
        [{ date: "d", score: 1, accuracy: 1, artistId: artists[i] }],
      ]),
    );
    history.other = [
      { date: "d", score: 1, accuracy: 1, artistId: "electro" },
      { date: "d", score: 1, accuracy: 1, artistId: "folk" },
    ];
    const ctx: TrophyContext = {
      snapshot: {
        score: 9e4,
        baseScore: 9e4,
        combo: 40,
        maxCombo: 40,
        multiplier: 4,
        hype: 0.95,
        counts: { perfect: 30, good: 10, ok: 0, miss: 0 },
        accuracy: 95,
      },
      rank: "S",
      breaths: 9,
      totalNotes: 40,
      profile: { axes: axes(96, 72) } as never,
      artistId: "soul",
      songId: DEMO_SONGS[0].id,
      improvedBest: true,
      history,
    };
    const won = useTrophies.getState().evaluate(ctx);
    // Tous les trophées automatiques, sauf celui du duel qui demande une partie à deux.
    const automatic = TROPHIES.filter((t) => t.check && t.id !== "duel").map((t) => t.id);
    expect(won.sort()).toEqual(automatic.sort());
    expect(useTrophies.getState().fresh.length).toBe(automatic.length);
    expect(useTrophies.getState().evaluate({ ...ctx, duel: true })).toEqual(["duel"]);
  });

  it("débloque les trophées liés aux événements (Studio, réécoute…)", () => {
    expect(useTrophies.getState().unlock("composer")).toBe(true);
    expect(useTrophies.getState().unlock("composer")).toBe(false);
    expect(useTrophies.getState().unlock("inconnu")).toBe(false);
    expect(JSON.parse(mem.get("stagevoice.trophies")!)).toHaveProperty(
      "composer",
    );
  });
});
