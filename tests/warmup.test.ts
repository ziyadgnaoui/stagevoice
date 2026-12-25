import { describe, expect, it } from "vitest";
import { isSingable, songDuration } from "../src/data/types";
import { buildLyricLines } from "../src/data/lyrics";
import { buildWarmup, warmupRoot } from "../src/game/warmup";

describe("échauffement vocal", () => {
  it("une minute environ, notes dans l'ordre, sans chevauchement, des pauses pour respirer", () => {
    const song = buildWarmup(null);
    const d = songDuration(song);
    expect(d).toBeGreaterThan(45);
    expect(d).toBeLessThan(70);
    for (let i = 1; i < song.notes.length; i++) {
      expect(song.notes[i].start).toBeGreaterThanOrEqual(song.notes[i - 1].start + song.notes[i - 1].duration - 1e-6);
    }
    expect(song.notes.filter((n) => n.type === "rest").length).toBeGreaterThanOrEqual(6);
    expect(song.notes.filter(isSingable).every((n) => n.lyric.length > 0)).toBe(true);
    // Une ligne de paroles par exercice, accompagnement mesure par mesure jusqu'au bout.
    expect(buildLyricLines(song).length).toBe(7);
    expect(song.backing!.chords.length * 4 * (60 / song.bpm)).toBeGreaterThanOrEqual(d);
  });

  it("calé sur la tessiture : centre de la voix, jamais trop grave ni trop aigu", () => {
    expect(warmupRoot(null)).toBe(57);
    expect(warmupRoot([48, 64])).toBe(52);
    expect(warmupRoot([60, 79])).toBe(66);
    expect(warmupRoot([30, 40])).toBe(45);
    const song = buildWarmup([60, 79]);
    const sung = song.notes.filter(isSingable).map((n) => n.midi);
    expect(Math.min(...sung)).toBe(66);
    expect(Math.max(...sung)).toBe(66 + 2 + 12);
    expect(song.artist).toMatch(/calé sur ta voix/);
  });
});
