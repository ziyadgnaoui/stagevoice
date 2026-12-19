import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { artistById, type ArtistDef, type ArtistId } from "../game/artists";
import { live } from "../game/live";
import { beatPhase, damp } from "./util";

/**
 * Personnage procédural low-poly avec un "squelette" de groupes Three.js
 * (hanches > torse > poitrine > tête / épaules > coudes, jambes).
 * Animations calculées à chaque image à partir de l'état `live` :
 *  - idle      : respiration + balancement sur le tempo
 *  - chant     : micro porté à la bouche, bouche qui s'ouvre avec le volume
 *  - vibrato   : tenue parfaite -> tête qui vibre, bras libre tendu
 *  - célébration : bras levés + saut (palier de combo, fin de chanson)
 *  - fausses notes : épaules qui tombent, tête baissée
 */

const STAGE_H = 1;

interface Rig {
  root: THREE.Group | null;
  hips: THREE.Group | null;
  torso: THREE.Group | null;
  head: THREE.Group | null;
  mouth: THREE.Mesh | null;
  shoulderL: THREE.Group | null;
  elbowL: THREE.Group | null;
  shoulderR: THREE.Group | null;
  elbowR: THREE.Group | null;
  legL: THREE.Group | null;
  legR: THREE.Group | null;
}

function useMaterials(def: ArtistDef) {
  return useMemo(() => {
    const std = (color: string, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
      new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.05, flatShading: true, ...extra });
    return {
      skin: std(def.skin, { roughness: 0.8 }),
      hair: std(def.hair, { roughness: 0.9 }),
      outfit: std(def.outfit, def.id === "pop" ? { metalness: 0.7, roughness: 0.25, emissive: new THREE.Color(def.outfit), emissiveIntensity: 0.35 } : def.id === "rock" ? { roughness: 0.35, metalness: 0.3 } : {}),
      pants: std(def.id === "folk" ? "#3b4a63" : def.id === "pop" ? "#f5f5ff" : "#141418"),
      accent: std(def.accent, def.id === "electro" ? { emissive: new THREE.Color(def.accent), emissiveIntensity: 2.2 } : { metalness: 0.5, roughness: 0.35 }),
      dark: std("#0d0d10", { roughness: 0.4 }),
      metal: std("#9ea2ab", { metalness: 0.9, roughness: 0.25 }),
      mouth: new THREE.MeshBasicMaterial({ color: "#2a0d10" }),
      eye: new THREE.MeshBasicMaterial({ color: "#111" }),
      wood: std("#a0612b", { roughness: 0.5 }),
      white: std("#f2f2f2"),
    };
  }, [def]);
}

