import { describe, expect, it } from "vitest";
import type { Song, SongNote } from "../src/data/types";
import { cleanName, DuelTally, duelParts } from "../src/game/duel";
import type { NoteVerdict } from "../src/game/scoring";

function song(): Song {
  const notes: SongNote[] = [];
  for (let line = 0; line < 4; line++)
    for (let k = 0; k < 3; k++)
      notes.push({ start: line * 4 + k, duration: k === 2 ? 1 : 0.5, midi: 60 + k, lyric: "la", type: "normal", ...(k === 0 && line > 0 ? { newLine: true } : {}) });
  notes.splice(6, 0, { start: 7.5, duration: 0.3, midi: -1, lyric: "", type: "rest" });
  return { id: "t", title: "T", artist: "A", bpm: 120, difficulty: "easy", notes };
}

const verdict = (noteIdx: number, grade: NoteVerdict["grade"], fraction: number, points: number): NoteVerdict => ({ noteIdx, grade, fraction, points, at: 0 });

describe("duel à deux", () => {
  it("une ligne de paroles sur deux pour chaque joueur, silences exclus", () => {
    expect(Array.from(duelParts(song()))).toEqual([0, 0, 0, 1, 1, 1, -1, 0, 0, 0, 1, 1, 1]);
  });

  it("points, justesse pondérée par la durée et vainqueur", () => {
    const s = song();
    const d = new DuelTally(s, duelParts(s), ["Léa", "Max"]);
    d.add(verdict(0, "perfect", 1, 500));
    d.add(verdict(2, "good", 0.5, 300)); // note de 1 s, chantée à moitié
    d.add(verdict(3, "miss", 0, 0));
    d.add(verdict(5, "perfect", 1, 900));
    d.add(verdict(6, "perfect", 1, 999)); // silence : ignoré
    expect(d.scores()).toEqual([800, 900]);
    const r = d.result();
    expect(r.winner).toBe(1);
    // Léa : (1 × 0,5 s + 0,5 × 1 s) sur 4 s de notes = 25 %
    expect(r.players[0].accuracy).toBeCloseTo(25, 5);
    expect(r.players[0]).toMatchObject({ name: "Léa", perfect: 1, miss: 0, notes: 6 });
    expect(r.players[1]).toMatchObject({ name: "Max", perfect: 1, miss: 1, notes: 6 });
  });

  it("égalité et noms nettoyés", () => {
    const s = song();
    const d = new DuelTally(s, duelParts(s), ["A", "B"]);
    expect(d.result().winner).toBe(-1);
    expect(cleanName("   ", "Joueur 1")).toBe("Joueur 1");
    expect(cleanName("  Léa   la  star  ", "x")).toBe("Léa la star");
    expect(cleanName("Un nom vraiment beaucoup trop long", "x")).toHaveLength(16);
  });
});
