import { getAudioContext, resumeAudio } from "../audio/context";
import { midiToFreq } from "../audio/pitchMath";
import { noteAt, type StudioNote } from "./store";

/**
 * Lecture dans le studio : le morceau via un élément <audio> (vitesse réglable sans changer
 * la hauteur) et une voix guide synthétique qui joue les notes de la partition en cours.
 */
export class StudioPreview {
  readonly audio: HTMLAudioElement;
  private ctx = getAudioContext();
  private osc: OscillatorNode;
  private gain: GainNode;
  private out: GainNode;
  private guideVolume = 0.25;
  private current: StudioNote | null = null;

  constructor(url: string) {
    this.audio = new Audio(url);
    this.audio.preload = "auto";
    this.audio.preservesPitch = true;
    this.out = this.ctx.createGain();
    this.out.gain.value = 1;
    this.out.connect(this.ctx.destination);
    this.gain = this.ctx.createGain();
    this.gain.gain.value = 0;
    const lp = this.ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 2400;
    this.osc = this.ctx.createOscillator();
    this.osc.type = "triangle";
    this.osc.connect(lp).connect(this.gain).connect(this.out);
    this.osc.start();
  }

  get time(): number {
    return this.audio.currentTime;
  }

  get playing(): boolean {
    return !this.audio.paused;
  }

  async play(from?: number): Promise<void> {
    await resumeAudio();
    if (from !== undefined) this.audio.currentTime = Math.max(0, from);
    await this.audio.play();
  }

  pause(): void {
    this.audio.pause();
    this.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.01);
  }

  seek(t: number): void {
    this.audio.currentTime = Math.max(0, Math.min(t, this.audio.duration || t));
  }

  setRate(r: number): void {
    this.audio.playbackRate = r;
  }

  setMusicVolume(v: number): void {
    this.audio.volume = Math.max(0, Math.min(1, v));
  }

  setGuideVolume(v: number): void {
    this.guideVolume = v;
  }

  /** À appeler à chaque image : la voix guide suit la partition. */
  tick(notes: StudioNote[]): void {
    const now = this.ctx.currentTime;
    const n = this.playing ? noteAt(notes, this.time) : null;
    if (n && n.type !== "freestyle") {
      if (n !== this.current) this.osc.frequency.setTargetAtTime(midiToFreq(n.midi), now, 0.008);
      this.gain.gain.setTargetAtTime(this.guideVolume, now, 0.01);
    } else this.gain.gain.setTargetAtTime(0, now, 0.015);
    this.current = n;
  }

  dispose(): void {
    this.audio.pause();
    this.audio.removeAttribute("src");
    this.audio.load();
    try {
      this.osc.stop();
    } catch {
      /* déjà arrêté */
    }
    this.out.disconnect();
  }
}
