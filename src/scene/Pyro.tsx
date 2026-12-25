import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { artistById, type ArtistId } from "../game/artists";
import { live } from "../game/live";
import { FLAME_SPOTS } from "./StageProps";

const FLAMES = 900;
const CONFETTI = 520;

/**
 * Pyrotechnie : colonnes de flammes (paliers de combo, refrains avec une salle chaude)
 * et pluie de confettis (fin de chanson réussie, multiplicateur x4).
 */
export function Pyro({ artistId }: { artistId: ArtistId }) {
  const def = artistById(artistId);
  const light = useRef<THREE.PointLight>(null);
  const state = useRef({ lastCelebrate: -1e9, chorus: false, burstUntil: 0, confettiAt: -1e9, resultsDone: false, cursor: 0 });

  const flames = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(FLAMES * 3);
    const life = new Float32Array(FLAMES);
    const size = new Float32Array(FLAMES);
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("aLife", new THREE.BufferAttribute(life, 1));
    geo.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute float aLife; attribute float aSize; varying float vLife;
        void main() {
          vLife = aLife;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * (260.0 / -mv.z) * (0.35 + aLife);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying float vLife;
        void main() {
          if (vLife <= 0.0) discard;
          float d = length(gl_PointCoord - 0.5);
          float a = smoothstep(0.5, 0.0, d);
          vec3 hot = vec3(1.0, 0.93, 0.65), mid = vec3(1.0, 0.5, 0.08), cold = vec3(0.75, 0.1, 0.02);
          vec3 col = vLife > 0.6 ? mix(mid, hot, (vLife - 0.6) / 0.4) : mix(cold, mid, vLife / 0.6);
          gl_FragColor = vec4(col * 2.4, a * min(1.0, vLife * 1.6));
        }`,
    });
    const vel = new Float32Array(FLAMES * 3);
    return { geo, mat, pos, life, size, vel };
  }, []);

  const confetti = useMemo(() => {
    const geo = new THREE.PlaneGeometry(0.07, 0.12);
    const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false });
    const mesh = new THREE.InstancedMesh(geo, mat, CONFETTI);
    mesh.frustumCulled = false;
    const palette = [def.light[0], def.light[1] ?? "#ffffff", "#ffd24a", "#ffffff", "#67e8f9", "#f472b6"].map((c) => new THREE.Color(c));
    const data = Array.from({ length: CONFETTI }, (_, i) => ({
      p: new THREE.Vector3(0, -10, 0),
      v: new THREE.Vector3(),
      r: new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6),
      w: new THREE.Vector3((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8),
      alive: false,
      phase: Math.random() * 6.28,
      c: palette[i % palette.length],
    }));
    data.forEach((d, i) => mesh.setColorAt(i, d.c));
    return { mesh, data, dummy: new THREE.Object3D() };
  }, [def]);

  useFrame((frame, dtRaw) => {
    const dt = Math.min(0.05, dtRaw);
    const now = performance.now();
    const s = state.current;
    // Déclencheurs
    const active = live.phase === "playing" || live.phase === "results";
    if (live.celebrateAt !== s.lastCelebrate) {
      s.lastCelebrate = live.celebrateAt;
      if (active && now - live.celebrateAt < 500) {
        s.burstUntil = now + 1100;
        if (live.multiplier >= 4 || live.phase === "results") s.confettiAt = now;
      }
    }
    if (live.chorus && !s.chorus && live.hype > 0.45) s.burstUntil = now + 1300;
    s.chorus = live.chorus;
    if (live.phase === "results" && !s.resultsDone) {
      s.resultsDone = true;
      if (live.hype > 0.4) s.confettiAt = now;
    }
    if (live.phase !== "results") s.resultsDone = false;

    // Flammes
    const f = flames;
    const burning = now < s.burstUntil;
    if (burning) {
      for (const [x, z] of FLAME_SPOTS) {
        for (let k = 0; k < 9; k++) {
          const i = s.cursor;
          s.cursor = (s.cursor + 1) % FLAMES;
          f.pos[i * 3] = x + (Math.random() - 0.5) * 0.1;
          f.pos[i * 3 + 1] = 1.32;
          f.pos[i * 3 + 2] = z + (Math.random() - 0.5) * 0.1;
          f.vel[i * 3] = (Math.random() - 0.5) * 0.9;
          f.vel[i * 3 + 1] = 6.5 + Math.random() * 3.5;
          f.vel[i * 3 + 2] = (Math.random() - 0.5) * 0.9;
          f.life[i] = 1;
          f.size[i] = 0.9 + Math.random() * 0.9;
        }
      }
    }
    let alive = 0;
    for (let i = 0; i < FLAMES; i++) {
      if (f.life[i] <= 0) continue;
      alive++;
      f.life[i] -= dt / 0.75;
      f.vel[i * 3 + 1] *= 0.965;
      f.pos[i * 3] += f.vel[i * 3] * dt;
      f.pos[i * 3 + 1] += f.vel[i * 3 + 1] * dt;
      f.pos[i * 3 + 2] += f.vel[i * 3 + 2] * dt;
    }
    if (alive || burning) {
      f.geo.attributes.position.needsUpdate = true;
      f.geo.attributes.aLife.needsUpdate = true;
      f.geo.attributes.aSize.needsUpdate = true;
    }
    if (light.current) light.current.intensity = THREE.MathUtils.damp(light.current.intensity, burning ? 60 : 0, 8, dt);

    // Confettis
    const c = confetti;
    if (s.confettiAt > 0 && now - s.confettiAt < 2500) {
      for (let k = 0; k < 6; k++) {
        const d = c.data.find((x) => !x.alive);
        if (!d) break;
        d.alive = true;
        d.p.set((Math.random() - 0.5) * 18, 9 + Math.random() * 3, -2 + Math.random() * 12);
        d.v.set((Math.random() - 0.5) * 0.6, -1.2 - Math.random() * 0.9, (Math.random() - 0.5) * 0.6);
      }
    }
    let any = false;
    c.data.forEach((d, i) => {
      if (!d.alive) {
        c.dummy.position.set(0, -50, 0);
        c.dummy.scale.setScalar(0);
      } else {
        any = true;
        d.p.addScaledVector(d.v, dt);
        d.p.x += Math.sin(frame.clock.elapsedTime * 2 + d.phase) * 0.4 * dt;
        d.r.x += d.w.x * dt;
        d.r.y += d.w.y * dt;
        d.r.z += d.w.z * dt;
        if (d.p.y < 0.05) d.alive = false;
        c.dummy.position.copy(d.p);
        c.dummy.rotation.copy(d.r);
        c.dummy.scale.setScalar(1);
      }
      c.dummy.updateMatrix();
      c.mesh.setMatrixAt(i, c.dummy.matrix);
    });
    if (any || c.mesh.userData.any) c.mesh.instanceMatrix.needsUpdate = true;
    c.mesh.userData.any = any;
  });

  return (
    <group>
      <points geometry={flames.geo} material={flames.mat} frustumCulled={false} />
      <primitive object={confetti.mesh} />
      <pointLight ref={light} position={[0, 3.2, 3]} color="#ff8a2a" intensity={0} distance={18} decay={1.6} />
    </group>
  );
}