export function Artist({ id }: { id: ArtistId }) {
  const def = artistById(id);
  const m = useMaterials(def);
  const rig = useRef<Rig>({
    root: null, hips: null, torso: null, head: null, mouth: null,
    shoulderL: null, elbowL: null, shoulderR: null, elbowR: null, legL: null, legR: null,
  });
  const r = rig.current;
  const mouthOpen = useRef(0);
  const singBlend = useRef(0);
  const celebrateBlend = useRef(0);
  const slump = useRef(0);
  const hasStand = id === "pop";

  useFrame((state, dt) => {
    const t = state.clock.elapsedTime;
    const { phase } = beatPhase(t);
    const bounce = Math.sin(phase * Math.PI * 2);
    const singing = live.volume > 0.05 && (live.phase === "playing" || live.phase === "countdown");
    const celebrating =
      performance.now() - live.celebrateAt < 1600 || live.phase === "results";
    const vibrato = live.sustainPerfect > 0.35 ? Math.min(1, (live.sustainPerfect - 0.35) * 3) : 0;

    mouthOpen.current = damp(mouthOpen.current, singing ? 0.25 + live.volume : 0.05, 18, dt);
    singBlend.current = damp(singBlend.current, live.phase === "playing" || live.phase === "countdown" ? 1 : 0, 4, dt);
    celebrateBlend.current = damp(celebrateBlend.current, celebrating ? 1 : 0, 6, dt);
    slump.current = damp(slump.current, live.phase === "playing" && live.quality < -0.3 ? 1 : 0, 3, dt);
    const s = singBlend.current;
    const c = celebrateBlend.current;
    const energy = 0.4 + live.hype * 0.8;

    if (r.root) {
      const jump = c > 0.5 ? Math.max(0, Math.sin(t * 9)) * 0.25 * c : 0;
      r.root.position.y = STAGE_H + jump;
      r.root.rotation.y = Math.sin(t * 0.6) * 0.12 * (1 - s * 0.5);
    }
    if (r.hips) {
      r.hips.position.y = 0.95 - Math.abs(bounce) * 0.03 * energy;
      r.hips.rotation.z = bounce * 0.05 * energy;
    }
    if (r.torso) {
      r.torso.rotation.x = 0.06 * live.volume - slump.current * 0.2 + Math.sin(t * 1.7) * 0.015;
      r.torso.rotation.z = -bounce * 0.04 * energy;
      r.torso.scale.setScalar(1 + Math.sin(t * 2.2) * 0.01);
    }
    if (r.head) {
      r.head.rotation.x = -0.1 * live.volume + slump.current * 0.35 - c * 0.25;
      r.head.rotation.z = Math.sin(t * 22) * 0.05 * vibrato + bounce * 0.05;
      r.head.rotation.y = Math.sin(t * 0.9) * 0.15 * (1 - s);
    }
    if (r.mouth) r.mouth.scale.y = mouthOpen.current;

    // Bras droit (côté -x) : micro à la bouche quand on chante, sinon le long du corps.
    if (r.shoulderR && r.elbowR) {
      const micUp = hasStand ? 0 : Math.max(s * 0.6, singing ? 1 : 0);
      const up = c * (1 - micUp * 0.5);
      r.shoulderR.rotation.x = damp(r.shoulderR.rotation.x, -1.25 * micUp - 0.1 * (1 - micUp) + bounce * 0.05, 8, dt);
      r.shoulderR.rotation.z = damp(r.shoulderR.rotation.z, 0.35 * micUp - 0.15 * (1 - micUp) - 2.5 * up, 8, dt);
      r.elbowR.rotation.x = damp(r.elbowR.rotation.x, -1.75 * micUp - 0.2, 8, dt);
    }
    // Bras gauche (côté +x) : libre, il gesticule avec l'énergie, se tend en vibrato.
    if (r.shoulderL && r.elbowL) {
      const gesture = singing ? 0.5 + 0.5 * Math.sin(t * 2.5) : 0;
      const targetX = -0.2 - gesture * 0.6 * energy - vibrato * 0.9 + (hasStand ? -0.9 * s : 0);
      const targetZ = 0.15 + vibrato * 0.9 + c * 2.5 + slump.current * -0.1;
      r.shoulderL.rotation.x = damp(r.shoulderL.rotation.x, targetX, 6, dt);
      r.shoulderL.rotation.z = damp(r.shoulderL.rotation.z, targetZ, 6, dt);
      r.elbowL.rotation.x = damp(r.elbowL.rotation.x, -0.3 - gesture * 0.5 + vibrato * 0.25 - (hasStand ? 0.8 * s : 0), 6, dt);
    }
    if (r.legL && r.legR) {
      r.legL.rotation.x = Math.max(0, bounce) * 0.08 * energy;
      r.legR.rotation.x = Math.max(0, -bounce) * 0.08 * energy;
    }
    if (id === "pop") {
      const hue = (t * 0.15) % 1;
      m.outfit.emissive.setHSL(hue, 0.9, 0.45 + 0.1 * Math.sin(t * 13));
    }
  });

  const set = <K extends keyof Rig>(k: K) => (v: Rig[K]) => {
    r[k] = v;
  };

  return (
    <group ref={set("root")} position={[0, STAGE_H, 0]}>
      <group ref={set("hips")} position={[0, 0.95, 0]}>
        {/* Jambes */}
        {([0.12, -0.12] as const).map((x, i) => (
          <group key={x} ref={set(i === 0 ? "legL" : "legR")} position={[x, 0, 0]}>
            <mesh position={[0, -0.42, 0]} material={m.pants}>
              <capsuleGeometry args={[0.085, 0.7, 3, 8]} />
            </mesh>
            <mesh position={[0, -0.9, 0.05]} material={id === "folk" ? m.wood : m.dark}>
              <boxGeometry args={[0.15, 0.09, 0.28]} />
            </mesh>
          </group>
        ))}
        {/* Torse */}
        <group ref={set("torso")}>
          <mesh position={[0, 0.33, 0]} material={m.outfit}>
            <capsuleGeometry args={[0.21, 0.42, 4, 10]} />
          </mesh>
          <Outfit def={def} m={m} />
          <group position={[0, 0.62, 0]}>
            {/* Cou + tête */}
            <mesh position={[0, 0.05, 0]} material={m.skin}>
              <cylinderGeometry args={[0.06, 0.07, 0.1, 8]} />
            </mesh>
            <group ref={set("head")} position={[0, 0.12, 0]}>
              <mesh position={[0, 0.16, 0]} material={m.skin}>
                <icosahedronGeometry args={[0.17, 1]} />
              </mesh>
              <mesh position={[0.06, 0.19, 0.15]} material={m.eye}>
                <sphereGeometry args={[0.018, 6, 6]} />
              </mesh>
              <mesh position={[-0.06, 0.19, 0.15]} material={m.eye}>
                <sphereGeometry args={[0.018, 6, 6]} />
              </mesh>
              <mesh ref={set("mouth")} position={[0, 0.09, 0.155]} material={m.mouth} scale={[1, 0.1, 1]}>
                <sphereGeometry args={[0.04, 8, 6]} />
              </mesh>
              <Hair def={def} m={m} />
            </group>
            {/* Bras */}
            {([0.28, -0.28] as const).map((x, i) => (
              <group key={x} ref={set(i === 0 ? "shoulderL" : "shoulderR")} position={[x, 0, 0]}>
                <mesh position={[0, -0.15, 0]} material={def.id === "folk" || def.id === "soul" || def.id === "rock" ? m.outfit : m.skin}>
                  <capsuleGeometry args={[0.065, 0.22, 3, 8]} />
                </mesh>
                <group ref={set(i === 0 ? "elbowL" : "elbowR")} position={[0, -0.31, 0]}>
                  <mesh position={[0, -0.13, 0]} material={def.id === "soul" || def.id === "rock" ? m.outfit : m.skin}>
                    <capsuleGeometry args={[0.055, 0.2, 3, 8]} />
                  </mesh>
                  <mesh position={[0, -0.3, 0]} material={m.skin}>
                    <icosahedronGeometry args={[0.06, 0]} />
                  </mesh>
                  {i === 1 && id !== "pop" && <HandMic m={m} />}
                </group>
              </group>
            ))}
          </group>
        </group>
      </group>
      {id === "pop" && <MicStand m={m} />}
    </group>
  );
}

