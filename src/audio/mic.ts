import { getAudioContext } from "./context";
import { freqToMidi, rmsToDb } from "./pitchMath";
import type { VoiceSample, VoiceSource } from "./voice";
import { rms, YinDetector } from "./yin";

const BUFFER_SIZE = 2048;

export interface MicDevice {
  deviceId: string;
  label: string;
}

/**
 * Capture micro : getUserMedia -> GainNode -> AnalyserNode.
 * `sample()` est appelé par la boucle de jeu (~60 Hz) : on lit la fenêtre
 * temporelle courante, on calcule le niveau, on applique le noise gate puis YIN.
 * Un filtre médian sur 3 valeurs supprime les sauts de détection isolés.
 */
export class MicInput implements VoiceSource {
  private stream: MediaStream | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private gain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private buf = new Float32Array(BUFFER_SIZE);
  private detector = new YinDetector(BUFFER_SIZE);
  private history: number[] = [];

  noiseGateDb = -45;
  clarityMin = 0.8;

  static async listDevices(): Promise<MicDevice[]> {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices
      .filter((d) => d.kind === "audioinput")
      .map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Micro ${i + 1}` }));
  }

  get active(): boolean {
    return this.stream !== null;
  }

  async start(deviceId?: string, gainValue = 1): Promise<void> {
    this.stop();
    const ctx = getAudioContext();
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: deviceId ? { exact: deviceId } : undefined,
        // Ces traitements déforment la hauteur : on les coupe.
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });
    this.source = ctx.createMediaStreamSource(this.stream);
    this.gain = ctx.createGain();
    this.gain.gain.value = gainValue;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = BUFFER_SIZE;
    this.source.connect(this.gain).connect(this.analyser);
  }

  /** Signal du micro après le gain (pour l'enregistrement de la prise). */
  get output(): AudioNode | null {
    return this.gain;
  }

  setGain(value: number): void {
    if (this.gain) this.gain.gain.value = value;
  }

  stop(): void {
    this.source?.disconnect();
    this.gain?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = this.source = this.gain = this.analyser = null;
    this.history = [];
  }

  sample(): VoiceSample {
    if (!this.analyser) return { db: -100, aboveGate: false, midi: null, clarity: 0 };
    this.analyser.getFloatTimeDomainData(this.buf);
    const db = rmsToDb(rms(this.buf));
    const aboveGate = db > this.noiseGateDb;
    if (!aboveGate) {
      this.history = [];
      return { db, aboveGate, midi: null, clarity: 0 };
    }
    const res = this.detector.detect(this.buf, this.analyser.context.sampleRate);
    if (!res || res.clarity < this.clarityMin) return { db, aboveGate, midi: null, clarity: res?.clarity ?? 0 };
    const midi = freqToMidi(res.freq);
    this.history.push(midi);
    if (this.history.length > 3) this.history.shift();
    return { db, aboveGate, midi: medianPitch(this.history, midi), clarity: res.clarity };
  }
}

/**
 * Médiane tolérante aux octaves : on ramène chaque valeur dans l'octave de la
 * dernière détection avant de trier, pour qu'un saut d'octave ne casse pas le filtre.
 */
function medianPitch(values: number[], latest: number): number {
  const folded = values.map((v) => v + 12 * Math.round((latest - v) / 12)).sort((a, b) => a - b);
  return folded[Math.floor(folded.length / 2)];
}
