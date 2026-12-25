import { describe, expect, it } from "vitest";
import { dictationToNotes, type DictationSample } from "../src/studio/dictation";

/** Relevés simulés d'un micro à ~60 Hz : notes chantées avec vibrato et petites erreurs. */
function sing(notes: { midi: number; start: number; dur: number }[], from = 10, rate = 60, jitter = 0): DictationSample[] {
  const out: DictationSample[] = [];
  const end = Math.max(...notes.map((n) => n.start + n.dur)) + 0.3;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let t = from; t < end; t += 1 / rate + jitter * rnd()) {
    const n = notes.find((x) => t >= x.start && t < x.start + x.dur);
    out.push({ t, midi: n ? n.midi + 0.3 * Math.sin(2 * Math.PI * 5.5 * t) + 0.05 * rnd() : null, db: n ? -25 : -70 });
  }
  return out;
}

describe("dictée vocale", () => {
  it("retrouve les notes chantées, leur hauteur et leur durée", () => {
    const melody = [57, 60, 64, 60, 62, 65, 64, 60].map((midi, i) => ({ midi, start: 10.2 + i * 0.75, dur: 0.6 }));
    const notes = dictationToNotes(sing(melody, 10, 60, 0.002));
    expect(notes.map((n) => n.midi)).toEqual(melody.map((m) => m.midi));
    notes.forEach((n, i) => {
      expect(Math.abs(n.start - melody[i].start)).toBeLessThan(0.05);
      expect(Math.abs(n.end - n.start - melody[i].dur)).toBeLessThan(0.08);
    });
  });

  it("supporte une machine lente (relevés espacés de 90 ms)", () => {
    const melody = [60, 64, 67, 64].map((midi, i) => ({ midi, start: 2 + i * 0.75, dur: 0.6 }));
    const notes = dictationToNotes(sing(melody, 1.8, 11));
    expect(notes.map((n) => n.midi)).toEqual(melody.map((m) => m.midi));
  });

  it("sépare deux syllabes de même hauteur séparées par un court silence", () => {
    const melody = [
      { midi: 62, start: 1, dur: 0.4 },
      { midi: 62, start: 1.5, dur: 0.4 },
    ];
    expect(dictationToNotes(sing(melody, 0.8)).length).toBe(2);
  });

  it("ne renvoie rien sans voix", () => {
    expect(dictationToNotes(sing([{ midi: 60, start: 50, dur: 0.01 }], 0))).toEqual([]);
    expect(dictationToNotes([])).toEqual([]);
  });
});