type Mats = ReturnType<typeof useMaterials>;

function HandMic({ m }: { m: Mats }) {
  // Micro tenu dans la main droite, orienté vers la bouche quand le bras est levé.
  return (
    <group position={[0, -0.3, 0.03]} rotation={[-0.4, 0, 0]}>
      <mesh position={[0, 0.04, 0]} material={m.dark}>
        <cylinderGeometry args={[0.022, 0.016, 0.2, 8]} />
      </mesh>
      <mesh position={[0, 0.16, 0]} material={m.metal}>
        <icosahedronGeometry args={[0.045, 1]} />
      </mesh>
    </group>
  );
}

function MicStand({ m }: { m: Mats }) {
  return (
    <group position={[0, 0, 0.42]}>
      <mesh position={[0, 0.02, 0]} material={m.dark}>
        <cylinderGeometry args={[0.2, 0.22, 0.03, 16]} />
      </mesh>
      <mesh position={[0, 0.78, 0]} material={m.metal}>
        <cylinderGeometry args={[0.015, 0.015, 1.55, 8]} />
      </mesh>
      <mesh position={[0, 1.58, -0.08]} rotation={[-1.1, 0, 0]} material={m.dark}>
        <cylinderGeometry args={[0.02, 0.015, 0.16, 8]} />
      </mesh>
      <mesh position={[0, 1.62, -0.16]} material={m.metal}>
        <icosahedronGeometry args={[0.045, 1]} />
      </mesh>
    </group>
  );
}

function Hair({ def, m }: { def: ArtistDef; m: Mats }) {
  switch (def.id) {
    case "rock":
      return (
        <>
          <mesh position={[0, 0.24, -0.03]} scale={[1.05, 0.7, 1.1]} material={m.hair}>
            <icosahedronGeometry args={[0.17, 1]} />
          </mesh>
          <mesh position={[0, 0.08, -0.12]} scale={[1, 1.4, 0.5]} material={m.hair}>
            <icosahedronGeometry args={[0.15, 1]} />
          </mesh>
        </>
      );
    case "pop":
      return (
        <>
          <mesh position={[0, 0.25, -0.02]} scale={[1.1, 0.75, 1.1]} material={m.hair}>
            <icosahedronGeometry args={[0.17, 1]} />
          </mesh>
          <mesh position={[0.1, 0.32, -0.12]} material={m.hair}>
            <coneGeometry args={[0.07, 0.25, 6]} />
          </mesh>
          <mesh position={[0, 0.08, -0.16]} rotation={[0.3, 0, 0]} material={m.hair}>
            <capsuleGeometry args={[0.06, 0.3, 3, 6]} />
          </mesh>
        </>
      );
    case "soul":
      return (
        <mesh position={[0, 0.28, -0.03]} material={m.hair}>
          <icosahedronGeometry args={[0.23, 1]} />
        </mesh>
      );
    case "electro":
      return (
        <>
          <mesh position={[0, 0.27, -0.02]} scale={[1, 0.55, 1.05]} material={m.hair}>
            <icosahedronGeometry args={[0.17, 1]} />
          </mesh>
          {/* Visière néon */}
          <mesh position={[0, 0.19, 0.12]} material={m.accent}>
            <boxGeometry args={[0.3, 0.06, 0.1]} />
          </mesh>
          {/* Casque */}
          <mesh position={[0, 0.2, 0]} rotation={[0, 0, Math.PI / 2]} material={m.dark}>
            <torusGeometry args={[0.18, 0.02, 6, 16, Math.PI]} />
          </mesh>
          {[0.18, -0.18].map((x) => (
            <mesh key={x} position={[x, 0.16, 0]} rotation={[0, 0, Math.PI / 2]} material={m.accent}>
              <cylinderGeometry args={[0.06, 0.06, 0.05, 10]} />
            </mesh>
          ))}
        </>
      );
    case "folk":
      return (
        <>
          <mesh position={[0, 0.1, -0.1]} scale={[1.1, 1.3, 0.7]} material={m.hair}>
            <icosahedronGeometry args={[0.16, 1]} />
          </mesh>
          {/* Chapeau */}
          <mesh position={[0, 0.3, 0]} material={m.wood}>
            <cylinderGeometry args={[0.3, 0.3, 0.025, 16]} />
          </mesh>
          <mesh position={[0, 0.38, 0]} material={m.wood}>
            <cylinderGeometry args={[0.13, 0.16, 0.16, 12]} />
          </mesh>
          <mesh position={[0, 0.33, 0]} material={m.accent}>
            <cylinderGeometry args={[0.165, 0.165, 0.035, 12]} />
          </mesh>
        </>
      );
  }
}

