import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { artistById, type ArtistId } from "../game/artists";
import { live } from "../game/live";
import { beatPhase, damp, getDotTexture, hash } from "./util";

/** Boule à facettes suspendue au-dessus du plateau, et ses reflets qui balaient la scène et le public. */

const CENTER = new THREE.Vector3(0, 4.3, -2.6);
const RADIUS = 0.42;
const TILE = 0.074;
const TRUSS_Y = 8.8;
/** Plateau : dessus à y = 1, de z = -5 à z = 3 ; salle : sol à y = 0. */
const STAGE_TOP = 1;
const STAGE_FRONT_Z = 3;
const STAGE_HALF_W = 8;
const MAX_DIST = 30;
/** Projecteurs avant (pont lumière) qui se reflètent dans les facettes. */
const KEY_LIGHTS = [new THREE.Vector3(-3, 8.6, 2.4), new THREE.Vector3(3, 8.6, 2.4)];

interface Tile {
  pos: THREE.Vector3;
  normal: THREE.Vector3;
}

/** Facettes réparties par anneaux de latitude, comme sur une vraie boule à facettes. */
export function tileLayout(radius = RADIUS, tile = TILE): Tile[] {
  const out: Tile[] = [];
  const rings = Math.round((Math.PI * radius) / tile);
  for (let r = 0; r < rings; r++) {
    const lat = -Math.PI / 2 + ((r + 0.5) / rings) * Math.PI;
    const ringR = Math.cos(lat) * radius;
    const count = Math.max(4, Math.round((2 * Math.PI * ringR) / tile));
    for (let k = 0; k < count; k++) {
      const lon = ((k + (r % 2) * 0.5) / count) * Math.PI * 2;
      const n = new THREE.Vector3(Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon));
      out.push({ pos: n.clone().multiplyScalar(radius), normal: n });
    }
  }
  return out;
}

/**
 * Point d'impact d'un reflet parti du centre de la boule, vers le bas (élévation `el` > 0 sous l'horizon,
 * azimut `az`) : sur le dessus du plateau, sinon sur le sol de la salle. null si trop loin.
 */
export function spotHit(az: number, el: number, out: THREE.Vector3): THREE.Vector3 | null {
  const s = Math.sin(el);
  if (s <= 0.02) return null;
  const dx = Math.cos(el) * Math.cos(az);
  const dz = Math.cos(el) * Math.sin(az);
  let t = (CENTER.y - STAGE_TOP) / s;
  let x = CENTER.x + dx * t;
  let z = CENTER.z + dz * t;
  let y = STAGE_TOP + 0.012;
  if (z >= STAGE_FRONT_Z || Math.abs(x) >= STAGE_HALF_W) {
    t = CENTER.y / s;
    x = CENTER.x + dx * t;
    z = CENTER.z + dz * t;
    y = 0.012;
  }
  if (t > MAX_DIST) return null;
  return out.set(x, y, z);
}

