import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { artistById, type ArtistId } from "../game/artists";
import { live } from "../game/live";
import { beatPhase } from "./util";

/** Textures dessinées à la volée (aucun fichier image). */
function canvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  draw(cv.getContext("2d")!);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function useShared(accent: string) {
  return useMemo(() => {
    const grille = canvasTexture(256, 256, (c) => {
      c.fillStyle = "#151417";
      c.fillRect(0, 0, 256, 256);
      c.strokeStyle = "rgba(190,170,120,0.22)";
      c.lineWidth = 2;
      for (let i = -256; i < 512; i += 8) {
        c.beginPath();
        c.moveTo(i, 0);
        c.lineTo(i + 256, 256);
        c.stroke();
        c.beginPath();
        c.moveTo(i + 256, 0);
        c.lineTo(i, 256);
        c.stroke();
      }
    });
    grille.wrapS = grille.wrapT = THREE.RepeatWrapping;
    const logo = canvasTexture(512, 512, (c) => {
      const g = c.createRadialGradient(256, 256, 40, 256, 256, 256);
      g.addColorStop(0, "#1b1726");
      g.addColorStop(1, "#07060b");
      c.fillStyle = g;
      c.fillRect(0, 0, 512, 512);
      c.strokeStyle = accent;
      c.lineWidth = 14;
      c.beginPath();
      c.arc(256, 256, 200, 0, Math.PI * 2);
      c.stroke();
      c.fillStyle = "#ffffff";
      c.font = "900 150px Inter, Arial, sans-serif";
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText("SV", 256, 236);
      c.font = "700 44px Inter, Arial, sans-serif";
      c.fillStyle = accent;
      c.fillText("STAGEVOICE", 256, 350);
    });
    return {
      grille,
      logo,
      tolex: new THREE.MeshStandardMaterial({ color: "#111014", roughness: 0.92 }),
      chrome: new THREE.MeshStandardMaterial({ color: "#d8dbe4", roughness: 0.18, metalness: 1 }),
      brass: new THREE.MeshStandardMaterial({ color: "#d9a441", roughness: 0.28, metalness: 1 }),
      head: new THREE.MeshStandardMaterial({ color: "#efe9dc", roughness: 0.6 }),
      dark: new THREE.MeshStandardMaterial({ color: "#1a1a20", roughness: 0.5, metalness: 0.3 }),
    };
  }, [accent]);
}

