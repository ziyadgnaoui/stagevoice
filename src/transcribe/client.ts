import { getAudioContext } from "../audio/context";
import { transcribe, type AudioChannels, type TranscribeInput, type TranscribeOptions, type TranscribeResult, type TranscribeStage } from "./pipeline";
import { ANALYSIS_SR } from "./spectrum";
import TranscribeWorker from "./worker?worker&inline";

/** Durée maximale acceptée (mémoire de l'analyse). */
export const MAX_ANALYSIS_SECONDS = 12 * 60;

/** Décode un fichier audio puis le rééchantillonne à 22 050 Hz (moteur audio natif du navigateur). */
export async function decodeForAnalysis(bytes: ArrayBuffer): Promise<{ channels: AudioChannels; duration: number }> {
  const buffer = await getAudioContext().decodeAudioData(bytes.slice(0));
  if (buffer.duration > MAX_ANALYSIS_SECONDS) throw new Error(`Fichier trop long (${Math.round(buffer.duration / 60)} min, maximum 12 min).`);
  const nch = Math.min(2, buffer.numberOfChannels);
  const off = new OfflineAudioContext(nch, Math.max(1, Math.ceil(buffer.duration * ANALYSIS_SR)), ANALYSIS_SR);
  const src = off.createBufferSource();
  src.buffer = buffer;
  src.connect(off.destination);
  src.start();
  const out = await off.startRendering();
  return {
    channels: {
      left: out.getChannelData(0).slice(),
      right: nch > 1 ? out.getChannelData(1).slice() : null,
      sampleRate: ANALYSIS_SR,
    },
    duration: buffer.duration,
  };
}

/** Lance l'analyse dans un Web Worker (repli sur le fil principal si les workers sont indisponibles). */
export function runTranscription(
  input: TranscribeInput,
  opts: TranscribeOptions,
  onProgress: (stage: TranscribeStage, p: number) => void,
): Promise<TranscribeResult> {
  return new Promise((resolve, reject) => {
    let worker: Worker | null = null;
    try {
      worker = new TranscribeWorker();
    } catch {
      worker = null;
    }
    const fallback = () => {
      // Laisse le temps à l'interface d'afficher la progression avant le calcul bloquant.
      window.setTimeout(() => {
        try {
          resolve(transcribe(input, opts, onProgress));
        } catch (e) {
          reject(e instanceof Error ? e : new Error(String(e)));
        }
      }, 50);
    };
    if (!worker) return fallback();
    let started = false;
    worker.onmessage = (e: MessageEvent<{ type: string; stage?: TranscribeStage; p?: number; result?: TranscribeResult; message?: string }>) => {
      started = true;
      const m = e.data;
      if (m.type === "progress") onProgress(m.stage!, m.p ?? 0);
      else if (m.type === "done") {
        worker?.terminate();
        resolve(m.result!);
      } else if (m.type === "error") {
        worker?.terminate();
        reject(new Error(m.message));
      }
    };
    worker.onerror = (ev) => {
      worker?.terminate();
      if (!started) fallback();
      else reject(new Error(ev.message || "Erreur du module d'analyse"));
    };
    // Copie structurée (quelques Mo) : les données restent disponibles pour le repli.
    worker.postMessage({ input, opts });
  });
}