function Outfit({ def, m }: { def: ArtistDef; m: Mats }) {
  switch (def.id) {
    case "rock":
      return (
        <>
          {/* Col de veste + clous */}
          <mesh position={[0, 0.6, 0.06]} rotation={[0.3, 0, 0]} material={m.outfit}>
            <torusGeometry args={[0.15, 0.04, 4, 10]} />
          </mesh>
          <mesh position={[0.08, 0.42, 0.2]} material={m.accent}>
            <boxGeometry args={[0.02, 0.35, 0.02]} />
          </mesh>
          {/* Guitare en bandoulière dans le dos */}
          <group position={[0, 0.35, -0.26]} rotation={[0, 0, 0.7]}>
            <mesh position={[0, -0.12, 0]} scale={[1, 1, 0.35]} material={m.accent}>
              <icosahedronGeometry args={[0.2, 1]} />
            </mesh>
            <mesh position={[0, 0.08, 0]} scale={[1, 1, 0.35]} material={m.accent}>
              <icosahedronGeometry args={[0.15, 1]} />
            </mesh>
            <mesh position={[0, 0.5, 0]} material={m.dark}>
              <boxGeometry args={[0.05, 0.6, 0.03]} />
            </mesh>
            <mesh position={[0, 0.83, 0]} material={m.dark}>
              <boxGeometry args={[0.09, 0.12, 0.03]} />
            </mesh>
          </group>
          <mesh position={[0, 0.33, 0]} rotation={[0, 0, -0.7]} material={m.dark}>
            <torusGeometry args={[0.24, 0.015, 4, 16]} />
          </mesh>
        </>
      );
    case "pop":
      return (
        <mesh position={[0, 0.05, 0]} material={m.outfit}>
          <cylinderGeometry args={[0.2, 0.32, 0.25, 10]} />
        </mesh>
      );
    case "soul":
      return (
        <>
          {/* Chemise + nœud papillon doré */}
          <mesh position={[0, 0.48, 0.17]} rotation={[0.2, 0, Math.PI]} material={m.white}>
            <coneGeometry args={[0.09, 0.25, 3]} />
          </mesh>
          <mesh position={[0, 0.58, 0.19]} rotation={[0, 0, Math.PI / 2]} material={m.accent}>
            <coneGeometry args={[0.04, 0.14, 4]} />
          </mesh>
          <mesh position={[0, 0.15, 0.2]} material={m.accent}>
            <boxGeometry args={[0.02, 0.02, 0.02]} />
          </mesh>
        </>
      );
    case "electro":
      return (
        <>
          {[-0.1, 0.1].map((x) => (
            <mesh key={x} position={[x, 0.33, 0.2]} material={m.accent}>
              <boxGeometry args={[0.025, 0.5, 0.02]} />
            </mesh>
          ))}
          <mesh position={[0, 0.12, 0]} material={m.accent}>
            <torusGeometry args={[0.22, 0.015, 4, 20]} />
          </mesh>
        </>
      );
    case "folk":
      return (
        <>
          {/* Écharpe */}
          <mesh position={[0, 0.6, 0]} rotation={[Math.PI / 2, 0, 0]} material={m.accent}>
            <torusGeometry args={[0.13, 0.05, 6, 12]} />
          </mesh>
          <mesh position={[0.07, 0.42, 0.18]} rotation={[0.1, 0, 0.1]} material={m.accent}>
            <boxGeometry args={[0.08, 0.3, 0.03]} />
          </mesh>
        </>
      );
  }
}