/** Batterie complète sur estrade : grosse caisse à logo lumineux, toms, caisse claire, cymbales. */
function DrumKit({ accent }: { accent: string }) {
  const m = useShared(accent);
  const shell = useMemo(() => new THREE.MeshStandardMaterial({ color: accent, roughness: 0.25, metalness: 0.55 }), [accent]);
  const logoMat = useMemo(() => new THREE.MeshStandardMaterial({ map: m.logo, emissiveMap: m.logo, emissive: new THREE.Color("#ffffff"), emissiveIntensity: 0.6, roughness: 0.5 }), [m]);
  const kick = useRef<THREE.Group>(null);
  const crash = useRef<THREE.Mesh>(null);
  const ride = useRef<THREE.Mesh>(null);
  const hat = useRef<THREE.Mesh>(null);
  const riserEdge = useMemo(() => new THREE.MeshBasicMaterial({ color: accent, toneMapped: false }), [accent]);
  useFrame((state) => {
    const { phase, beat } = beatPhase(state.clock.elapsedTime);
    const hit = Math.exp(-phase * 7);
    const playing = live.phase === "playing";
    const energy = playing ? 0.4 + live.hype : 0.35;
    if (kick.current) kick.current.scale.setScalar(1 + (beat % 2 === 0 ? hit : 0) * 0.035 * energy);
    logoMat.emissiveIntensity = 0.35 + hit * 1.6 * energy;
    if (crash.current) crash.current.rotation.z = 0.35 + Math.sin(state.clock.elapsedTime * 9) * 0.06 * (beat % 4 === 0 ? hit : 0) * 3;
    if (ride.current) ride.current.rotation.z = -0.25 + Math.sin(state.clock.elapsedTime * 11) * 0.03 * hit;
    if (hat.current) hat.current.position.y = 1.02 + (phase < 0.5 ? 0 : 0.03);
    riserEdge.color.set(accent).multiplyScalar(0.35 + hit * 0.9 * energy);
  });
  return (
    <group position={[-4.1, 1, -2.9]} rotation={[0, 0.35, 0]}>
      <mesh position={[0, 0.2, 0]} material={m.dark}>
        <boxGeometry args={[3.2, 0.4, 2.6]} />
      </mesh>
      <mesh position={[0, 0.41, 1.3]} material={riserEdge}>
        <boxGeometry args={[3.2, 0.03, 0.04]} />
      </mesh>
      <group position={[0, 0.4, 0]}>
        {/* Grosse caisse (le logo regarde le public) */}
        <group ref={kick} position={[0, 0.44, 0.2]}>
          <mesh rotation={[Math.PI / 2, 0, 0]} material={[shell, logoMat, m.head]}>
            <cylinderGeometry args={[0.44, 0.44, 0.42, 40]} />
          </mesh>
          {[-1, 1].map((s) => (
            <mesh key={s} position={[0, 0, s * 0.21]} rotation={[Math.PI / 2, 0, 0]} material={m.chrome}>
              <torusGeometry args={[0.445, 0.018, 8, 40]} />
            </mesh>
          ))}
        </group>
        {/* Toms */}
        {[-0.24, 0.24].map((x, i) => (
          <mesh key={x} position={[x, 1.02, 0.25]} rotation={[0.45, 0, x > 0 ? -0.15 : 0.15]} material={[shell, m.head, m.head]}>
            <cylinderGeometry args={[0.15 + i * 0.02, 0.15 + i * 0.02, 0.2, 28]} />
          </mesh>
        ))}
        {/* Tom basse sur pieds */}
        <group position={[-0.75, 0, 0.45]}>
          <mesh position={[0, 0.55, 0]} material={[shell, m.head, m.head]}>
            <cylinderGeometry args={[0.22, 0.22, 0.32, 28]} />
          </mesh>
          {[0, 2.1, 4.2].map((a) => (
            <mesh key={a} position={[Math.cos(a) * 0.2, 0.2, Math.sin(a) * 0.2]} material={m.chrome}>
              <cylinderGeometry args={[0.012, 0.012, 0.4, 6]} />
            </mesh>
          ))}
        </group>
        {/* Caisse claire */}
        <mesh position={[0.55, 0.72, 0.55]} rotation={[0.15, 0, 0]} material={[m.chrome, m.head, m.head]}>
          <cylinderGeometry args={[0.18, 0.18, 0.14, 28]} />
        </mesh>
        <mesh position={[0.55, 0.33, 0.55]} material={m.chrome}>
          <cylinderGeometry args={[0.012, 0.012, 0.66, 6]} />
        </mesh>
        {/* Charleston */}
        <group position={[0.95, 0, 0.35]}>
          <mesh position={[0, 0.5, 0]} material={m.chrome}>
            <cylinderGeometry args={[0.012, 0.012, 1.0, 6]} />
          </mesh>
          <mesh position={[0, 0.98, 0]} material={m.brass}>
            <cylinderGeometry args={[0.19, 0.19, 0.012, 32]} />
          </mesh>
          <mesh ref={hat} position={[0, 1.02, 0]} material={m.brass}>
            <cylinderGeometry args={[0.19, 0.19, 0.012, 32]} />
          </mesh>
        </group>
        {/* Cymbales crash et ride */}
        <group position={[-0.65, 0, -0.05]}>
          <mesh position={[0, 0.75, 0]} material={m.chrome}>
            <cylinderGeometry args={[0.012, 0.012, 1.5, 6]} />
          </mesh>
          <mesh ref={crash} position={[0, 1.5, 0]} rotation={[0.2, 0, 0.35]} material={m.brass}>
            <coneGeometry args={[0.27, 0.05, 36, 1, true]} />
          </mesh>
        </group>
        <group position={[0.85, 0, -0.15]}>
          <mesh position={[0, 0.7, 0]} material={m.chrome}>
            <cylinderGeometry args={[0.012, 0.012, 1.4, 6]} />
          </mesh>
          <mesh ref={ride} position={[0, 1.4, 0]} rotation={[0.2, 0, -0.25]} material={m.brass}>
            <coneGeometry args={[0.31, 0.05, 36, 1, true]} />
          </mesh>
        </group>
        {/* Tabouret */}
        <mesh position={[0, 0.5, -0.55]} material={m.dark}>
          <cylinderGeometry args={[0.18, 0.15, 0.08, 20]} />
        </mesh>
        <mesh position={[0, 0.25, -0.55]} material={m.chrome}>
          <cylinderGeometry args={[0.02, 0.02, 0.5, 6]} />
        </mesh>
      </group>
    </group>
  );
}

