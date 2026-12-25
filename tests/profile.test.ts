import { describe, expect, it } from "vitest";
import { DEMO_SONGS } from "../src/data/songs";
import { isSingable } from "../src/data/types";
import { computeProfile, type PerfFrame } from "../src/game/performance";

/** Simule une prestation : hauteur = note visée + écart + vibrato, retard d'attaque optionnel. */
function perform(opts: { offsetCents?: number; vibrato?: number; delay?: number; octave?: number }) {
  const song = DEMO_SONGS[0];
  const notes = song.notes.filter(isSingable);
  const frames: PerfFrame[] = [];
  const end = notes[notes.length - 1].start + notes[notes.length - 1].duration;
  for (let t = 0; t < end; t += 1 / 60) {
    const n = notes.find((x) => t >= x.start && t < x.start + x.duration);
    const sungNote = notes.find((x) => t >= x.start + (opts.delay ?? 0) && t < x.start + x.duration);
    const vib = (opts.vibrato ?? 0) * Math.sin(2 * Math.PI * 5.5 * t);
    const sung = sungNote ? sungNote.midi + (opts.octave ?? 0) * 12 + ((opts.offsetCents ?? 0) + vib) / 100 : NaN;
    frames.push({ t, sung, target: n ? n.midi : NaN });
  }
  return computeProfile(song.notes, frames, 10);
}

describe("profil vocal", () => {
  it("voix juste avec vibrato : justesse et expressivité élevées, pas de biais", () => {
    const p = perform({ vibrato: 30 });
    const ax = Object.fromEntries(p.axes.map((a) => [a.key, a.value]));
    expect(ax.accuracy).toBeGreaterThan(95);
    expect(ax.expressivity).toBeGreaterThan(60);
    expect(p.vibratoRate).toBeGreaterThan(4.5);
    expect(Math.abs(p.biasCents)).toBeLessThan(5);
  });

  it("voix trop basse de 30 cents : biais mesuré et conseil adapté", () => {
    const p = perform({ offsetCents: -30 });
    expect(p.biasCents).toBeLessThan(-25);
    expect(p.tips.some((t) => t.includes("trop bas"))).toBe(true);
  });

  it("attaques en retard de 150 ms : rythme faible et conseil de latence", () => {
    const p = perform({ delay: 0.15 });
    expect(p.timingMs).toBeGreaterThan(120);
    expect(p.tips.some((t) => t.includes("retard"))).toBe(true);
  });

  it("chanter une octave plus bas : justesse intacte, tessiture et type de voix décalés", () => {
    const high = perform({});
    const low = perform({ octave: -1 });
    expect(low.axes[0].value).toBeGreaterThan(95);
    expect(low.range![0]).toBe(high.range![0] - 12);
    expect(low.voiceType).not.toBe(high.voiceType);
  });

  it("aucune voix : conseil de vérifier le micro, pas de plantage", () => {
    const p = computeProfile(DEMO_SONGS[0].notes, [], 0);
    expect(p.tips[0]).toContain("micro");
    expect(p.range).toBeNull();
  });
});
