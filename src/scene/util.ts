import * as THREE from "three";
import { live } from "../game/live";

/** Phase 0..1 dans le temps courant (calée sur le BPM de la chanson ou d'un tempo de menu). */
export function beatPhase(clockTime: number): { phase: number; beat: number } {
  const playing = live.phase === "playing" || live.phase === "countdown" || live.phase === "paused";
  const t = playing ? live.songTime - live.beatOffset : clockTime;
  const bpm = playing ? live.bpm : 96;
  const b = (t * bpm) / 60;
  return { phase: b - Math.floor(b), beat: Math.floor(b) };
}

export const damp = THREE.MathUtils.damp;

export function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** Pseudo-aléatoire déterministe 0..1 à partir d'un entier. */
export function hash(i: number): number {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

const GOLD = new THREE.Color("#ffd24a");
const WHITE = new THREE.Color("#f4f1ff");
const RED = new THREE.Color("#ff2a2a");

/**
 * Couleur de l'aura selon la qualité lissée (-1 faux .. 1 parfait) :
 * rouge -> blanc neutre -> couleur signature/doré.
 */
export function auraColor(quality: number, signature: THREE.Color, out: THREE.Color): THREE.Color {
  if (quality < 0) return out.copy(WHITE).lerp(RED, Math.min(1, -quality * 1.4));
  const top = signature.clone().lerp(GOLD, 0.35);
  return out.copy(WHITE).lerp(top, smoothstep(0.15, 0.75, quality));
}

/** Texture ronde et douce pour les particules (générée, aucun fichier). */
let dotTexture: THREE.Texture | null = null;
export function getDotTexture(): THREE.Texture {
  if (dotTexture) return dotTexture;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.3, "rgba(255,255,255,0.7)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  dotTexture = new THREE.CanvasTexture(c);
  return dotTexture;
}
