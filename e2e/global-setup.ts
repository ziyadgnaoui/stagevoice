import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { FAKE_MIC_WAV, renderVoice, toWav } from "./audio";

/** Prépare la « voix » du micro simulé : un arpège chanté qui tourne en boucle. */
export default function globalSetup(): void {
  mkdirSync(path.dirname(FAKE_MIC_WAV), { recursive: true });
  const notes = [57, 60, 64, 60, 62, 65, 64, 60].map((midi, i) => ({ midi, start: i * 0.75, dur: 0.6 }));
  writeFileSync(FAKE_MIC_WAV, toWav(renderVoice(notes, 6, 48000), 48000));
}