/** Mur d'amplis guitare : deux baffles 4×12 + tête à lampes (voyant et potards). */
function AmpStack({ x, accent }: { x: number; accent: string }) {
  const m = useShared(accent);
  const grilleMat = useMemo(() => {
    const t = m.grille.clone();
    t.needsUpdate = true;
    t.repeat.set(2, 1.2);
    return new THREE.MeshStandardMaterial({ map: t, roughness: 0.95 });
  }, [m]);
  const led = useRef<THREE.MeshBasicMaterial>(null);
  useFrame((state) => {
    const { phase } = beatPhase(state.clock.elapsedTime);
    if (led.current) led.current.color.setRGB(1, 0.15 + 0.2 * (1 - phase), 0.1);
  });
  return (
    <group position={[x, 1, -3.55]} rotation={[0, x > 0 ? -0.18 : 0.18, 0]}>
      {[0, 1].map((k) => (
        <group key={k} position={[0, 0.38 + k * 0.78, 0]}>
          <mesh material={m.tolex}>
            <boxGeometry args={[1.35, 0.76, 0.6]} />
          </mesh>
          <mesh position={[0, 0, 0.301]} material={grilleMat}>
            <planeGeometry args={[1.22, 0.64]} />
          </mesh>
          <mesh position={[0, -0.33, 0.302]} material={m.brass}>
            <boxGeometry args={[1.22, 0.015, 0.005]} />
          </mesh>
        </group>
      ))}
      <group position={[0, 1.79, 0]}>
        <mesh material={m.tolex}>
          <boxGeometry args={[1.35, 0.42, 0.52]} />
        </mesh>
        <mesh position={[0, -0.05, 0.261]} material={m.brass}>
          <boxGeometry args={[1.2, 0.16, 0.01]} />
        </mesh>
        {Array.from({ length: 8 }, (_, i) => (
          <mesh key={i} position={[-0.5 + i * 0.12, -0.05, 0.28]} rotation={[Math.PI / 2, 0, 0]} material={m.dark}>
            <cylinderGeometry args={[0.022, 0.022, 0.03, 12]} />
          </mesh>
        ))}
        <mesh position={[0.55, 0.1, 0.262]}>
          <circleGeometry args={[0.02, 12]} />
          <meshBasicMaterial ref={led} color="#ff3020" toneMapped={false} />
        </mesh>
        <mesh position={[-0.35, 0.12, 0.262]}>
          <planeGeometry args={[0.36, 0.1]} />
          <meshStandardMaterial map={m.logo} roughness={0.6} />
        </mesh>
      </group>
    </group>
  );
}

