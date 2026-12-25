import { describe, expect, it } from "vitest";
import { choirIntensity, CrowdChoir } from "../src/audio/choir";

describe("chœur du public", () => {
  it("se tait tant que la salle n'est pas chaude", () => {
    expect(choirIntensity(0.3, true)).toBe(0);
    expect(choirIntensity(0.5, true)).toBe(0);
    expect(choirIntensity(0.7, false)).toBe(0);
  });

  it("chante les refrains dès 50 % de hype, et partout quand la salle est en feu", () => {
    expect(choirIntensity(0.75, true)).toBeCloseTo(0.5);
    expect(choirIntensity(1, true)).toBe(1);
    expect(choirIntensity(0.91, false)).toBeCloseTo(0.3);
    expect(choirIntensity(1, false)).toBeCloseTo(0.6);
  });

  it("ramène la mélodie dans une tessiture chantable par tous", () => {
    expect(CrowdChoir.fold(45)).toBe(57);
    expect(CrowdChoir.fold(60)).toBe(60);
    expect(CrowdChoir.fold(76)).toBe(64);
    for (let m = 30; m < 100; m++) {
      const f = CrowdChoir.fold(m);
      expect(f).toBeGreaterThanOrEqual(57);
      expect(f).toBeLessThan(69);
      expect(Math.abs((f - m) % 12)).toBe(0);
    }
  });
});
