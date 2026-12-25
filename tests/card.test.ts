import { describe, expect, it } from "vitest";
import { coverRect, fitText } from "../src/ui/cardRender";

const measure = (s: string) => s.length * 10;

describe("carte de concert", () => {
  it("garde un titre court tel quel et coupe un titre trop long avec « … »", () => {
    expect(fitText(measure, "Néon Cascade", 200)).toBe("Néon Cascade");
    const cut = fitText(measure, "Une chanson au titre vraiment beaucoup trop long", 200);
    expect(cut.endsWith("…")).toBe(true);
    expect(measure(cut)).toBeLessThanOrEqual(200);
    expect(cut.length).toBe(20);
  });

  it("recadre la photo de la scène sans la déformer", () => {
    const r = coverRect(1600, 1000, 1080, 560);
    expect(r.sw / r.sh).toBeCloseTo(1080 / 560, 5);
    expect(r.sw).toBeLessThanOrEqual(1600);
    expect(r.sh).toBeLessThanOrEqual(1000);
    expect(r.sx).toBeGreaterThanOrEqual(0);
    expect(r.sy).toBeGreaterThanOrEqual(0);
    expect(r.sy + r.sh).toBeLessThanOrEqual(1000);
    const tall = coverRect(800, 1200, 1080, 560);
    expect(tall.sw).toBeCloseTo(800, 5);
    expect(tall.sx).toBeCloseTo(0, 5);
  });
});
