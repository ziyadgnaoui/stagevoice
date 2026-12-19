import type { VoiceSample, VoiceSource } from "./voice";

/**
 * Voix simulée pour jouer sans micro (mode debug).
 * - Clavier façon piano : A W S E D F T G Y H U J = Do … Si (dispositions AZERTY
 *   et QWERTY gérées via `event.code`), flèches haut/bas = décaler d'une octave.
 * - Mode "auto" : chante la note cible avec une erreur aléatoire réglable.
 * - Décalage manuel en cents (slider) pour tester les seuils de justesse.
 */
const KEY_TO_SEMITONE: Record<string, number> = {
  KeyA: 0, KeyW: 1, KeyS: 2, KeyE: 3, KeyD: 4, KeyF: 5,
  KeyT: 6, KeyG: 7, KeyY: 8, KeyH: 9, KeyU: 10, KeyJ: 11,
};

export class DebugVoice implements VoiceSource {
  auto = false;
  /** Écart-type de l'erreur du mode auto, en cents. */
  autoErrorCents = 15;
  /** Décalage permanent ajouté à la note simulée (slider). */
  detuneCents = 0;
  octave = 4;
  /** Note cible courante (fournie par le moteur de jeu pour le mode auto). */
  target: number | null = null;

  private held: string[] = [];
  private drift = 0;
  private attached = false;

  private onDown = (e: KeyboardEvent) => {
    if (e.repeat) return;
    if (e.code === "ArrowUp") this.octave = Math.min(6, this.octave + 1);
    else if (e.code === "ArrowDown") this.octave = Math.max(2, this.octave - 1);
    else if (e.code in KEY_TO_SEMITONE && !this.held.includes(e.code)) this.held.push(e.code);
  };
  private onUp = (e: KeyboardEvent) => {
    this.held = this.held.filter((c) => c !== e.code);
  };
  private onBlur = () => {
    this.held = [];
  };

  attach(): void {
    if (this.attached) return;
    window.addEventListener("keydown", this.onDown);
    window.addEventListener("keyup", this.onUp);
    window.addEventListener("blur", this.onBlur);
    this.attached = true;
  }

  detach(): void {
    window.removeEventListener("keydown", this.onDown);
    window.removeEventListener("keyup", this.onUp);
    window.removeEventListener("blur", this.onBlur);
    this.held = [];
    this.attached = false;
  }

  get keyHeld(): boolean {
    return this.held.length > 0;
  }

  sample(): VoiceSample {
    let midi: number | null = null;
    if (this.held.length > 0) {
      const code = this.held[this.held.length - 1];
      midi = 12 * (this.octave + 1) + KEY_TO_SEMITONE[code];
    } else if (this.auto && this.target !== null) {
      // Marche aléatoire lissée : simule une voix qui flotte autour de la cible.
      // AR(1) : écart-type stationnaire = autoErrorCents.
      const a = 0.92;
      this.drift = a * this.drift + Math.sqrt(1 - a * a) * this.autoErrorCents * gaussian();
      midi = this.target - 12 + this.drift / 100; // une octave plus bas : la tolérance modulo 12 s'applique
    }
    if (midi === null) return { db: -80, aboveGate: false, midi: null, clarity: 0 };
    midi += this.detuneCents / 100;
    return { db: -18 + Math.random() * 4, aboveGate: true, midi, clarity: 0.95 };
  }
}

function gaussian(): number {
  const u = 1 - Math.random();
  const v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
