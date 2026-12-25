import { describe, expect, it } from "vitest";
import { transcribe } from "../src/transcribe/pipeline";
import { ANALYSIS_SR } from "../src/transcribe/spectrum";
import { parseLyrics } from "../src/transcribe/syllables";
import { mix, onsetScore, rapVerse, renderBacking, renderRap, rms, type RefNote } from "./helpers/singer";

const SR = ANALYSIS_SR;
const WORDS = ["yo", "ça", "va", "on", "fait", "tout", "pour", "toi", "moi", "nous", "sans", "bruit", "la", "nuit", "flow", "chaud"];

/** Paroles d'un couplet : une ligne par phrase, un mot d'une syllabe par syllabe chantée. */
function lyricsFor(ref: RefNote[]): string {
  const lines: string[][] = [[]];
  ref.forEach((r, i) => {
    if (i > 0 && r.start - (ref[i - 1].start + ref[i - 1].duration) > 0.3) lines.push([]);
    lines[lines.length - 1].push(WORDS[i % WORDS.length]);
  });
  return lines.map((l) => l.join(" ")).join("\n");
}

describe("mode rap : syllabes jugées sur le rythme", () => {
  // Mesuré à l'écriture : voix seule F = 1,00 ; mix F = 0,95–0,98 (mode chant : 0,72–0,80).
  for (const seed of [11, 12]) {
    const ref = rapVerse(seed, 6);
    const dur = ref[ref.length - 1].start + 2;
    const voice = renderRap(ref, SR, dur, seed);

    it(`voix seule (couplet ${seed}) : ≥ 95 % des syllabes placées, notes libres`, () => {
      const r = transcribe({ voice: { left: voice, right: null, sampleRate: SR } }, { isolated: true, lyrics: "", snap: false, style: "rap" });
      const s = onsetScore(ref, r.notes);
      expect(s.f1).toBeGreaterThanOrEqual(0.95);
      expect(s.onsetError).toBeLessThan(0.04);
      expect(r.notes.every((n) => n.type === "freestyle")).toBe(true);
    }, 30000);

    it(`morceau complet (couplet ${seed}) : F-mesure ≥ 0,85 et meilleure qu'en mode chant`, () => {
      const back = renderBacking(92, [[45, 48, 52], [41, 45, 48], [43, 47, 50], [40, 43, 47]], SR, dur);
      const m = mix(voice, back, SR, (rms(back.left) / rms(voice)) * 0.9);
      const input = { voice: { left: m.left, right: m.right, sampleRate: SR } };
      const rap = onsetScore(ref, transcribe(input, { isolated: false, lyrics: "", snap: false, style: "rap" }).notes);
      const sung = onsetScore(ref, transcribe(input, { isolated: false, lyrics: "", snap: false }).notes);
      expect(rap.f1).toBeGreaterThanOrEqual(0.85);
      expect(rap.f1).toBeGreaterThan(sung.f1);
    }, 60000);
  }

  it("paroles calées syllabe par syllabe sur le flow", () => {
    const ref = rapVerse(13, 5);
    const lyrics = lyricsFor(ref);
    expect(parseLyrics(lyrics).length).toBe(ref.length);
    const voice = renderRap(ref, SR, ref[ref.length - 1].start + 2, 13);
    const r = transcribe({ voice: { left: voice, right: null, sampleRate: SR } }, { isolated: true, lyrics, snap: false, style: "rap" });
    const words = lyrics.split(/\s+/);
    let placed = 0;
    ref.forEach((syl, i) => {
      const n = r.notes.find((x) => x.lyric.replace("~", "") === words[i] && Math.abs(x.start - syl.start) <= 0.1);
      if (n) placed++;
    });
    expect(placed / ref.length).toBeGreaterThanOrEqual(0.9);
    expect(r.notes.filter((n) => n.newLine).length).toBe(lyrics.split("\n").length - 1);
  }, 30000);
});
