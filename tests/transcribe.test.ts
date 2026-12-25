import { describe, expect, it } from "vitest";
import { parseUltraStar } from "../src/data/parsers";
import { DEMO_SONGS } from "../src/data/songs";
import { isSingable } from "../src/data/types";
import { alignLyrics } from "../src/transcribe/align";
import { FFT, median, slidingMedian } from "../src/transcribe/dsp";
import type { DraftNote } from "../src/transcribe/notes";
import { toSong, transcribe } from "../src/transcribe/pipeline";
import { ANALYSIS_SR } from "../src/transcribe/spectrum";
import { parseLyrics, syllabifyWord } from "../src/transcribe/syllables";
import { songToUltraStar } from "../src/transcribe/ultrastar";
import { mix, noteScore, renderBacking, renderVoice, rms } from "./helpers/singer";

const SR = ANALYSIS_SR;
const DUR = 40;

describe("briques DSP", () => {
  it("FFT : un sinus tombe dans la bonne case", () => {
    const n = 1024;
    const fft = new FFT(n);
    const re = new Float64Array(n);
    const im = new Float64Array(n);
    for (let i = 0; i < n; i++) re[i] = Math.sin((2 * Math.PI * 37 * i) / n);
    fft.transform(re, im);
    let best = 0;
    for (let k = 1; k < n / 2; k++) if (Math.hypot(re[k], im[k]) > Math.hypot(re[best], im[best])) best = k;
    expect(best).toBe(37);
    expect(Math.hypot(re[37], im[37])).toBeCloseTo(n / 2, 6);
  });

  it("médiane glissante = médiane naïve", () => {
    const src = Float32Array.from({ length: 200 }, (_, i) => Math.sin(i * 1.7) * 10 + (i % 7));
    const out = new Float32Array(200);
    slidingMedian(src, 0, out, 0, 1, 200, 9, new Float64Array(9), new Float64Array(9));
    for (let i = 0; i < 200; i++) {
      const win = [];
      for (let k = -4; k <= 4; k++) win.push(src[Math.min(199, Math.max(0, i + k))]);
      expect(out[i]).toBe(median(win));
    }
  });
});

/** Partition de référence (40 premières secondes) d'une chanson de démo. */
function reference(i: number) {
  return DEMO_SONGS[i].notes.filter((n) => isSingable(n) && n.start + n.duration < DUR - 0.5);
}

describe("transcription audio -> partition (non-régression)", () => {
  // Mesuré au moment de l'écriture : voix seule F = 0,99–1,00 ; mix complet F = 0,85–0,89.
  for (const i of [0, 1, 2]) {
    const song = DEMO_SONGS[i];
    it(`voix isolée — ${song.title} : ≥ 95 % des notes retrouvées`, () => {
      const ref = reference(i);
      const voice = renderVoice(ref, SR, DUR, { seed: 11 + i });
      const r = transcribe({ voice: { left: voice, right: null, sampleRate: SR } }, { isolated: true, lyrics: "", snap: false });
      const s = noteScore(ref, r.notes);
      expect(s.f1).toBeGreaterThanOrEqual(0.95);
      expect(s.onsetError).toBeLessThan(0.04);
    }, 30000);

    it(`mix stéréo complet — ${song.title} : F-mesure ≥ 0,78 et tempo exact`, () => {
      const ref = reference(i);
      const voice = renderVoice(ref, SR, DUR, { seed: 11 + i });
      const back = renderBacking(song.bpm, song.backing!.chords, SR, DUR);
      const m = mix(voice, back, SR, (rms(back.left) / rms(voice)) * 0.9);
      const r = transcribe({ voice: { left: m.left, right: m.right, sampleRate: SR } }, { isolated: false, lyrics: "", snap: false });
      const s = noteScore(ref, r.notes);
      expect(s.f1).toBeGreaterThanOrEqual(0.78);
      expect(Math.abs(r.bpm - song.bpm) / song.bpm).toBeLessThan(0.015);
    }, 30000);
  }

  it("chanteur désaccordé de 30 cents : accordage estimé et notes justes", () => {
    const ref = reference(0);
    const voice = renderVoice(ref, SR, DUR, { seed: 3, detune: 30 });
    const r = transcribe({ voice: { left: voice, right: null, sampleRate: SR } }, { isolated: true, lyrics: "", snap: false });
    expect(Math.abs(r.tuningCents - 30)).toBeLessThan(12);
    expect(noteScore(ref, r.notes).f1).toBeGreaterThanOrEqual(0.95);
  }, 30000);

  it("signal silencieux : aucune note, pas de plantage", () => {
    const r = transcribe({ voice: { left: new Float32Array(SR * 5), right: null, sampleRate: SR } }, { isolated: true, lyrics: "", snap: true });
    expect(r.notes.length).toBe(0);
  });

  it("autre fréquence d'échantillonnage (44,1 kHz) : rééchantillonnage automatique", () => {
    const ref = reference(1).filter((n) => n.start < 15);
    const voice = renderVoice(ref, 44100, 16, { seed: 2 });
    const r = transcribe({ voice: { left: voice, right: null, sampleRate: 44100 } }, { isolated: true, lyrics: "", snap: false });
    expect(noteScore(ref, r.notes).f1).toBeGreaterThanOrEqual(0.9);
  }, 30000);
});

