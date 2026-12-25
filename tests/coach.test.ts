import { describe, expect, it } from "vitest";
import type { SongNote } from "../src/data/types";
import { VocalCoach, type CoachHintId } from "../src/game/coach";

/** Phrase longue (3 → 10 s, notes de 0,5 s), pause, note longue (12 → 13,6 s), puis phrase courte. */
function notes(): SongNote[] {
  const out: SongNote[] = [];
  for (let k = 0; k < 14; k++) out.push({ start: 3 + k * 0.5, duration: 0.5, midi: 60 + (k % 5), lyric: "la", type: "normal" });
  out.push({ start: 12, duration: 1.6, midi: 64, lyric: "oh", type: "normal" });
  for (let k = 0; k < 6; k++) out.push({ start: 15 + k * 0.5, duration: 0.5, midi: 62, lyric: "la", type: "normal" });
  return out;
}

/** Joue la chanson à 60 images/s ; `voice` donne la hauteur chantée (ou null = silence) pour une note. */
function run(voice: (n: SongNote, t: number) => number | null, until = 19, fps = 60) {
  const ns = notes();
  const coach = new VocalCoach(ns);
  const hints: { t: number; id: CoachHintId }[] = [];
  for (let t = 0; t < until; t += 1 / fps) {
    const note = ns.find((n) => t >= n.start && t < n.start + n.duration) ?? null;
    const sung = note ? voice(note, t) : null;
    const h = coach.update({ t, note, sung, voiced: sung !== null });
    if (h) hints.push({ t, id: h.id });
  }
  return hints;
}

describe("coach vocal en direct", () => {
  it("chanteur trop bas : conseille de monter, jamais de descendre", () => {
    const hints = run((n) => n.midi - 0.6);
    const higher = hints.filter((h) => h.id === "higher");
    expect(higher.length).toBeGreaterThan(0);
    // Le conseil « respire » (vers 1,7 s) passe d'abord ; 5 s plus tard, celui de justesse.
    expect(higher[0].t).toBeLessThan(1.7 + 5 + 0.2);
    expect(hints.some((h) => h.id === "lower")).toBe(false);
  });

  it("machine lente (8 images/s) : mêmes conseils", () => {
    const hints = run((n) => n.midi - 0.6, 19, 8);
    expect(hints.some((h) => h.id === "higher")).toBe(true);
    expect(hints.some((h) => h.id === "hold")).toBe(true);
    expect(hints.some((h) => h.id === "lower")).toBe(false);
  });

  it("chanteur juste (±15 cents) : aucun conseil de justesse", () => {
    const hints = run((n, t) => n.midi + 0.15 * Math.sin(t * 13));
    expect(hints.filter((h) => h.id === "higher" || h.id === "lower")).toEqual([]);
  });

  it("silence pendant les notes : invite à chanter", () => {
    const hints = run(() => null);
    const sing = hints.find((h) => h.id === "sing");
    expect(sing).toBeDefined();
    expect(sing!.t).toBeGreaterThan(3 + 1.6);
    expect(sing!.t).toBeLessThan(1.7 + 5 + 0.2);
  });

  it("respiration avant la phrase longue, note longue à tenir", () => {
    const hints = run((n) => n.midi);
    const breathe = hints.find((h) => h.id === "breathe");
    expect(breathe!.t).toBeGreaterThanOrEqual(3 - 1.3);
    expect(breathe!.t).toBeLessThanOrEqual(3 - 0.3);
    const hold = hints.find((h) => h.id === "hold");
    expect(hold!.t).toBeGreaterThanOrEqual(12);
    expect(hold!.t).toBeLessThanOrEqual(12.3);
  });

  it("conseils espacés : 5 s entre deux, 15 s avant de répéter le même", () => {
    const hints = run((n) => n.midi - 0.7, 19);
    for (let i = 1; i < hints.length; i++) expect(hints[i].t - hints[i - 1].t).toBeGreaterThanOrEqual(5);
    const byId = new Map<string, number>();
    for (const h of hints) {
      const last = byId.get(h.id);
      if (last !== undefined) expect(h.t - last).toBeGreaterThanOrEqual(15);
      byId.set(h.id, h.t);
    }
  });

  it("série de 8 notes parfaites : encouragement", () => {
    const coach = new VocalCoach(notes());
    for (let k = 0; k < 8; k++) coach.verdict("perfect");
    expect(coach.update({ t: 20, note: null, sung: null, voiced: false })?.id).toBe("great");
    expect(coach.update({ t: 20.1, note: null, sung: null, voiced: false })).toBeNull();
  });
});
