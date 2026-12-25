import { create } from "zustand";
import { getAudioContext } from "./context";

/**
 * « Réécoute » : enregistre la prestation (musique + voix du micro) pendant la
 * partie pour la réécouter à l'écran de fin.
 *
 * - La musique est retardée de la latence micro : la voix, qui arrive en retard
 *   sur ce que le joueur entend, retombe ainsi pile sur le temps.
 * - La voix passe par un petit traitement « studio » (compression douce + réverbe).
 * - Tout reste en mémoire dans cette fenêtre : rien n'est envoyé ni écrit sur le
 *   disque sans que le joueur clique sur « Télécharger ».
 */
export interface Take {
  url: string;
  blob: Blob;
  mime: string;
  /** Temps de chanson (s) = position de lecture + offset. */
  offset: number;
  /** Durée réelle de l'enregistrement (s), mesurée à l'horloge audio. */
  duration: number;
}

interface TakeState {
  take: Take | null;
  /** Un enregistrement est en cours ou en cours de finalisation. */
  pending: boolean;
  set(take: Take | null): void;
  setPending(pending: boolean): void;
}

export const useTake = create<TakeState>((set, get) => ({
  take: null,
  pending: false,
  set(take) {
    const old = get().take;
    if (old && old !== take) URL.revokeObjectURL(old.url);
    set({ take });
  },
  setPending(pending) {
    set({ pending });
  },
}));

const MIME_CANDIDATES = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"];

function pickMime(): string | null {
  if (typeof MediaRecorder === "undefined") return null;
  for (const m of MIME_CANDIDATES) if (MediaRecorder.isTypeSupported(m)) return m;
  return "";
}

/** Réponse impulsionnelle synthétique (petite salle) pour la réverbe de la voix. */
function roomImpulse(ctx: BaseAudioContext, seconds = 1.6, decay = 0.42): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const pre = Math.floor(ctx.sampleRate * 0.012);
  const ir = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    for (let i = pre; i < len; i++) {
      const t = (i - pre) / ctx.sampleRate;
      d[i] = (Math.random() * 2 - 1) * Math.exp(-t / decay);
    }
  }
  return ir;
}

export class TakeRecorder {
  static get supported(): boolean {
    return pickMime() !== null && typeof getAudioContext().createMediaStreamDestination === "function";
  }

  private ctx = getAudioContext();
  private dest: MediaStreamAudioDestinationNode;
  private nodes: AudioNode[] = [];
  private rec: MediaRecorder;
  private chunks: Blob[] = [];
  private mime: string;
  private startedAt = 0;
  private pausedFor = 0;
  private pausedAt = 0;
  private disposed = false;

  /**
   * @param music  bus de la musique (après compresseur)
   * @param voice  sortie du micro (après gain)
   * @param latency retard de la voix sur la musique, en secondes
   */
  constructor(music: AudioNode, voice: AudioNode, latency: number) {
    const ctx = this.ctx;
    this.dest = ctx.createMediaStreamDestination();
    // Limiteur final : un micro poussé fort ne doit pas saturer la prise.
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -6;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.12;
    limiter.connect(this.dest);

    const delay = ctx.createDelay(1);
    delay.delayTime.value = Math.max(0, Math.min(0.95, latency));
    const musicGain = ctx.createGain();
    musicGain.gain.value = 0.75;
    music.connect(delay).connect(musicGain).connect(limiter);

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -24;
    comp.ratio.value = 3;
    comp.attack.value = 0.005;
    comp.release.value = 0.2;
    const voiceGain = ctx.createGain();
    voiceGain.gain.value = 1.5;
    const verb = ctx.createConvolver();
    verb.buffer = roomImpulse(ctx);
    const wet = ctx.createGain();
    wet.gain.value = 0.22;
    voice.connect(comp).connect(voiceGain);
    voiceGain.connect(limiter);
    voiceGain.connect(verb).connect(wet).connect(limiter);

    this.nodes = [delay, musicGain, comp, voiceGain, verb, wet, limiter];
    this.disconnectSources = () => {
      try {
        music.disconnect(delay);
      } catch {
        /* déjà déconnecté */
      }
      try {
        voice.disconnect(comp);
      } catch {
        /* déjà déconnecté */
      }
    };

    this.mime = pickMime() ?? "";
    this.rec = new MediaRecorder(this.dest.stream, this.mime ? { mimeType: this.mime, audioBitsPerSecond: 128000 } : undefined);
    this.rec.ondataavailable = (e) => {
      if (e.data.size > 0) this.chunks.push(e.data);
    };
  }

  private disconnectSources: () => void;

  /** `songTime` = position de la chanson au moment du démarrage (négative pendant le décompte). */
  start(songTime: number, latency: number): void {
    this.offset = songTime - latency;
    this.startedAt = this.ctx.currentTime;
    this.rec.start(1000);
    useTake.getState().setPending(true);
  }

  private offset = 0;

  pause(): void {
    if (this.rec.state === "recording") {
      this.rec.pause();
      this.pausedAt = this.ctx.currentTime;
    }
  }

  resume(): void {
    if (this.rec.state === "paused") {
      this.rec.resume();
      this.pausedFor += this.ctx.currentTime - this.pausedAt;
    }
  }

  /** Arrête l'enregistrement et publie la prise dans `useTake`. */
  finish(): Promise<Take | null> {
    if (this.disposed || this.rec.state === "inactive") {
      useTake.getState().setPending(false);
      return Promise.resolve(null);
    }
    const duration = this.ctx.currentTime - this.startedAt - this.pausedFor;
    return new Promise((resolve) => {
      this.rec.onstop = () => {
        // Type sans paramètre « codecs » : sinon Chromium ignore le nom de fichier au téléchargement.
        const type = (this.mime || this.chunks[0]?.type || "audio/webm").split(";")[0];
        const blob = new Blob(this.chunks, { type });
        this.chunks = [];
        this.teardown();
        useTake.getState().setPending(false);
        if (blob.size < 2000) return resolve(null);
        const take: Take = { url: URL.createObjectURL(blob), blob, mime: blob.type, offset: this.offset, duration };
        useTake.getState().set(take);
        resolve(take);
      };
      this.rec.stop();
    });
  }

  /** Abandonne la prise (partie quittée en cours de route). */
  discard(): void {
    if (this.disposed) return;
    this.rec.ondataavailable = null;
    this.rec.onstop = null;
    if (this.rec.state !== "inactive") this.rec.stop();
    this.chunks = [];
    this.teardown();
    useTake.getState().setPending(false);
  }

  private teardown(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.disconnectSources();
    for (const n of this.nodes) n.disconnect();
    this.dest.stream.getTracks().forEach((t) => t.stop());
  }
}

/** Extension de fichier correspondant au format de la prise. */
export function takeExtension(mime: string): string {
  return mime.includes("ogg") ? "ogg" : mime.includes("mp4") ? "m4a" : "webm";
}
