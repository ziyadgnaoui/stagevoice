import type { Song } from "../data/types";
import { CrowdChoir } from "./choir";
import { getAudioContext } from "./context";
import { DemoSynth } from "./synth";

/**
 * Lecteur synchronisé : l'horloge de jeu est celle de l'AudioContext, la seule
 * qui reste parfaitement alignée sur ce que le joueur entend.
 * `time()` renvoie la position dans la chanson (négative pendant le décompte).
 * Pause = suspension de l'AudioContext (l'horloge s'arrête avec la musique).
 */
export class SongPlayer {
  private ctx = getAudioContext();
  private master: GainNode;
  private crowdGain: GainNode;
  private crowdSrc: AudioBufferSourceNode | null = null;
  private synth: DemoSynth | null = null;
  private choir: CrowdChoir | null = null;
  private source: AudioBufferSourceNode | null = null;
  private timer: number | null = null;
  private t0 = 0;
  paused = false;
  /** Sortie de la musique (après compresseur) : sert aussi à l'enregistrement de la prise. */
  readonly bus: AudioNode;

  constructor(musicVolume = 0.8) {
    this.master = this.ctx.createGain();
    this.master.gain.value = musicVolume;
    const comp = this.ctx.createDynamicsCompressor();
    this.master.connect(comp).connect(this.ctx.destination);
    this.bus = comp;
    this.crowdGain = this.ctx.createGain();
    this.crowdGain.gain.value = 0;
    this.crowdGain.connect(comp);
  }

  /** Démarre après `leadIn` secondes de décompte. `audio` = buffer décodé (chanson importée). */
  start(song: Song, opts: { leadIn: number; audio?: AudioBuffer | null; guideVolume: number }): void {
    this.stop();
    this.t0 = this.ctx.currentTime + opts.leadIn;
    if (opts.audio) {
      this.source = this.ctx.createBufferSource();
      this.source.buffer = opts.audio;
      this.source.connect(this.master);
      this.source.start(this.t0);
    } else {
      this.synth = new DemoSynth(this.ctx, this.master, opts.guideVolume);
      this.synth.prepare(song, this.t0);
      this.synth.tick();
      this.timer = window.setInterval(() => this.synth?.tick(), 50);
    }
    this.startCrowd();
    this.choir = new CrowdChoir(this.ctx, this.master);
  }

  /** Le public reprend la mélodie (`intensity` 0..1, `midi` null = silence). */
  setChoir(midi: number | null, intensity: number): void {
    this.choir?.set(midi, intensity);
  }

  time(): number {
    return this.ctx.currentTime - this.t0;
  }

  setGuideVolume(v: number): void {
    this.synth?.setGuideVolume(v);
  }

  /** Ambiance du public (bruit filtré), pilotée par la jauge de hype. */
  setCrowdLevel(level: number): void {
    this.crowdGain.gain.setTargetAtTime(0.02 + level * 0.12, this.ctx.currentTime, 0.4);
  }

  async pause(): Promise<void> {
    if (this.paused) return;
    this.paused = true;
    await this.ctx.suspend();
  }

  async resume(): Promise<void> {
    if (!this.paused) return;
    this.paused = false;
    await this.ctx.resume();
  }

  stop(): void {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
    this.synth?.dispose();
    this.synth = null;
    this.choir?.dispose();
    this.choir = null;
    try {
      this.source?.stop();
    } catch {
      /* déjà arrêté */
    }
    this.source?.disconnect();
    this.source = null;
    try {
      this.crowdSrc?.stop();
    } catch {
      /* déjà arrêté */
    }
    this.crowdSrc = null;
    if (this.paused) void this.resume();
  }

  dispose(): void {
    this.stop();
    this.master.disconnect();
    this.crowdGain.disconnect();
  }

  private startCrowd(): void {
    const len = this.ctx.sampleRate * 3;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    // Bruit rose approximatif modulé : un brouhaha de foule.
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + w * 0.029;
      b1 = 0.985 * b1 + w * 0.032;
      b2 = 0.95 * b2 + w * 0.048;
      const swell = 0.6 + 0.4 * Math.sin((i / this.ctx.sampleRate) * 2.1) * Math.sin((i / this.ctx.sampleRate) * 0.7);
      d[i] = (b0 + b1 + b2) * swell;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = 900;
    f.Q.value = 0.6;
    src.connect(f).connect(this.crowdGain);
    src.start();
    this.crowdSrc = src;
  }
}

/** Décode un fichier audio (mp3/wav/ogg) en AudioBuffer. */
export async function decodeAudio(bytes: ArrayBuffer): Promise<AudioBuffer> {
  return getAudioContext().decodeAudioData(bytes.slice(0));
}
