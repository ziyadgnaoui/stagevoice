import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { artistById, type ArtistId } from "../game/artists";
import { live } from "../game/live";
import { auraColor, damp, getDotTexture, smoothstep } from "./util";

/**
 * Aura du chanteur : halo (sphère fresnel additive), anneau lumineux au sol,
 * particules ascendantes et lumière ponctuelle colorée.
 *  - Parfait / Juste : couleur signature dorée, brillante, particules qui montent
 *  - Moyen : blanc neutre
 *  - Faux : rouge, l'aura vacille et faiblit
 */

const PARTICLES = 260;
const CENTER = new THREE.Vector3(0, 1.95, 0);

export function Aura({ artistId }: { artistId: ArtistId }) {
  const def = artistById(artistId);
  const signature = useMemo(() => new THREE.Color(def.aura), [def]);
  const color = useMemo(() => new THREE.Color(), []);
  const intensity = useRef(0.4);

  const haloMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { uColor: { value: new THREE.Color() }, uIntensity: { value: 0.5 }, uTime: { value: 0 } },
        vertexShader: /* glsl */ `
          varying vec3 vN; varying vec3 vV; varying float vY;
          uniform float uTime;
          void main() {
            vec3 p = position;
            p *= 1.0 + 0.04 * sin(uTime * 3.0 + position.y * 4.0);
            vec4 mv = modelViewMatrix * vec4(p, 1.0);
            vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); vY = position.y;
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor; uniform float uIntensity;
          varying vec3 vN; varying vec3 vV; varying float vY;
          void main() {
            float rim = pow(1.0 - abs(dot(vN, vV)), 3.0);
            float fadeBottom = smoothstep(-0.9, -0.2, vY);
            gl_FragColor = vec4(uColor * rim * fadeBottom * uIntensity, 1.0);
          }
        `,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.FrontSide,
        toneMapped: false,
      }),
    [],
  );

  const ringMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { uColor: { value: new THREE.Color() }, uIntensity: { value: 0.5 }, uTime: { value: 0 } },
        vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor; uniform float uIntensity; uniform float uTime; varying vec2 vUv;
          void main(){
            float d = length(vUv - 0.5) * 2.0;
            float ring = smoothstep(0.12, 0.0, abs(d - 0.7 - 0.05 * sin(uTime * 4.0)));
            float glow = smoothstep(1.0, 0.0, d) * 0.35;
            gl_FragColor = vec4(uColor * (ring + glow) * uIntensity, 1.0);
          }
        `,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    [],
  );

  // Particules : positions/vitesses gérées en JS (260 points, coût négligeable)
  const { geo, vel, life } = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(PARTICLES * 3);
    for (let i = 0; i < PARTICLES; i++) pos[i * 3 + 1] = -100;
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    return { geo: g, vel: new Float32Array(PARTICLES * 3), life: new Float32Array(PARTICLES) };
  }, []);
  const pointsMat = useMemo(
    () =>
      new THREE.PointsMaterial({
        size: 0.12,
        map: getDotTexture(),
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    [],
  );
  const spawnAcc = useRef(0);
  const light = useRef<THREE.PointLight>(null);
  const halo = useRef<THREE.Mesh>(null);

  useFrame((state, dt) => {
    const t = state.clock.elapsedTime;
    const q = live.phase === "playing" ? live.quality : live.phase === "results" ? 0.9 : 0.35;
    auraColor(q, signature, color);
    // Intensité : forte si juste, faible et vacillante si faux
    let target = 0.35 + 0.9 * smoothstep(0, 1, q) + 0.4 * live.hype;
    if (q < -0.2) target = 0.25 + 0.25 * (0.5 + 0.5 * Math.sin(t * 31) * Math.sin(t * 17));
    intensity.current = damp(intensity.current, target, 6, dt);
    const k = intensity.current;

    haloMat.uniforms.uColor.value.copy(color);
    haloMat.uniforms.uIntensity.value = k * 0.55;
    haloMat.uniforms.uTime.value = t;
    ringMat.uniforms.uColor.value.copy(color);
    ringMat.uniforms.uIntensity.value = k;
    ringMat.uniforms.uTime.value = t;
    if (halo.current) halo.current.scale.setScalar(1 + 0.15 * live.volume + 0.1 * Math.max(0, q));
    if (light.current) {
      light.current.color.copy(color);
      light.current.intensity = 6 * k;
    }
    pointsMat.color.copy(color);

    // Émission de particules : seulement quand c'est juste
    const rate = q > 0.3 ? 40 + 160 * smoothstep(0.3, 1, q) * (0.5 + live.hype) : q > -0.2 ? 6 : 0;
    spawnAcc.current += rate * dt;
    const pos = geo.attributes.position.array as Float32Array;
    for (let i = 0; i < PARTICLES; i++) {
      if (life[i] <= 0 && spawnAcc.current >= 1) {
        spawnAcc.current -= 1;
        const a = Math.random() * Math.PI * 2;
        const r = 0.35 + Math.random() * 0.45;
        pos[i * 3] = Math.cos(a) * r;
        pos[i * 3 + 1] = 1.05 + Math.random() * 0.3;
        pos[i * 3 + 2] = Math.sin(a) * r;
        vel[i * 3] = Math.cos(a) * 0.15;
        vel[i * 3 + 1] = 0.9 + Math.random() * 1.4;
        vel[i * 3 + 2] = Math.sin(a) * 0.15;
        life[i] = 1.2 + Math.random() * 1.2;
      }
      if (life[i] > 0) {
        life[i] -= dt;
        pos[i * 3] += vel[i * 3] * dt + Math.sin(t * 3 + i) * 0.003;
        pos[i * 3 + 1] += vel[i * 3 + 1] * dt;
        pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
        if (life[i] <= 0) pos[i * 3 + 1] = -100;
      }
    }
    spawnAcc.current = Math.min(spawnAcc.current, 5);
    geo.attributes.position.needsUpdate = true;
  });

  return (
    <group>
      <mesh ref={halo} position={CENTER} scale={1} material={haloMat}>
        <sphereGeometry args={[0.8, 32, 24]} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 1.02, 0]} material={ringMat}>
        <planeGeometry args={[3, 3]} />
      </mesh>
      <points geometry={geo} material={pointsMat} frustumCulled={false} />
      <pointLight ref={light} position={[0, 2.2, 0.8]} distance={6} decay={1.5} />
    </group>
  );
}
