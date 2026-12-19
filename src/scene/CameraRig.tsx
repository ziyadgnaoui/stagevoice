import { useFrame, useThree } from "@react-three/fiber";
import { useRef } from "react";
import * as THREE from "three";
import { live } from "../game/live";
import type { Screen } from "../game/store";
import { damp } from "./util";

/**
 * Caméra :
 *  - menus : face à l'artiste, lente orbite de présentation ;
 *  - en jeu : 3ᵉ personne, derrière l'épaule / trois-quarts, avec une orbite
 *    douce qui s'accélère pendant les refrains et les gros combos ;
 *  - résultats : plan large depuis la scène sur le public.
 */
export function CameraRig({ screen }: { screen: Screen }) {
  const { camera } = useThree();
  const angle = useRef(0);
  const speed = useRef(0.2);
  const look = useRef(new THREE.Vector3(0, 2, 0));
  const pos = useRef(new THREE.Vector3(0, 3, 8));
  const desired = new THREE.Vector3();
  const desiredLook = new THREE.Vector3();

  useFrame((state, dt) => {
    const t = state.clock.elapsedTime;
    const inGame = screen === "playing";
    const combo = Math.min(1, live.combo / 16);
    const targetSpeed = inGame ? 0.18 + (live.chorus ? 0.25 : 0) + combo * 0.3 : 0.12;
    speed.current = damp(speed.current, targetSpeed, 1.5, dt);
    angle.current += speed.current * dt;
    const a = angle.current;

    if (inGame) {
      // Derrière l'artiste (z négatif), décalé de trois-quarts, orbite d'amplitude ±0,5 rad
      const theta = Math.PI + 0.45 + 0.5 * Math.sin(a);
      const r = 5.2 - live.hype * 0.6;
      desired.set(Math.sin(theta) * r, 3.1 + 0.3 * Math.sin(a * 0.7), Math.cos(theta) * r);
      desiredLook.set(0, 1.9, 5);
    } else if (screen === "results") {
      // Face à l'artiste qui célèbre, décalé pour laisser la place au panneau de résultats
      desired.set(-2.2 + Math.sin(t * 0.15) * 0.8, 2.6, 4.2);
      desiredLook.set(-2.6, 2.1, 0);
    } else {
      // Face à l'artiste, orbite lente de présentation
      const theta = 0.5 * Math.sin(a * 0.8);
      const r = screen === "artist" ? 3.8 : 4.6;
      desired.set(Math.sin(theta) * r + (screen === "artist" ? 1.1 : 0), screen === "artist" ? 2.2 : 2.6, Math.cos(theta) * r);
      desiredLook.set(screen === "artist" ? 1.1 : 0, 2.0, 0);
    }
    const lambda = inGame ? 2.5 : 1.8;
    pos.current.x = damp(pos.current.x, desired.x, lambda, dt);
    pos.current.y = damp(pos.current.y, desired.y, lambda, dt);
    pos.current.z = damp(pos.current.z, desired.z, lambda, dt);
    look.current.lerp(desiredLook, 1 - Math.exp(-lambda * dt));
    camera.position.copy(pos.current);
    camera.lookAt(look.current);
  });
  return null;
}
