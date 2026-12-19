import { useFrame } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { live } from "../game/live";
import { beatPhase, damp, hash, smoothstep } from "./util";

/**
 * Public en InstancedMesh (5 maillages instanciés : corps, têtes, bras gauche/droit,
 * téléphones/briquets). La jauge de hype pilote :
 *  - le remplissage : de 10 % à 100 % de la salle, les places de devant d'abord ;
 *    les spectateurs qui partent reculent et rétrécissent, les nouveaux arrivent du fond ;
 *  - l'agitation : sauts sur le tempo, bras levés, lumières de téléphones ;
 *  - les fausses notes en série : le public s'assoit / se tasse.
 */

const COUNT = 480;
const SHIRTS = ["#3a3f5c", "#5c2a3f", "#2a5c4a", "#6b5a2a", "#2b2b33", "#46306b", "#7a3030", "#305a7a", "#5a5a5a"];

interface Person {
  x: number;
  z: number;
  height: number;
  seed: number;
  presence: number;
  sit: number;
}

const tmp = new THREE.Object3D();
const tmpColor = new THREE.Color();

export function Crowd() {
  const bodies = useRef<THREE.InstancedMesh>(null);
  const heads = useRef<THREE.InstancedMesh>(null);
  const armsL = useRef<THREE.InstancedMesh>(null);
  const armsR = useRef<THREE.InstancedMesh>(null);
  const phones = useRef<THREE.InstancedMesh>(null);
  const smoothedHype = useRef(live.hype);
  // Pivot à l'épaule : le bras pend vers -y.
  const armGeo = useMemo(() => new THREE.BoxGeometry(0.08, 0.45, 0.08).translate(0, -0.22, 0), []);
  const armMat = useMemo(() => new THREE.MeshStandardMaterial({ color: "#2c2c38", roughness: 0.9, flatShading: true }), []);

  // Places triées par "désirabilité" : devant et au centre d'abord.
  const people = useMemo<Person[]>(() => {
    const list: Person[] = [];
    const rows = 16;
    const perRow = COUNT / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < perRow; c++) {
        const i = r * perRow + c;
        const width = 9 + r * 0.55;
        const x = -width + (2 * width * (c + 0.5)) / perRow + (hash(i) - 0.5) * 0.5;
        const z = 4.6 + r * 1.05 + (hash(i + 99) - 0.5) * 0.4;
        list.push({ x, z, height: 0.9 + hash(i + 7) * 0.25, seed: hash(i + 3), presence: 0, sit: 0 });
      }
    }
    list.sort((a, b) => a.z * 1.6 + Math.abs(a.x) * 0.5 - (b.z * 1.6 + Math.abs(b.x) * 0.5));
    return list;
  }, []);

  useLayoutEffect(() => {
    const b = bodies.current;
    const h = heads.current;
    if (!b || !h) return;
    people.forEach((p, i) => {
      b.setColorAt(i, tmpColor.set(SHIRTS[Math.floor(p.seed * SHIRTS.length)]));
      h.setColorAt(i, tmpColor.setHSL(0.07, 0.35 + p.seed * 0.2, 0.3 + hash(i + 11) * 0.35));
    });
    if (b.instanceColor) b.instanceColor.needsUpdate = true;
    if (h.instanceColor) h.instanceColor.needsUpdate = true;
  }, [people]);

  useFrame((state, dt) => {
    const b = bodies.current, h = heads.current, al = armsL.current, ar = armsR.current, ph = phones.current;
    if (!b || !h || !al || !ar || !ph) return;
    const t = state.clock.elapsedTime;
    const hype = (smoothedHype.current = damp(smoothedHype.current, live.hype, 1.5, dt));
    const fill = 0.1 + 0.9 * hype;
    const agitation = smoothstep(0.25, 0.95, hype);
    const { phase } = beatPhase(t);
    const sitting = live.phase === "playing" && live.quality < -0.4 && hype < 0.35;
    const lights = smoothstep(0.55, 0.85, hype);

    for (let i = 0; i < COUNT; i++) {
      const p = people[i];
      const wanted = i < fill * COUNT ? 1 : 0;
      p.presence = damp(p.presence, wanted, 1.2 + p.seed, dt);
      p.sit = damp(p.sit, sitting && p.seed < 0.7 ? 1 : 0, 2, dt);
      const pres = p.presence;
      const s = pres < 0.02 ? 0 : smoothstep(0, 0.6, pres);

      // Saut sur le tempo, décalé selon la personne
      const jumper = p.seed < agitation;
      const ph2 = (phase + p.seed * 0.15) % 1;
      const jump = jumper ? Math.pow(Math.max(0, Math.sin(ph2 * Math.PI)), 2) * 0.35 * agitation : 0;
      const sway = Math.sin(t * (1 + p.seed) + p.seed * 10) * 0.05;
      const z = p.z + (1 - pres) * 7; // ceux qui partent reculent vers le fond
      const sitDrop = p.sit * 0.45;
      const height = p.height * (1 - p.sit * 0.35);

      tmp.position.set(p.x + sway, height * 0.5 + jump - sitDrop * 0.3, z);
      tmp.rotation.set(0, Math.PI + (p.seed - 0.5) * 0.6, sway);
      tmp.scale.set(s, s * height, s);
      tmp.updateMatrix();
      b.setMatrixAt(i, tmp.matrix);

      const headY = height + 0.32 + jump - sitDrop * 0.3;
      tmp.position.set(p.x + sway * 1.5, headY, z);
      tmp.scale.setScalar(s);
      tmp.updateMatrix();
      h.setMatrixAt(i, tmp.matrix);

      // Bras : levés si agité, sinon le long du corps
      const armsUp = hash(i + 51) < agitation * 0.9 ? 1 : 0;
      const wave = Math.sin(t * 5 + p.seed * 20) * 0.35 * armsUp;
      const shoulderY = height + 0.1 + jump - sitDrop * 0.3;
      for (const [mesh, side] of [[al, 1], [ar, -1]] as const) {
        const lift = armsUp ? 2.7 + wave * side : 0.15;
        tmp.position.set(p.x + sway + side * 0.2, shoulderY, z);
        tmp.rotation.set(0, 0, side * lift);
        tmp.scale.set(s, s, s);
        tmp.updateMatrix();
        mesh.setMatrixAt(i, tmp.matrix);
      }

      // Téléphone / briquet dans la main droite des plus enthousiastes
      const phone = armsUp && hash(i + 77) < lights ? 1 : 0;
      const ps = s * phone;
      const liftR = 2.7 - wave;
      tmp.position.set(p.x + sway - 0.2 - Math.sin(liftR) * 0.47, shoulderY - Math.cos(liftR) * 0.47, z);
      tmp.rotation.set(0, 0, 0);
      tmp.scale.setScalar(ps);
      tmp.updateMatrix();
      ph.setMatrixAt(i, tmp.matrix);
    }
    b.instanceMatrix.needsUpdate = true;
    h.instanceMatrix.needsUpdate = true;
    al.instanceMatrix.needsUpdate = true;
    ar.instanceMatrix.needsUpdate = true;
    ph.instanceMatrix.needsUpdate = true;
    (ph.material as THREE.MeshBasicMaterial).color.setHSL(0.12, 0.6, 0.6 + 0.2 * Math.sin(t * 9));
  });

  return (
    <group>
      <instancedMesh ref={bodies} args={[undefined, undefined, COUNT]} frustumCulled={false}>
        <capsuleGeometry args={[0.2, 0.6, 2, 6]} />
        <meshStandardMaterial roughness={0.9} flatShading />
      </instancedMesh>
      <instancedMesh ref={heads} args={[undefined, undefined, COUNT]} frustumCulled={false}>
        <icosahedronGeometry args={[0.15, 0]} />
        <meshStandardMaterial roughness={0.8} flatShading />
      </instancedMesh>
      {[armsL, armsR].map((ref, k) => (
        <instancedMesh key={k} ref={ref} args={[armGeo, armMat, COUNT]} frustumCulled={false} />
      ))}
      <instancedMesh ref={phones} args={[undefined, undefined, COUNT]} frustumCulled={false}>
        <boxGeometry args={[0.07, 0.11, 0.02]} />
        <meshBasicMaterial color="#fff3c4" toneMapped={false} />
      </instancedMesh>
    </group>
  );
}