describe("syllabes", () => {
  const cases: [string, string[]][] = [
    ["chanter", ["chan", "ter"]],
    ["lumière", ["lu", "mière"]],
    ["étoile", ["é", "toile"]],
    ["nuit", ["nuit"]],
    ["aujourd'hui", ["au", "jour", "d'hui"]],
    ["l'amour", ["l'a", "mour"]],
    ["pourquoi", ["pour", "quoi"]],
    ["comprendre", ["com", "prendre"]],
    ["réalité", ["ré", "a", "li", "té"]],
    ["Aïcha", ["A", "ï", "cha"]],
    ["payer", ["pa", "yer"]],
    ["beautiful", ["beau", "ti", "ful"]],
  ];
  for (const [w, exp] of cases) it(`${w} -> ${exp.join("-")}`, () => expect(syllabifyWord(w)).toEqual(exp));

  it("lignes, mots, ponctuation et repères ignorés", () => {
    const s = parseLyrics("[Refrain]\nJe t'aime, encore !\n\nPeut-être demain (x2)");
    expect(s.map((x) => x.text)).toEqual(["Je", "t'aime,", "en", "core !", "Peut-", "être", "de", "main"]);
    expect(s.find((x) => x.text === "être")?.wordStart).toBe(false);
    expect(s.filter((x) => x.lineStart).length).toBe(2);
    expect(s[0]).toMatchObject({ text: "Je", wordStart: true, lineStart: true });
    expect(s.some((x) => x.text === "(x2)")).toBe(false);
    expect(s.some((x) => x.text.includes("Refrain"))).toBe(false);
  });
});

describe("alignement paroles / notes", () => {
  const note = (start: number, end: number, midi = 60, conf = 0.8): DraftNote => ({ start, end, midi, pitch: midi, conf });

  it("une syllabe par note, lignes calées sur les silences", () => {
    const notes = [note(0, 0.4), note(0.4, 0.8, 62), note(0.8, 1.2, 64), note(2.5, 2.9), note(2.9, 3.3, 62)];
    const { notes: out, stats } = alignLyrics(notes, parseLyrics("la vie est\nbel le"));
    expect(out.map((n) => n.lyric)).toEqual(["la", "vie", "est", "bel", "le"]);
    expect(out[3].newLine).toBe(true);
    expect(stats.unplaced).toBe(0);
  });

  it("plus de notes que de syllabes : mélismes", () => {
    const notes = [note(0, 0.3, 60), note(0.3, 0.6, 62), note(0.6, 0.9, 64), note(0.9, 1.4, 65)];
    const { notes: out } = alignLyrics(notes, parseLyrics("oh oui"));
    expect(out.filter((n) => n.lyric === "~").length).toBe(2);
    expect(out[0].lyric).toBe("oh");
  });

  it("plus de syllabes que de notes : notes longues partagées", () => {
    const notes = [note(0, 1.2, 60), note(1.2, 1.6, 62)];
    const { notes: out, stats } = alignLyrics(notes, parseLyrics("ma chanson"));
    expect(out.length).toBe(3);
    expect(stats.splits).toBe(1);
    expect(out.map((n) => n.lyric)).toEqual(["ma", "chan", "~son"]);
  });
});

describe("export UltraStar", () => {
  it("aller-retour export -> import : mêmes notes, mêmes paroles", () => {
    const src = DEMO_SONGS[1];
    const notes = src.notes
      .filter(isSingable)
      .map((n) => ({ start: n.start, end: n.start + n.duration, midi: n.midi, pitch: n.midi, conf: 1, lyric: n.lyric, newLine: n.newLine, type: n.type }));
    const song = toSong(notes, { id: "x", title: "Essai", artist: "Moi", bpm: src.bpm, beatOffset: 0 });
    const txt = songToUltraStar(song, "essai.mp3");
    expect(txt).toContain("#MP3:essai.mp3");
    const back = parseUltraStar(txt).song;
    expect(back.notes.length).toBe(song.notes.length);
    const beat = 60 / (src.bpm * 2 * 4);
    back.notes.forEach((n, k) => {
      expect(Math.abs(n.start - song.notes[k].start)).toBeLessThanOrEqual(beat / 2 + 1e-6);
      expect(n.midi).toBe(song.notes[k].midi);
      expect(n.lyric.replace(/^~/, "")).toBe(song.notes[k].lyric.replace(/^~/, ""));
    });
  });
});
