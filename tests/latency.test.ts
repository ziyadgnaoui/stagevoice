import { describe, expect, it } from "vitest";
import { compensationFor, findOnset, summarizeDelays } from "../src/audio/latency";

const SR = 48000;

/** Bruit pseudo-aléatoire reproductible. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

function scene(opts: { clickAt?: number; amp?: number; noise?: number; hum?: number; seconds?: number; seed?: number }) {
  const n = Math.floor((opts.seconds ?? 0.68) * SR);
  const buf = new Float32Array(n);
  const r = rng(opts.seed ?? 1);
  for (let i = 0; i < n; i++) {
    buf[i] = (r() * 2 - 1) * (opts.noise ?? 0.003) + (opts.hum ?? 0) * Math.sin((2 * Math.PI * 50 * i) / SR);
  }
  if (opts.clickAt !== undefined) {
    const i0 = Math.floor(opts.clickAt * SR);
    for (let i = 0; i < SR * 0.03 && i0 + i < n; i++) {
      const t = i / SR;
      buf[i0 + i] += (opts.amp ?? 0.3) * ((r() * 2 - 1) * 0.6 + 0.6 * Math.sin(2 * Math.PI * 2000 * t)) * Math.exp(-t / 0.006);
    }
  }
  return buf;
}

describe("test de latence", () => {
  // Buffer de 0,68 s se terminant à endTime = 10,68 s ; clic programmé à 10,10 s.
  const endTime = 10.68;
  const clickTime = 10.1;
  const startTime = endTime - 0.68;

  it("retrouve un clic capté par le micro à la milliseconde près", () => {
    for (const delay of [0.012, 0.087, 0.164, 0.31]) {
      const buf = scene({ clickAt: clickTime + delay - startTime, seed: Math.round(delay * 1000) });
      const t = findOnset(buf, SR, endTime, clickTime);
      expect(t).not.toBeNull();
      expect(Math.abs((t as number) - clickTime - delay)).toBeLessThan(0.0015);
    }
  });

  it("supporte un clic faible avec un ronflement secteur", () => {
    const buf = scene({ clickAt: clickTime + 0.12 - startTime, amp: 0.04, hum: 0.05, noise: 0.002 });
    const t = findOnset(buf, SR, endTime, clickTime);
    expect(t).not.toBeNull();
    expect(Math.abs((t as number) - clickTime - 0.12)).toBeLessThan(0.002);
  });

  it("accepte un clap légèrement en avance (joueur au casque)", () => {
    const buf = scene({ clickAt: clickTime - 0.04 - startTime });
    const t = findOnset(buf, SR, endTime, clickTime);
    expect(t).not.toBeNull();
    expect(Math.abs((t as number) - (clickTime - 0.04))).toBeLessThan(0.0015);
  });

  it("ne détecte rien dans le bruit seul", () => {
    expect(findOnset(scene({ noise: 0.01 }), SR, endTime, clickTime)).toBeNull();
    expect(findOnset(new Float32Array(SR * 0.68), SR, endTime, clickTime)).toBeNull();
  });

  it("combine les mesures en écartant les aberrations", () => {
    const res = summarizeDelays([0.101, 0.098, 0.103, 0.1, 0.42, 0.099, 0.102, -0.3]);
    expect(res).not.toBeNull();
    expect(res!.count).toBe(6);
    expect(Math.abs(res!.latency - 0.1005)).toBeLessThan(0.002);
    expect(summarizeDelays([0.1, 0.1, 0.1])).toBeNull();
    // Sons sans rapport avec les clics (chant, bruit) : mesures éparpillées -> refus.
    expect(summarizeDelays([0.02, 0.31, 0.12, 0.45, 0.2, 0.07, 0.38, 0.26])).toBeNull();
  });

  it("convertit la mesure en réglage de compensation", () => {
    // Retard mesuré 150 ms + 30 ms d'analyse, estimation système 80 ms -> +100 ms.
    expect(compensationFor(0.15, 0.08)).toBe(100);
    expect(compensationFor(0.0, 0.3)).toBe(-100);
    expect(compensationFor(0.9, 0.05)).toBe(400);
  });
});
