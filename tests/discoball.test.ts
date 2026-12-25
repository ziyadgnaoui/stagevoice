import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { spotHit, tileLayout } from "../src/scene/DiscoBall";

describe("boule à facettes", () => {
  it("environ 400 facettes, posées sur la sphère et orientées vers l'extérieur", () => {
    const tiles = tileLayout(0.42, 0.074);
    expect(tiles.length).toBeGreaterThan(300);
    expect(tiles.length).toBeLessThan(500);
    for (const t of tiles) {
      expect(t.normal.length()).toBeCloseTo(1, 6);
      expect(t.pos.length()).toBeCloseTo(0.42, 6);
      expect(t.pos.clone().normalize().dot(t.normal)).toBeCloseTo(1, 6);
    }
  });

  it("les reflets tombent sur le plateau, puis sur le sol de la salle, jamais à l'infini", () => {
    const p = new THREE.Vector3();
    // Droit vers le bas : sur le plateau, sous la boule.
    expect(spotHit(0, Math.PI / 2, p)).not.toBeNull();
    expect(p.y).toBeCloseTo(1.012, 3);
    expect(p.x).toBeCloseTo(0, 3);
    // Vers le public (z croissant), assez rasant : au-delà du bord de scène, sur le sol de la salle.
    expect(spotHit(Math.PI / 2, THREE.MathUtils.degToRad(15), p)).not.toBeNull();
    expect(p.y).toBeCloseTo(0.012, 3);
    expect(p.z).toBeGreaterThan(3);
    // Presque horizontal : trop loin, pas de tache.
    expect(spotHit(Math.PI / 2, THREE.MathUtils.degToRad(1), p)).toBeNull();
  });
});