export function DiscoBall({ artistId, quality }: { artistId: ArtistId; quality: "high" | "low" }) {
  const def = artistById(artistId);
  const spotCount = quality === "high" ? 110 : 48;
  const tilesRef = useRef<THREE.InstancedMesh>(null);
  const spotsRef = useRef<THREE.InstancedMesh>(null);
  const spinRef = useRef<THREE.Group>(null);
  const angle = useRef(0);
  const intensity = useRef(0.3);

  const tiles = useMemo(() => tileLayout(), []);
  const spots = useMemo(
    () =>
      Array.from({ length: spotCount }, (_, i) => ({
        az: hash(i * 3 + 1) * Math.PI * 2,
        el: THREE.MathUtils.degToRad(8 + 60 * Math.pow(hash(i * 3 + 2), 0.8)),
        tint: i % 3,
      })),
    [spotCount],
  );
  const { tileGeo, tileMat, spotGeo, spotMat } = useMemo(
    () => ({
      tileGeo: new THREE.BoxGeometry(TILE * 0.9, TILE * 0.9, 0.014),
      tileMat: new THREE.MeshBasicMaterial({ toneMapped: false }),
      spotGeo: new THREE.PlaneGeometry(1, 1),
      spotMat: new THREE.MeshBasicMaterial({
        map: getDotTexture(),
        transparent: true,
        opacity: 0.3,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    }),
    [],
  );
  useEffect(
    () => () => {
      tileGeo.dispose();
      tileMat.dispose();
      spotGeo.dispose();
      spotMat.dispose();
    },
    [tileGeo, tileMat, spotGeo, spotMat],
  );

  const tints = useMemo(() => [new THREE.Color("#ffffff"), new THREE.Color(def.light[0]), new THREE.Color(def.light[1])], [def]);

  // Facettes orientées vers l'extérieur (une seule fois) ; couleurs initiales.
  useEffect(() => {
    const mesh = tilesRef.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    const grey = new THREE.Color(0.25, 0.25, 0.28);
    tiles.forEach((tile, i) => {
      dummy.position.copy(tile.pos);
      dummy.lookAt(tile.pos.clone().multiplyScalar(2));
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, grey);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [tiles]);

  const tmp = useMemo(
    () => ({
      dummy: new THREE.Object3D(),
      color: new THREE.Color(),
      hit: new THREE.Vector3(),
      n: new THREE.Vector3(),
      view: new THREE.Vector3(),
      half: KEY_LIGHTS.map(() => new THREE.Vector3()),
      yAxis: new THREE.Vector3(0, 1, 0),
    }),
    [],
  );

  useFrame((state, dt) => {
    const t = state.clock.elapsedTime;
    const playing = live.phase === "playing";
    const celebrating = performance.now() - live.celebrateAt < 1600 && (playing || live.phase === "results");
    // Rotation : lente au menu, plus vive pendant les refrains.
    angle.current += dt * (playing && live.chorus ? 0.55 : 0.32);
    if (spinRef.current) spinRef.current.rotation.y = angle.current;

    const target = live.phase === "menu" ? 0.38 : live.phase === "results" ? 0.5 : 0.14 + 0.5 * live.hype + (live.chorus ? 0.22 : 0) + (celebrating ? 0.25 : 0);
    intensity.current = damp(intensity.current, Math.min(1, target), 2.5, dt);
    const { phase } = beatPhase(t);
    const pulse = 0.82 + 0.18 * (1 - phase) * (1 - phase);
    const level = intensity.current * pulse;

    // Reflets des projecteurs dans les facettes, vus depuis la caméra.
    const { n, view, half, color, dummy, hit, yAxis } = tmp;
    view.copy(state.camera.position).sub(CENTER).normalize();
    KEY_LIGHTS.forEach((l, k) => half[k].copy(l).sub(CENTER).normalize().add(view).normalize());
    const mesh = tilesRef.current;
    if (mesh?.instanceColor) {
      for (let i = 0; i < tiles.length; i++) {
        n.copy(tiles[i].normal).applyAxisAngle(yAxis, angle.current);
        let g = 0;
        for (const h of half) g += Math.pow(Math.max(0, n.dot(h)), 80);
        const twinkle = Math.pow(Math.max(0, Math.sin(t * 2.1 + hash(i) * 40)), 40) * 0.9;
        const b = 0.2 + 2.6 * g + twinkle * level;
        color.setRGB(b * 0.95, b * 0.96, b);
        mesh.setColorAt(i, color);
      }
      mesh.instanceColor.needsUpdate = true;
    }

    // Taches de lumière qui balaient le plateau et la salle.
    const spotsMesh = spotsRef.current;
    if (!spotsMesh) return;
    spotMat.opacity = level;
    for (let i = 0; i < spots.length; i++) {
      const s = spots[i];
      const az = s.az + angle.current;
      if (!spotHit(az, s.el, hit)) {
        dummy.scale.setScalar(0);
      } else {
        const dist = hit.distanceTo(CENTER);
        const size = 0.1 + 0.02 * dist;
        dummy.position.copy(hit);
        dummy.rotation.set(-Math.PI / 2, 0, -az);
        dummy.scale.set(size / Math.max(0.3, Math.sin(s.el)), size, 1);
      }
      dummy.updateMatrix();
      spotsMesh.setMatrixAt(i, dummy.matrix);
      spotsMesh.setColorAt(i, tints[s.tint]);
    }
    spotsMesh.instanceMatrix.needsUpdate = true;
    if (spotsMesh.instanceColor) spotsMesh.instanceColor.needsUpdate = true;
  });

  const cableLen = TRUSS_Y - (CENTER.y + RADIUS);
  return (
    <group>
      <group position={CENTER}>
        {/* Câble et moteur */}
        <mesh position={[0, RADIUS + cableLen / 2, 0]}>
          <cylinderGeometry args={[0.008, 0.008, cableLen, 6]} />
          <meshStandardMaterial color="#2a2a30" metalness={0.5} roughness={0.5} />
        </mesh>
        <mesh position={[0, RADIUS + 0.04, 0]}>
          <cylinderGeometry args={[0.045, 0.06, 0.1, 12]} />
          <meshStandardMaterial color="#3a3a44" metalness={0.8} roughness={0.3} />
        </mesh>
        <group ref={spinRef}>
          <mesh>
            <sphereGeometry args={[RADIUS * 0.97, 24, 16]} />
            <meshBasicMaterial color="#0c0c10" />
          </mesh>
          <instancedMesh ref={tilesRef} args={[tileGeo, tileMat, tiles.length]} frustumCulled={false} />
        </group>
      </group>
      <instancedMesh key={spotCount} ref={spotsRef} args={[spotGeo, spotMat, spotCount]} frustumCulled={false} renderOrder={2} />
    </group>
  );
}
