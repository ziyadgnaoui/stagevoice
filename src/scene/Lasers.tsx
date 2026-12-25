import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { artistById, type ArtistId } from "../game/artists";
import { live } from "../game/live";

const BEAMS = 5;
const LENGTH = 28;

/** Lasers balayant la salle depuis le pont lumière : refrains, salle en feu, et en continu pour l'électro. */
export function Lasers({ artistId }: { artistId: ArtistId }) {
  const def = artistById(artistId);
  const groups = useRef<(THREE.Group | null)[]>([]);
  const opacity = useRef(0);
  const { geo, mats } = useMemo(() => {
    const geo = new THREE.CylinderGeometry(0.012, 0.03, LENGTH, 6, 1, true);
    geo.translate(0, -LENGTH / 2, 0);
    const mats = [def.light[0], def.light[1] ?? def.light[0]].map(
      (c) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
    );
    return { geo, mats };
  }, [def]);

  useFrame((state, dt) => {
    const t = state.clock.elapsedTime;
    const playing = live.phase === "playing";
    const hot = playing && (live.chorus ? live.hype > 0.35 : live.hype > 0.8);
    const electro = playing && artistId === "electro" && live.hype > 0.45;
    const celebrating = performance.now() - live.celebrateAt < 1600 && (playing || live.phase === "results");
    const target = hot || celebrating ? 0.85 : electro ? 0.45 : 0;
    opacity.current = THREE.MathUtils.damp(opacity.current, target, 4, dt);
    for (const m of mats) m.opacity = opacity.current * (0.75 + 0.25 * Math.sin(t * 13));
    groups.current.forEach((g, side) => {
      if (!g) return;
      g.visible = opacity.current > 0.01;
      const dir = side === 0 ? 1 : -1;
      g.children.forEach((beam, k) => {
        const spread = (k - (BEAMS - 1) / 2) * 0.22;
        beam.rotation.set(-1.0 - 0.18 * Math.sin(t * 0.9 + k), 0, dir * (spread + 0.35 * Math.sin(t * 1.3 + side * 1.7)));
      });
    });
  });

  return (
    <group>
      {[-4.6, 4.6].map((x, side) => (
        <group key={x} position={[x, 8.55, 2.3]}>
          <mesh>
            <boxGeometry args={[0.35, 0.22, 0.35]} />
            <meshStandardMaterial color="#1a1a22" metalness={0.6} roughness={0.4} />
          </mesh>
          <group ref={(g) => (groups.current[side] = g)}>
            {Array.from({ length: BEAMS }, (_, k) => (
              <mesh key={k} geometry={geo} material={mats[k % 2]} />
            ))}
          </group>
        </group>
      ))}
    </group>
  );
}
