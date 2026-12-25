import os from "node:os";
import path from "node:path";

/** Fichier WAV lu en boucle par le micro simulé de Chrome. */
export const FAKE_MIC_WAV = path.join(os.tmpdir(), "stagevoice-e2e", "micro-simule.wav");

export interface ToneNote {
  midi: number;
  start: number;
  dur: number;
}

/** Voix synthétique : harmoniques décroissantes, léger vibrato, attaque et relâche douces. */
export function renderVoice(notes: ToneNote[], seconds: number, sr = 44100): Float32Array {
  const out = new Float32Array(Math.floor(seconds * sr));
  for (const n of notes) {
    const i0 = Math.floor(n.start * sr);
    const len = Math.floor(n.dur * sr);
    let phase = 0;
    for (let i = 0; i < len && i0 + i < out.length; i++) {
      const t = i / sr;
      const f = 440 * 2 ** ((n.midi - 69 + 0.2 * Math.sin(2 * Math.PI * 5.5 * t) * Math.min(1, t / 0.3)) / 12);
      phase += (2 * Math.PI * f) / sr;
      const env = Math.min(1, t / 0.03) * Math.min(1, (n.dur - t) / 0.05);
      let s = 0;
      for (let k = 1; k <= 6; k++) s += Math.sin(k * phase) / (k * 1.4);
      out[i0 + i] += 0.22 * env * s;
    }
  }
  return out;
}

/** Encode un signal mono en WAV PCM 16 bits. */
export function toWav(samples: Float32Array, sr = 44100): Buffer {
  const buf = Buffer.alloc(44 + samples.length * 2);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + samples.length * 2, 4);
  buf.write("WAVEfmt ", 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sr, 24);
  buf.writeUInt32LE(sr * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), 44 + i * 2);
  return buf;
}
