import { describe, expect, it } from "vitest";
import { DEMO_SONGS } from "../src/data/songs";
import { challengeFor, completeDay, currentStreak, dayKey, goalMet, goalProgress, previousDay, useDaily, type DailyState } from "../src/game/daily";
import type { ScoreSnapshot } from "../src/game/scoring";

const snap = (p: Partial<ScoreSnapshot>): ScoreSnapshot => ({
  score: 0,
  baseScore: 0,
  combo: 0,
  maxCombo: 0,
  multiplier: 1,
  hype: 0,
  counts: { perfect: 0, good: 0, ok: 0, miss: 0 },
  accuracy: 0,
  ...p,
});

describe("défi du jour", () => {
  it("le même jour donne le même défi, sur une chanson de démo", () => {
    const a = challengeFor("2026-12-25");
    expect(challengeFor("2026-12-25")).toEqual(a);
    expect(DEMO_SONGS.some((s) => s.id === a.songId)).toBe(true);
    expect(a.value).toBeGreaterThan(0);
    // Sur un mois, les défis varient (chansons et objectifs).
    const month = Array.from({ length: 31 }, (_, i) => challengeFor(`2027-01-${String(i + 1).padStart(2, "0")}`));
    expect(new Set(month.map((c) => c.songId)).size).toBeGreaterThan(1);
    expect(new Set(month.map((c) => c.kind)).size).toBeGreaterThan(2);
  });

  it("objectif rempli seulement sur la bonne chanson", () => {
    const c = { ...challengeFor("2026-12-25"), kind: "accuracy" as const, value: 75 };
    expect(goalMet(c, { songId: c.songId, snapshot: snap({ accuracy: 80 }), breaths: 0 })).toBe(true);
    expect(goalMet(c, { songId: c.songId, snapshot: snap({ accuracy: 70 }), breaths: 0 })).toBe(false);
    expect(goalMet(c, { songId: "autre", snapshot: snap({ accuracy: 99 }), breaths: 0 })).toBe(false);
    const combo = { ...c, kind: "combo" as const, value: 12 };
    expect(goalMet(combo, { songId: c.songId, snapshot: snap({ maxCombo: 12 }), breaths: 0 })).toBe(true);
    const breaths = { ...c, kind: "breaths" as const, value: 4 };
    expect(goalMet(breaths, { songId: c.songId, snapshot: snap({}), breaths: 3 })).toBe(false);
  });

  it("progression vers l'objectif, dans l'unité de l'objectif", () => {
    const c = challengeFor("2026-12-25");
    const r = { snapshot: snap({ accuracy: 68.7, maxCombo: 9, counts: { perfect: 12, good: 3, ok: 1, miss: 4 } }), breaths: 2 };
    expect(goalProgress({ ...c, kind: "accuracy" }, r)).toBe(68);
    expect(goalProgress({ ...c, kind: "combo" }, r)).toBe(9);
    expect(goalProgress({ ...c, kind: "perfect" }, r)).toBe(12);
    expect(goalProgress({ ...c, kind: "breaths" }, r)).toBe(2);
  });

  it("série : jours consécutifs, jour manqué, même jour", () => {
    expect(previousDay("2027-03-01")).toBe("2027-02-28");
    expect(previousDay("2027-01-01")).toBe("2026-12-31");
    let s: DailyState = { lastDone: null, streak: 0, best: 0 };
    s = completeDay(s, "2026-12-24");
    s = completeDay(s, "2026-12-25");
    expect(s).toEqual({ lastDone: "2026-12-25", streak: 2, best: 2 });
    expect(completeDay(s, "2026-12-25")).toBe(s);
    expect(currentStreak(s, "2026-12-26")).toBe(2);
    expect(currentStreak(s, "2026-12-27")).toBe(0);
    s = completeDay(s, "2026-12-28");
    expect(s).toEqual({ lastDone: "2026-12-28", streak: 1, best: 2 });
  });

  it("une partie qui remplit le défi le valide une seule fois par jour", () => {
    const day = new Date(2026, 11, 25, 20, 0);
    const c = challengeFor(dayKey(day));
    const great = snap({ accuracy: 100, maxCombo: 999, counts: { perfect: 999, good: 0, ok: 0, miss: 0 } });
    const check = useDaily.getState().check;
    expect(check({ songId: "autre-chanson", snapshot: great, breaths: 99 }, day)).toBeNull();
    expect(check({ songId: c.songId, snapshot: snap({}), breaths: 0 }, day)).toBeNull();
    expect(check({ songId: c.songId, snapshot: great, breaths: 99 }, day)).toBe(1);
    expect(check({ songId: c.songId, snapshot: great, breaths: 99 }, day)).toBeNull();
    expect(check({ songId: challengeFor("2026-12-26").songId, snapshot: great, breaths: 99 }, new Date(2026, 11, 26, 9, 0))).toBe(2);
  });

  it("date locale au format AAAA-MM-JJ", () => {
    expect(dayKey(new Date(2026, 11, 5, 23, 30))).toBe("2026-12-05");
  });
});
