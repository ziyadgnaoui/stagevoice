import { useFrame } from "@react-three/fiber";
import { useMemo } from "react";
import * as THREE from "three";
import { artistById, type ArtistId } from "../game/artists";
import { live } from "../game/live";
import { beatPhase } from "./util";

/** Scène : plateau, sol de la salle, structure (truss), mur LED animé, enceintes. */
export function Stage({ artistId }: { artistId: ArtistId }) {
  const def = artistById(artistId);
  const ledMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uBeat: { value: 0 },
          uHype: { value: 0.3 },
          uColA: { value: new THREE.Color(def.light[0]) },
          uColB: { value: new THREE.Color(def.light[1]) },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime; uniform float uBeat; uniform float uHype;
          uniform vec3 uColA; uniform vec3 uColB;
          varying vec2 vUv;
          void main() {
            vec2 grid = vec2(48.0, 18.0);
            vec2 cell = floor(vUv * grid);
            vec2 f = fract(vUv * grid) - 0.5;
            float dotMask = smoothstep(0.42, 0.25, length(f));
            float wave = sin(cell.x * 0.35 + uTime * 1.6) * 0.5 + 0.5;
            float bars = step(cell.y / grid.y, 0.15 + 0.75 * uHype * (0.6 + 0.4 * sin(cell.x * 0.7 + uTime * 3.0)));
            float ring = smoothstep(0.08, 0.0, abs(length((vUv - 0.5) * vec2(2.6, 1.0)) - (0.15 + uBeat * 0.45)));
            vec3 col = mix(uColA, uColB, wave);
            float v = (0.12 + 0.55 * bars + ring * 0.9 * uHype) * dotMask;
            gl_FragColor = vec4(col * v * (0.6 + 0.8 * uHype), 1.0);
          }
        `,
        toneMapped: false,
      }),
    [def],
  );

  const floorMat = useMemo(() => new THREE.MeshStandardMaterial({ color: "#0b0a10", roughness: 0.85 }), []);
  const stageMat = useMemo(() => new THREE.MeshStandardMaterial({ color: "#16141c", roughness: 0.3, metalness: 0.4 }), []);
  const trussMat = useMemo(() => new THREE.MeshStandardMaterial({ color: "#555a66", roughness: 0.4, metalness: 0.8 }), []);
  const edgeMat = useMemo(() => new THREE.MeshBasicMaterial({ color: def.light[0], toneMapped: false }), [def]);

  useFrame((state) => {
    const { phase } = beatPhase(state.clock.elapsedTime);
    ledMat.uniforms.uTime.value = state.clock.elapsedTime;
    ledMat.uniforms.uBeat.value = phase;
    ledMat.uniforms.uHype.value = live.hype;
    edgeMat.color.set(def.light[0]).multiplyScalar(0.4 + live.hype * 1.2 * (1 - phase * 0.5));
  });

  return (
    <group>
      {/* Sol de la salle */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 10]} material={floorMat}>
        <planeGeometry args={[60, 50]} />
      </mesh>
      {/* Plateau */}
      <mesh position={[0, 0.5, -1]} material={stageMat}>
        <boxGeometry args={[16, 1, 8]} />
      </mesh>
      <mesh position={[0, 1.005, 3.0]} material={edgeMat}>
        <boxGeometry args={[16, 0.03, 0.06]} />
      </mesh>
      {/* Mur LED */}
      <mesh position={[0, 5.2, -4.8]} material={ledMat}>
        <planeGeometry args={[15, 6.5]} />
      </mesh>
      {/* Truss */}
      {[-7.6, 7.6].map((x) => (
        <mesh key={x} position={[x, 4.5, -1]} material={trussMat}>
          <boxGeometry args={[0.3, 9, 0.3]} />
        </mesh>
      ))}
      <mesh position={[0, 8.8, -1]} material={trussMat}>
        <boxGeometry args={[15.5, 0.3, 0.3]} />
      </mesh>
      <mesh position={[0, 8.8, 2.4]} material={trussMat}>
        <boxGeometry args={[15.5, 0.3, 0.3]} />
      </mesh>
      {/* Enceintes */}
      {[-9.2, 9.2].map((x) => (
        <group key={x} position={[x, 0, 1.5]}>
          {[0, 1, 2].map((k) => (
            <mesh key={k} position={[0, 0.8 + k * 1.5, 0]}>
              <boxGeometry args={[1.6, 1.45, 1.2]} />
              <meshStandardMaterial color="#111116" roughness={0.7} />
            </mesh>
          ))}
        </group>
      ))}
      {/* Retours de scène */}
      {[-1.4, 1.4].map((x) => (
        <mesh key={x} position={[x, 1.2, 2.3]} rotation={[-0.5, x > 0 ? -0.3 : 0.3, 0]}>
          <boxGeometry args={[0.9, 0.4, 0.5]} />
          <meshStandardMaterial color="#121218" roughness={0.6} />
        </mesh>
      ))}
    </group>
  );
}