/** Synthé sur stand en X : touches qui s'allument au rythme, écran et potards lumineux. */
function Keyboard({ accent }: { accent: string }) {
  const m = useShared(accent);
  const whiteRef = useRef<THREE.InstancedMesh>(null);
  const blackRef = useRef<THREE.InstancedMesh>(null);
  const WHITE = 29;
  const glow = useMemo(() => new THREE.Color(accent), [accent]);
  const base = useMemo(() => new THREE.Color("#f4f2ee"), []);
  const tmp = useMemo(() => new THREE.Color(), []);
  const screen = useMemo(() => new THREE.MeshBasicMaterial({ color: accent, toneMapped: false }), [accent]);
  const lit = useRef<number[]>(new Array(WHITE).fill(0));
  const lastBeat = useRef(-1);
  useFrame((state, dt) => {
    const w = whiteRef.current;
    const b = blackRef.current;
    if (!w || !b) return;
    if (!w.userData.ready) {
      const o = new THREE.Object3D();
      for (let i = 0; i < WHITE; i++) {
        o.position.set(-0.66 + i * 0.0465, 0, 0.02);
        o.updateMatrix();
        w.setMatrixAt(i, o.matrix);
        w.setColorAt(i, base);
      }
      let k = 0;
      for (let i = 0; i < WHITE - 1; i++) {
        if ([2, 6].includes(i % 7)) continue;
        o.position.set(-0.66 + i * 0.0465 + 0.023, 0.018, -0.03);
        o.updateMatrix();
        b.setMatrixAt(k++, o.matrix);
      }
      b.count = k;
      w.userData.ready = true;
      b.instanceMatrix.needsUpdate = true;
    }
    const { beat } = beatPhase(state.clock.elapsedTime);
    if (beat !== lastBeat.current) {
      lastBeat.current = beat;
      const n = live.phase === "playing" ? 3 : 1;
      for (let j = 0; j < n; j++) lit.current[Math.floor(Math.random() * WHITE)] = 1;
    }
    for (let i = 0; i < WHITE; i++) {
      lit.current[i] = Math.max(0, lit.current[i] - dt * 2.5);
      w.setColorAt(i, tmp.copy(base).lerp(glow, lit.current[i]));
    }
    if (w.instanceColor) w.instanceColor.needsUpdate = true;
    screen.color.set(accent).multiplyScalar(0.6 + live.hype * 0.8);
  });
  return (
    <group position={[4.3, 1, -2.4]} rotation={[0, -0.45, 0]}>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[0, 0.42, 0]} rotation={[0, 0, s * 0.75]} material={m.dark}>
          <boxGeometry args={[0.05, 1.15, 0.05]} />
        </mesh>
      ))}
      <group position={[0, 0.86, 0]} rotation={[-0.12, 0, 0]}>
        <mesh material={m.dark}>
          <boxGeometry args={[1.52, 0.07, 0.42]} />
        </mesh>
        <instancedMesh ref={whiteRef} args={[undefined, undefined, WHITE]} position={[0, 0.045, 0.06]}>
          <boxGeometry args={[0.043, 0.025, 0.2]} />
          <meshStandardMaterial roughness={0.35} toneMapped={false} />
        </instancedMesh>
        <instancedMesh ref={blackRef} args={[undefined, undefined, WHITE]} position={[0, 0.045, 0.06]}>
          <boxGeometry args={[0.026, 0.03, 0.12]} />
          <meshStandardMaterial color="#0c0c10" roughness={0.3} />
        </instancedMesh>
        <mesh position={[-0.4, 0.04, -0.14]} rotation={[-Math.PI / 2, 0, 0]} material={screen}>
          <planeGeometry args={[0.3, 0.07]} />
        </mesh>
        {Array.from({ length: 6 }, (_, i) => (
          <mesh key={i} position={[0.05 + i * 0.1, 0.05, -0.14]} material={m.chrome}>
            <cylinderGeometry args={[0.018, 0.018, 0.03, 12]} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

/** Machines à flammes au bord de la scène (décor ; les flammes sont dans Pyro). */
export const FLAME_SPOTS: [number, number][] = [
  [-6.4, 2.55],
  [-3.6, 2.6],
  [3.6, 2.6],
  [6.4, 2.55],
];

function FlameMachines() {
  const m = useShared("#ffffff");
  return (
    <group>
      {FLAME_SPOTS.map(([x, z]) => (
        <group key={x} position={[x, 1, z]}>
          <mesh position={[0, 0.12, 0]} material={m.dark}>
            <boxGeometry args={[0.36, 0.24, 0.36]} />
          </mesh>
          <mesh position={[0, 0.27, 0]} material={m.chrome}>
            <cylinderGeometry args={[0.05, 0.07, 0.08, 12]} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/** Décor de scène modélisé : batterie, amplis, synthé, machines à flammes. */
export function StageProps({ artistId }: { artistId: ArtistId }) {
  const def = artistById(artistId);
  const accent = def.light[0];
  return (
    <group>
      <DrumKit accent={accent} />
      <AmpStack x={-6.1} accent={accent} />
      <AmpStack x={6.1} accent={accent} />
      <Keyboard accent={def.light[1] ?? accent} />
      <FlameMachines />
    </group>
  );
}
