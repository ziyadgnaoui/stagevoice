import { describe, expect, it } from "vitest";
import { freqToMidi, gradeFromCents, midiToFreq, noteName, pitchClassDiffCents } from "../src/audio/pitchMath";
import { YinDetector } from "../src/audio/yin";

describe("comparateur modulo 12", () => {
  it("considère C3 et C5 justes pour une cible C4", () => {
    expect(pitchClassDiffCents(48, 60)).toBeCloseTo(0);
    expect(pitchClassDiffCents(72, 60)).toBeCloseTo(0);
  });
  it("prend l'écart minimal sur le cercle des demi-tons", () => {
    expect(pitchClassDiffCents(71, 60)).toBeCloseTo(-100); // B est 1 demi-ton sous C
    expect(pitchClassDiffCents(61, 60)).toBeCloseTo(100);
    expect(Math.abs(pitchClassDiffCents(66, 60))).toBeCloseTo(600);
    expect(pitchClassDiffCents(60.2, 72)).toBeCloseTo(20);
  });
  it("applique les seuils de justesse", () => {
    expect(gradeFromCents(25)).toBe("perfect");
    expect(gradeFromCents(-26)).toBe("good");
    expect(gradeFromCents(50)).toBe("good");
    expect(gradeFromCents(85)).toBe("ok");
    expect(gradeFromCents(-86)).toBe("miss");
  });
  it("convertit fréquences et noms", () => {
    expect(freqToMidi(440)).toBeCloseTo(69);
    expect(midiToFreq(60)).toBeCloseTo(261.63, 1);
    expect(noteName(61)).toBe("C#");
    expect(noteName(60, true)).toBe("C4");
  });
});

describe("YIN", () => {
  const sr = 48000;
  const make = (freq: number, harmonics = true) => {
    const buf = new Float32Array(2048);
    for (let i = 0; i < buf.length; i++) {
      const ph = (2 * Math.PI * freq * i) / sr;
      buf[i] = 0.5 * Math.sin(ph) + (harmonics ? 0.3 * Math.sin(2 * ph) + 0.15 * Math.sin(3 * ph) : 0);
    }
    return buf;
  };
  const yin = new YinDetector(2048);
  for (const f of [98, 196, 261.63, 440, 659.25, 880]) {
    it(`détecte ${f} Hz à moins de 5 cents`, () => {
      const r = yin.detect(make(f), sr);
      expect(r).not.toBeNull();
      expect(Math.abs(1200 * Math.log2(r!.freq / f))).toBeLessThan(5);
    });
  }
  it("rejette le bruit blanc", () => {
    const buf = new Float32Array(2048).map(() => Math.random() * 2 - 1);
    const r = yin.detect(buf, sr);
    expect(r === null || r.clarity < 0.8).toBe(true);
  });
});
