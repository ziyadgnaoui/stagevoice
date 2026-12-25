import { describe, expect, it } from "vitest";
import type { VoiceSample } from "../src/audio/voice";
import { DEMO_SONGS } from "../src/data/songs";
import { ScoreEngine } from "../src/game/scoring";

const silent: VoiceSample = { db: -90, aboveGate: false, midi: null, clarity: 0 };
const sing = (midi: number): VoiceSample => ({ db: -20, aboveGate: true, midi, clarity: 0.95 });

function run(engine: ScoreEngine, voiceAt: (t: number, target: number | null) => VoiceSample) {
  const dt = 1 / 60;
  const end = engine.notes.reduce((m, n) => Math.max(m, n.start + n.duration), 0) + 0.5;
  for (let t = 0; t < end; t += dt) {
    const idx = engine.notes.findIndex((n) => n.midi >= 0 && t >= n.start && t < n.start + n.duration);
    engine.update(t, dt, voiceAt(t, idx >= 0 ? engine.notes[idx].midi : null));
  }
  engine.finish();
  return engine.snapshot();
}

describe("ScoreEngine", () => {
  const song = DEMO_SONGS[0];
  it("score parfait : précision ~100 %, combo max, hype au maximum", () => {
    const engine = new ScoreEngine(song);
    const s = run(engine, (_t, target) => (target === null ? silent : sing(target - 12)));
    expect(engine.breaths).toBeGreaterThanOrEqual(8);
    expect(s.accuracy).toBeGreaterThan(99);
    expect(s.counts.miss).toBe(0);
    expect(s.maxCombo).toBe(song.notes.filter((n) => n.midi >= 0).length);
    expect(s.hype).toBeGreaterThan(0.95);
    expect(s.score).toBeGreaterThan(s.baseScore * 3);
  });
  it("silence total : 0 point mais pas de pénalité pendant les pauses", () => {
    const engine = new ScoreEngine(song);
    const s = run(engine, () => silent);
    expect(s.baseScore).toBe(0);
    // Se taire ne compte pas comme « respirer entre les phrases » (ni bonus ni défi du jour).
    expect(engine.breaths).toBe(0);
    expect(s.score).toBe(0);
    expect(s.counts.miss).toBe(song.notes.filter((n) => n.midi >= 0).length);
    expect(s.combo).toBe(0);
  });
  it("chanter un demi-ton à côté : tout faux, la hype s'effondre", () => {
    const s = run(new ScoreEngine(song), (_t, target) => (target === null ? silent : sing(target + 1)));
    expect(s.accuracy).toBeLessThan(15);
    expect(s.hype).toBe(0);
  });
  it("40 cents d'écart = palier Juste (70 %)", () => {
    const s = run(new ScoreEngine(song), (_t, target) => (target === null ? silent : sing(target + 0.4)));
    expect(s.accuracy).toBeGreaterThan(65);
    expect(s.accuracy).toBeLessThan(75);
  });
  it("respiration propre récompensée, bruit pendant les pauses non pénalisé", () => {
    const clean = new ScoreEngine(song);
    run(clean, (_t, target) => (target === null ? silent : sing(target)));
    const noisy = new ScoreEngine(song);
    const s = run(noisy, (_t, target) => (target === null ? { ...silent, aboveGate: true, db: -30 } : sing(target)));
    expect(clean.breaths).toBeGreaterThan(5);
    expect(noisy.breaths).toBe(0);
    expect(s.accuracy).toBeGreaterThan(99);
  });
  it("voix juste mais en retard de 80 ms (latence) : aucune note ratée", () => {
    const hard = DEMO_SONGS[2];
    const e = new ScoreEngine(hard);
    const dt = 1 / 60;
    const end = hard.notes.reduce((m, n) => Math.max(m, n.start + n.duration), 0) + 1;
    for (let t = 0; t < end; t += dt) {
      const n = hard.notes.find((x) => x.midi >= 0 && t - 0.08 >= x.start && t - 0.08 < x.start + x.duration);
      e.update(t, dt, n ? sing(n.midi) : silent);
    }
    e.finish();
    expect(e.counts.miss).toBe(0);
    expect(e.accuracy).toBeGreaterThan(80);
  });
});
