import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { artistById, type ArtistId } from "../game/artists";
import { live } from "../game/live";
import { beatPhase, damp, smoothstep } from "./util";

/**
 * Projecteurs : faisceaux "volumétriques" (cônes additifs avec dégradé le long du
 * faisceau et bords adoucis) + quelques vraies SpotLight pour éclairer l'artiste.
 * Intensité et balayage suivent la justesse, la hype et le tempo.
 */

const BEAM_COUNT = 8;

function makeBeamMaterial(color: THREE.Color) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: color.clone() }, uIntensity: { value: 0.5 } },
    vertexShader: /* glsl */ `
      varying float vAlong; varying vec3 vNormalV; varying vec3 vViewDir;
      void main() {
        vAlong = uv.y;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewDir = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uIntensity;
      varying float vAlong; varying vec3 vNormalV; varying vec3 vViewDir;
      void main() {
        float edge = pow(abs(dot(vNormalV, vViewDir)), 1.6);
        float fade = pow(vAlong, 1.4);
        gl_FragColor = vec4(uColor * uIntensity * edge * fade * 0.55, 1.0);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
}

export function StageLights({ artistId }: { artistId: ArtistId }) {
  const def = artistById(artistId);
  const colors = useMemo(() => def.light.map((c) => new THREE.Color(c)), [def]);
  const beams = useRef<(THREE.Group | null)[]>([]);
  const mats = useMemo(() => Array.from({ length: BEAM_COUNT }, (_, i) => makeBeamMaterial(colors[i % 2])), [colors]);
  const geo = useMemo(() => {
    // Cône ouvert, sommet en haut (origine), qui s'ouvre vers le bas.
    const g = new THREE.ConeGeometry(1.6, 11, 24, 1, true);
    g.translate(0, -5.5, 0);
    return g;
  }, []);
  const key = useRef<THREE.SpotLight>(null);
  const keyTarget = useMemo(() => new THREE.Object3D(), []);
  const rim = useRef<THREE.SpotLight>(null);
  const level = useRef(0.5);
  const red = useMemo(() => new THREE.Color("#ff2020"), []);

  useFrame((state, dt) => {
    const t = state.clock.elapsedTime;
    const { phase } = beatPhase(t);
    const q = live.quality;
    const playing = live.phase === "playing";
    // Justesse -> intensité : faux = projecteurs qui baissent
    const targetLevel = playing ? 0.35 + 0.45 * smoothstep(-0.8, 0.9, q) + 0.35 * live.hype : 0.7;
    level.current = damp(level.current, targetLevel, 3, dt);
    const pulse = 1 + 0.35 * Math.pow(1 - phase, 3) * (0.3 + live.hype);
    const sweepSpeed = 0.5 + live.hype * 0.9 + (live.chorus ? 0.6 : 0);

    beams.current.forEach((g, i) => {
      if (!g) return;
      const side = i % 2 === 0 ? 1 : -1;
      const sync = q > 0.6 && playing; // en rythme quand c'est juste
      const ph = sync ? t * sweepSpeed : t * sweepSpeed * (0.7 + i * 0.13) + i;
      g.rotation.z = side * (0.25 + 0.35 * Math.sin(ph)) ;
      g.rotation.x = 0.35 + 0.25 * Math.sin(ph * 0.7 + i);
      const m = mats[i];
      m.uniforms.uIntensity.value = level.current * pulse * (i % 3 === 0 ? 1.1 : 0.85);
      const base = colors[i % 2];
      m.uniforms.uColor.value.copy(base).lerp(red, q < -0.2 ? Math.min(0.8, -q) : 0);
    });

    if (key.current) {
      key.current.intensity = 40 * (0.5 + level.current);
      key.current.color.copy(colors[0]).lerp(new THREE.Color("#ffffff"), 0.6);
    }
    if (rim.current) rim.current.intensity = 30 * level.current * pulse;
  });

  return (
    <group>
      {Array.from({ length: BEAM_COUNT }, (_, i) => {
        const x = -6.5 + (13 * i) / (BEAM_COUNT - 1);
        return (
          <group key={i} position={[x, 8.6, i % 2 === 0 ? -1 : 2.4]} ref={(el) => { beams.current[i] = el; }}>
            <mesh geometry={geo} material={mats[i]} />
            <mesh position={[0, -0.1, 0]}>
              <cylinderGeometry args={[0.22, 0.28, 0.4, 10]} />
              <meshStandardMaterial color="#202026" metalness={0.8} roughness={0.3} />
            </mesh>
          </group>
        );
      })}
      <primitive object={keyTarget} position={[0, 1.8, 0]} />
      <spotLight ref={key} position={[0, 8.5, 6]} angle={0.35} penumbra={0.7} distance={30} decay={1.2} target={keyTarget} />
      <spotLight ref={rim} position={[0, 8.5, -3]} angle={0.5} penumbra={0.8} distance={25} decay={1.2} color={def.light[1]} target={keyTarget} />
    </group>
  );
}
